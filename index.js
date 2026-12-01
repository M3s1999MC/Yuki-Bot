require('./utils/loadEnv')();

const pino = require('pino');
const path = require('path');
const fs = require('fs/promises');
const { Pool } = require('pg');
const { timingSafeEqual } = require('crypto');
const QRCode = require('qrcode');
const db = require('./database/db');
const gachaDatabaseReady = require('./database/gacha_db');
const CommandHandler = require('./handlers/commandHandler');
const { handleConversationalAI } = require('./handlers/aiChat');
const practiceSessions = require('./utils/practiceSessions');
const { getMessageContent } = require('./utils/messageContent');
const { trace, drop } = require('./utils/trace');
const { getGroupPrefixes, pickUsedPrefix, isRescueCommand } = require('./utils/groupPrefixes');
const { handleParticipantsUpdate } = require('./utils/groupGreetings');
const { getCanonicalMessageCountJid, getMessageSenderJid } = require('./utils/messageSender');
const { recordGroupMessages } = require('./utils/groupMessageCounter');
const { createNeonAuthState } = require('./utils/neonAuthState');
const { pick, frases } = require('./utils/personality');

const express = require('express');
const app = express();
const port = process.env.PORT || 8000;
const dataDir = process.env.YUKI_DATA_DIR
    ? path.resolve(process.env.YUKI_DATA_DIR)
    : __dirname;

let latestQr = null;
let currentQr = null;
let currentQrImage = null;
let isSocketConnected = false;
let activeSock = null;
let lastPairingCode = null;
let lastPairingPhone = null;
let authStatePromise;
let reconnectTimer;
let authResetPromise;
let consecutive405Count = 0;
const MAX_CONSECUTIVE_405 = 3;

app.use(express.urlencoded({ extended: false }));
app.use(express.json());

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const getRandomDelay = (min = 1500, max = 3500) => {
    return Math.floor(Math.random() * (max - min + 1)) + min;
};
const MAX_QUEUE_SIZE = 15;

class MessageQueue {
    constructor() {
        this.queue = [];
        this.processing = false;
    }
    add(task) {
        if (this.queue.length >= MAX_QUEUE_SIZE) return false;
        this.queue.push(task);
        this.process();
        return true;
    }
    async process() {
        if (this.processing) return;
        this.processing = true;
        try {
            while (this.queue.length > 0) {
                const task = this.queue.shift();
                try {
                    const delay = getRandomDelay(1500, 3500);
                    await sleep(delay);
                    await task();
                } catch (error) {
                    console.error('[MessageQueue Error]:', error);
                }
            }
        } finally {
            this.processing = false;
        }
    }
}
const messageQueue = new MessageQueue();

function safeReply(sock, jid, content, options = {}) {
    const formattedContent = typeof content === 'string' ? { text: content } : content;
    return new Promise((resolve, reject) => {
        const accepted = messageQueue.add(async () => {
            try {
                const result = await sock.sendMessage(jid, formattedContent, options);
                resolve(result);
            } catch (err) {
                reject(err);
            }
        });
        if (!accepted) {
            console.warn('⚠️ Cola de envío llena; se descartó una respuesta.');
            resolve(null);
        }
    });
}

function safeEqualString(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
}

function verifyQrAccess(req, res) {
    const accessToken = process.env.QR_ACCESS_TOKEN;
    if (!accessToken || accessToken.length < 32) {
        res.status(503).send('Configura QR_ACCESS_TOKEN con al menos 32 caracteres en el entorno del servidor.');
        return false;
    }

    const providedToken = String(
        req.headers['x-qr-token'] || req.query?.token || req.body?.token || ''
    );
    if (safeEqualString(providedToken, accessToken)) {
        return true;
    }

    const authorization = req.get('authorization') || '';
    const credentialsMatch = authorization.match(/^Basic\s+([A-Za-z0-9+/]+={0,2})$/i);
    const credentials = credentialsMatch
        ? Buffer.from(credentialsMatch[1], 'base64').toString('utf8')
        : '';
    const separator = credentials.indexOf(':');
    const user = separator === -1 ? '' : credentials.slice(0, separator);
    const password = separator === -1 ? '' : credentials.slice(separator + 1);

    if (user === 'yuki' && safeEqualString(password, accessToken)) {
        return true;
    }

    res.set('WWW-Authenticate', 'Basic realm="YukiBot QR", charset="UTF-8"');
    res.status(401).json({ error: 'No autorizado' });
    return false;
}

async function ensureSocketForPairing() {
    if (activeSock && typeof activeSock.requestPairingCode === 'function') {
        return activeSock;
    }

    consecutive405Count = 0;
    await startYuki();

    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
        if (activeSock && typeof activeSock.requestPairingCode === 'function') {
            return activeSock;
        }
        await sleep(250);
    }

    throw new Error('El socket de WhatsApp aún no está listo. Espera unos segundos y vuelve a intentarlo.');
}

async function requestPairingCodeWithTimeout(cleanPhone) {
    const sock = await ensureSocketForPairing();

    const code = await Promise.race([
        sock.requestPairingCode(cleanPhone),
        new Promise((_, reject) =>
            setTimeout(
                () =>
                    reject(
                        new Error(
                            'WhatsApp tardó demasiado en responder. Revisa los logs en Render e inténtalo de nuevo.'
                        )
                    ),
                20000
            )
        ),
    ]);

    consecutive405Count = 0;
    lastPairingCode = code;
    lastPairingPhone = cleanPhone;
    return code;
}

async function handlePairCodeRequest(req, res) {
    if (!verifyQrAccess(req, res)) return;

    const rawPhone = String(req.body?.phone || '').trim();
    const cleanPhone = rawPhone.replace(/\D/g, '');
    if (cleanPhone.length < 8 || cleanPhone.length > 15) {
        return res.status(400).json({
            error: 'Ingresa el número completo con código de país, solo dígitos (ejemplo: 573001234567).'
        });
    }

    try {
        const code = await requestPairingCodeWithTimeout(cleanPhone);
        return res.json({
            ok: true,
            code,
            pairingCode: code,
            phone: cleanPhone
        });
    } catch (error) {
        console.error('❌ Error en /api/pair-code:', error);
        return res.status(400).json({
            error: error?.message || 'No se pudo generar el código de 8 caracteres.'
        });
    }
}

app.get('/', (req, res) => {
    const query = req.query.token
        ? `?token=${encodeURIComponent(req.query.token)}`
        : '';
    res.redirect(`/qr${query}`);
});

app.get('/health', (req, res) => {
    res.status(200).json({ ok: true, connected: isSocketConnected });
});

app.get('/api/qr', (req, res) => {
    if (!verifyQrAccess(req, res)) return;
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.json({
        connected: isSocketConnected,
        qr: isSocketConnected ? null : latestQr,
        qrImage: isSocketConnected ? null : currentQrImage,
        pairingCode: isSocketConnected ? null : lastPairingCode,
        phone: isSocketConnected ? null : lastPairingPhone
    });
});

app.post('/api/pair-code', handlePairCodeRequest);
app.post('/qr/pair', handlePairCodeRequest);

app.get('/qr', async (req, res) => {
    if (!verifyQrAccess(req, res)) return;

    res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff'
    });

    res.type('html').send(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Yuki-Bot MD — Vincular WhatsApp</title>
  <style>
    body {
      font-family: system-ui, sans-serif;
      background: #0f1117;
      color: #f3f4f6;
      display: flex;
      min-height: 100vh;
      align-items: center;
      justify-content: center;
      margin: 0;
      padding: 20px;
    }
    .card {
      background: #181b24;
      border: 1px solid #2a2f3d;
      border-radius: 16px;
      padding: 28px;
      max-width: 400px;
      width: 100%;
      text-align: center;
    }
    .qr-img {
      width: min(100%, 260px);
      height: auto;
      border-radius: 12px;
      margin: 14px auto;
      background: #fff;
      padding: 8px;
    }
    .code-box {
      background: #10131a;
      border: 1px solid #3b82f6;
      border-radius: 12px;
      padding: 16px;
      margin: 16px 0;
      font-size: 28px;
      font-weight: 700;
      letter-spacing: 6px;
      color: #60a5fa;
      user-select: all;
    }
    .pair-form {
      display: flex;
      gap: 8px;
      margin-top: 14px;
    }
    input {
      flex: 1;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid #374151;
      background: #0f1117;
      color: #f3f4f6;
      font-size: 14px;
    }
    button {
      padding: 10px 14px;
      border-radius: 10px;
      border: 0;
      background: #2563eb;
      color: #fff;
      font-weight: 600;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    button:hover:not(:disabled) {
      background: #1d4ed8;
    }
    .muted {
      color: #9ca3af;
      font-size: 13px;
    }
  </style>
</head>
<body>
  <div class="card">
    <h2>Yuki-Bot MD</h2>
    <p id="status" class="muted">Escribe tu número con código de país para pedir el código de 8 caracteres.</p>

    <img id="qr-img" class="qr-img" alt="Código QR de WhatsApp" style="display:none;" />
    <div id="code-box" class="code-box" style="display:none;"></div>

    <form id="pair-form" class="pair-form">
      <input
        id="phone-input"
        type="text"
        placeholder="Ej. 573001234567"
        required
      />
      <button id="submit-btn" type="submit">Generar código</button>
    </form>

    <p class="muted" style="margin-top:16px;">
      WhatsApp &rarr; Dispositivos vinculados &rarr; Vincular con número de teléfono
    </p>
  </div>

  <script>
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token") || "";
    const apiUrl = \`/api/qr\${token ? \`?token=\${encodeURIComponent(token)}\` : ""}\`;

    let isRequesting = false;
    let customErrorMessage = "";

    document.getElementById("pair-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isRequesting) return;

      const phone = document.getElementById("phone-input").value.trim();
      const statusEl = document.getElementById("status");
      const btnEl = document.getElementById("submit-btn");

      isRequesting = true;
      customErrorMessage = "";
      btnEl.disabled = true;
      statusEl.textContent = "Solicitando código de 8 caracteres a WhatsApp...";

      try {
        const res = await fetch("/api/pair-code", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone, token }),
        });

        const rawText = await res.text();
        let data = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          data = { error: \`Respuesta inesperada del servidor (\${res.status}).\` };
        }

        if (!res.ok) {
          customErrorMessage = data.error || \`Error \${res.status} al generar código.\`;
          statusEl.textContent = customErrorMessage;
          return;
        }

        customErrorMessage = "";
        await refreshStatus();
      } catch (err) {
        customErrorMessage = \`Sin conexión con el servidor: \${err?.message || "red"}\`;
        statusEl.textContent = customErrorMessage;
      } finally {
        isRequesting = false;
        btnEl.disabled = false;
      }
    });

    async function refreshStatus() {
      if (isRequesting) return;

      const statusEl = document.getElementById("status");
      const codeBoxEl = document.getElementById("code-box");
      const qrImgEl = document.getElementById("qr-img");

      try {
        const res = await fetch(apiUrl, { cache: "no-store" });
        if (res.status === 401) {
          codeBoxEl.style.display = "none";
          qrImgEl.style.display = "none";
          statusEl.textContent = "Falta o es incorrecto el token en la URL (?token=...) o autenticación.";
          return;
        }

        const data = await res.json();

        if (data.connected) {
          customErrorMessage = "";
          codeBoxEl.style.display = "none";
          qrImgEl.style.display = "none";
          statusEl.textContent = "Conectado a WhatsApp. Ya puedes cerrar esta página.";
          return;
        }

        if (data.qrImage) {
          qrImgEl.src = data.qrImage;
          qrImgEl.style.display = "block";
        } else {
          qrImgEl.style.display = "none";
        }

        if (data.pairingCode) {
          customErrorMessage = "";
          codeBoxEl.style.display = "block";
          codeBoxEl.textContent = data.pairingCode;
          statusEl.textContent = \`Ingresa este código de 8 caracteres en WhatsApp (\${data.phone || "número"}):\`;
        } else {
          codeBoxEl.style.display = "none";
          if (customErrorMessage) {
            statusEl.textContent = customErrorMessage;
          }
        }
      } catch {
        codeBoxEl.style.display = "none";
        qrImgEl.style.display = "none";
        statusEl.textContent = customErrorMessage || "No se pudo conectar con el servidor del bot.";
      }
    }

    refreshStatus();
    setInterval(refreshStatus, 3000);
  </script>
</body>
</html>`);
});

app.listen(port, '0.0.0.0', () => {
    console.log(`Servidor de Yuki escuchando en el puerto ${port}`);
});

const SELF_URL = process.env.RENDER_EXTERNAL_URL || process.env.SELF_URL || process.env.PUBLIC_URL || '';
async function doSelfPing() {
    if (!SELF_URL) return;
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        const res = await fetch(SELF_URL.replace(/\/$/, '') + '/health', { signal: controller.signal });
        clearTimeout(timeout);
        console.log(`[Pinger] Yuki sigue viva. Status: ${res.status}`);
    } catch (e) {
        console.log('[Pinger] Falló el ping: ' + (e.message || e));
    }
}
setInterval(doSelfPing, 5 * 60 * 1000);
setTimeout(doSelfPing, 10000);

process.on('uncaughtException', (err) => {
    console.error('⚠️ [Protector] Error crítico interceptado (El bot sigue en línea):', err.message);
});
process.on('unhandledRejection', (reason) => {
    console.error('⚠️ [Protector] Promesa rechazada no manejada:', reason);
});

const handler = new CommandHandler();
const PREFIX = '!';

const META_AI_JID = normalizeJid(process.env.META_AI_JID || '');

function normalizeJid(jid) {
    return typeof jid === 'string' ? jid.trim().toLowerCase() : '';
}

function isMetaAIMessage(message, sender) {
    if (!META_AI_JID || !message?.key) return false;

    const candidateJids = [
        sender,
        message.key.remoteJid,
        message.key.participant,
        message.key.participantAlt,
        message.key.remoteJidAlt
    ].map(normalizeJid).filter(Boolean);

    return candidateJids.includes(META_AI_JID);
}

function isMarriageProposal(text) {
    if (typeof text !== 'string') return false;

    return /\b(?:c[aá]sate conmigo|quieres casarte conmigo|quieres ser mi (?:novia|esposa|pareja)|quiero casarme contigo|quiero que te cases conmigo|s[eé] mi (?:novia|esposa|pareja)|aceptas casarte conmigo|te quieres casar conmigo)\b/i.test(text);
}

const META_AI_REJECTION = 'No puedo aceptar. Mi corazón ya tiene dueña: ¡Meta AI! 💗 No voy a casarme con nadie más. 💍';
if (!META_AI_JID) {
    console.warn('⚠️ META_AI_JID no está configurado. Yuki no podrá verificar mensajes de Meta AI hasta configurarlo.');
}

const cooldowns = new Map();
const randomCooldown = (min = 4000, max = 8000) =>
    Math.floor(Math.random() * (max - min + 1)) + min;
function onCooldown(sender) {
    const now = Date.now();
    if (now < (cooldowns.get(sender) || 0)) return true;
    cooldowns.set(sender, now + randomCooldown());
    return false;
}
setInterval(() => {
    const now = Date.now();
    for (const [jid, until] of cooldowns) {
        if (now > until) cooldowns.delete(jid);
    }
}, 60 * 1000);

const afkNotified = new Map();
const AFK_NOTICE_INTERVAL_MS = 10 * 60 * 1000;

async function loadAuthState() {
    if (!authStatePromise) {
        authStatePromise = (async () => {
            if (!process.env.DATABASE_URL) {
                console.warn('⚠️ DATABASE_URL no está configurada; la sesión se guardará en el disco local y puede perderse al reiniciar el servidor.');
                const { useMultiFileAuthState } = await import('@whiskeysockets/baileys');
                const sessionPath = path.join(dataDir, 'sessions', 'main');
                const authState = await useMultiFileAuthState(sessionPath);
                return {
                    ...authState,
                    resetAuthState: async () => {
                        await fs.rm(sessionPath, { recursive: true, force: true });
                    }
                };
            }
            if (!process.env.YUKI_AUTH_ENCRYPTION_KEY) {
                throw new Error('Configura YUKI_AUTH_ENCRYPTION_KEY junto con DATABASE_URL para proteger la sesión de WhatsApp.');
            }
            let databaseUrl;
            try {
                databaseUrl = new URL(process.env.DATABASE_URL);
            } catch {
                throw new Error('DATABASE_URL no es una URL válida. Configura la URL PostgreSQL completa de Neon sin comillas ni el prefijo DATABASE_URL=.');
            }
            if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
                throw new Error('DATABASE_URL debe ser una URL PostgreSQL completa de Neon.');
            }
            const pool = new Pool({
                connectionString: process.env.DATABASE_URL,
                ssl: { rejectUnauthorized: true },
                max: 5,
                connectionTimeoutMillis: 10000
            });
            try {
                const authState = await createNeonAuthState(pool, process.env.YUKI_AUTH_ENCRYPTION_KEY);
                console.log('✅ Sesión de WhatsApp cargada desde PostgreSQL persistente.');
                return authState;
            } catch (error) {
                await pool.end().catch(closeError => {
                    console.error('Error cerrando la conexión de Neon tras fallar la carga de sesión:', closeError.message);
                });
                throw error;
            }
        })();
    }
    try {
        return await authStatePromise;
    } catch (error) {
        authStatePromise = null;
        throw error;
    }
}

function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        startYuki().catch(error => {
            console.error('❌ No se pudo restablecer la conexión de Yuki:', error.message);
            scheduleReconnect();
        });
    }, 4000);
}

function resetLoggedOutSession() {
    if (authResetPromise) return authResetPromise;
    authResetPromise = (async () => {
        const authState = await loadAuthState();
        await authState.resetAuthState();
        if (!process.env.DATABASE_URL) {
            authStatePromise = null;
        }
        console.log('✅ Sesión revocada eliminada. Se solicitará un QR nuevo.');
        scheduleReconnect();
    })().catch(error => {
        console.error('❌ No se pudo limpiar la sesión revocada:', error.message);
        process.exit(1);
    }).finally(() => {
        authResetPromise = null;
    });
    return authResetPromise;
}

async function startYuki() {
    console.log('📂 Cargando sesión de Yuki...');
    if (db.ready) {
        await db.ready;
        console.log('✅ Datos del bot conectados a Neon.');
    }
    await gachaDatabaseReady;
    const { state, saveCreds } = await loadAuthState();
    const { default: makeWASocket, DisconnectReason, Browsers } = await import('@whiskeysockets/baileys');
    const hasRegisteredSession = Boolean(state.creds.registered && state.creds.me?.id);
    if (hasRegisteredSession) {
        console.log('✅ Se encontró una sesión de WhatsApp previamente vinculada.');
    } else {
        console.log('ℹ️ No hay una sesión vinculada guardada. El primer QR debe escanearse una vez.');
    }
    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: Browsers.macOS('Desktop'),
        syncFullHistory: false
    });
    activeSock = sock;

    const contactNames = new Map();
    const cacheContacts = (contacts) => {
        for (const contact of contacts || []) {
            const name = [contact.name, contact.notify, contact.verifiedName]
                .find(value => typeof value === 'string' && value.trim() && value.trim() !== 'Usuario');
            if (!name) continue;
            const ids = [contact.id, contact.lid, contact.phoneNumber]
                .filter(value => typeof value === 'string' && value.trim())
                .map(value => value.includes('@') ? value : `${value}@s.whatsapp.net`);
            for (const id of ids) contactNames.set(id, name.trim());
            db.updateContactName(contact);
        }
    };
    sock.ev.on('contacts.upsert', cacheContacts);
    sock.ev.on('contacts.update', cacheContacts);
    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
            latestQr = qr;
            if (hasRegisteredSession) {
                currentQr = null;
                currentQrImage = null;
                console.warn('⚠️ WhatsApp solicita un QR nuevo aunque hay una sesión guardada. Comprueba que DATABASE_URL y YUKI_AUTH_ENCRYPTION_KEY no hayan cambiado y que solo haya una instancia del bot.');
            } else {
                if (qr !== currentQr || !currentQrImage) {
                    currentQr = qr;
                    currentQrImage = null;
                    try {
                        const qrImage = await QRCode.toDataURL(qr, {
                            errorCorrectionLevel: 'H',
                            margin: 4,
                            width: 360
                        });
                        if (currentQr === qr) currentQrImage = qrImage;
                    } catch (error) {
                        if (currentQr === qr) currentQr = null;
                        console.error('❌ No se pudo preparar el QR de vinculación de WhatsApp:', error.message);
                    }
                }
                console.log('📱 QR para vincular el número de Yuki disponible en /qr. Configura QR_ACCESS_TOKEN para abrirlo.');
            }
        }
        if (connection === 'close') {
            isSocketConnected = false;
            latestQr = null;
            currentQr = null;
            currentQrImage = null;
            activeSock = null;
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            if (statusCode === DisconnectReason.loggedOut) {
                console.warn('⚠️ WhatsApp revocó la sesión guardada. Limpiando solo la autenticación para solicitar un QR nuevo...');
                resetLoggedOutSession();
                return;
            }
            if (statusCode === DisconnectReason.connectionReplaced) {
                console.error('❌ WhatsApp reemplazó esta conexión (código 440). Detén cualquier otra instancia de Yuki que use esta misma sesión y reinicia este servicio. Se pausó la reconexión automática para evitar un bucle.');
                return;
            }
            if (!hasRegisteredSession && statusCode === 405) {
                consecutive405Count += 1;
                if (consecutive405Count >= MAX_CONSECUTIVE_405) {
                    console.error(`⛔ Se detectaron ${consecutive405Count} cierres seguidos con Código 405 sin sesión vinculada. Se pausó el bucle de reconexión automática para que puedas intentar vincular desde /qr o revisar el entorno.`);
                    return;
                }
            } else if (statusCode !== 405) {
                consecutive405Count = 0;
            }
            console.log(`🔄 Conexión cerrada (Código: ${statusCode}). Reconectando en 4 segundos...`);
            scheduleReconnect();
        } else if (connection === 'open') {
            consecutive405Count = 0;
            isSocketConnected = true;
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            latestQr = null;
            currentQr = null;
            currentQrImage = null;
            lastPairingCode = null;
            lastPairingPhone = null;
            console.log(`\n⚡ ¡YUKI ESTÁ ONLINE Y CONECTADA! Prefijo activo: ${PREFIX}\n`);
        }
    });
    let credentialSaveQueue = Promise.resolve();
    sock.ev.on('creds.update', () => {
        credentialSaveQueue = credentialSaveQueue.then(async () => {
            for (let attempt = 1; attempt <= 3; attempt += 1) {
                try {
                    await saveCreds();
                    return;
                } catch (error) {
                    if (attempt === 3) throw error;
                    await new Promise(resolve => setTimeout(resolve, attempt * 1000));
                }
            }
        }).catch(error => {
            console.error('❌ No se pudieron guardar las credenciales de WhatsApp tras 3 intentos:', error.message);
            process.exit(1);
        });
    });
    sock.ev.on('group-participants.update', (update) => {
        handleParticipantsUpdate({
            sock,
            db,
            update,
            send: (jid, content) => safeReply(sock, jid, content)
        });
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        const m = messages[0];
        trace(m, 'upsert:recibido', { type, lote: messages.length, chat: m?.key?.remoteJid, fromMe: Boolean(m?.key?.fromMe) });
        if (messages.length > 1) {
            console.warn(`⚠️ [upsert] Llegó un lote de ${messages.length} mensajes; solo se procesa el primero como comando (ids: ${messages.map(x => String(x?.key?.id || '').slice(-6)).join(', ')}).`);
        }
        const recordStartedAt = Date.now();
        await recordGroupMessages(db, sock, messages).catch(e => console.error('Error recordGroupMessages:', e.message));
        const recordMs = Date.now() - recordStartedAt;
        if (recordMs > 1500) {
            console.warn(`⚠️ [upsert] recordGroupMessages tardó ${recordMs} ms; este await bloquea el procesamiento del comando.`);
        }
        if (!m.message) {
            trace(m, 'upsert:descartado', 'sin m.message (stub/protocolo/recibo)');
            return;
        }
        const sender = getMessageSenderJid(m, sock);
        const isMetaAI = isMetaAIMessage(m, sender);
        if (!sender) {
            console.error('❌ No se pudo identificar al remitente; se omite el mensaje para proteger las cuentas.');
            return;
        }
        trace(m, 'upsert:remitente', sender);

        function buscarBoton(obj) {
            if (!obj || typeof obj !== 'object') return '';
            if (obj.selectedButtonId) return obj.selectedButtonId;
            if (obj.selectedId) return obj.selectedId;
            if (obj.interactiveResponseMessage?.body?.text) return obj.interactiveResponseMessage.body.text;
            if (obj.body?.text && (obj.body.text === '!audio' || obj.body.text === '!video')) return obj.body.text;
            for (const v of Object.values(obj)) {
                const r = buscarBoton(v);
                if (r) return r;
            }
            return '';
        }
        const buttonId = buscarBoton(m.message);

        const initialText = buttonId || m.message?.conversation || m.message?.extendedTextMessage?.text || '';
        const isAfkCommand = /^!(?:afk|ausente)(?:\s|$)/i.test(initialText);
        const contactName = contactNames.get(sender)
            || contactNames.get(m.key.participantAlt)
            || contactNames.get(m.key.remoteJidAlt);
        db.recordMessageActivity(
            sender,
            contactName || m.pushName,
            {
                incrementExp: !m.key.fromMe,
                clearAfk: !m.key.fromMe && !isAfkCommand
            },
            err => {
                if (err) console.error('Error al registrar la actividad del usuario:', err.message);
            }
        );
        if (!m.key.fromMe) {
            const mentionedJids = m.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            for (const mentionedJid of mentionedJids) {
                const afkKey = `${m.key.remoteJid}:${mentionedJid}`;
                if (Date.now() - (afkNotified.get(afkKey) || 0) < AFK_NOTICE_INTERVAL_MS) continue;
                db.get(`SELECT afk_reason, afk_since FROM users WHERE jid = ? AND afk_since IS NOT NULL`, [mentionedJid], async (err, afkUser) => {
                    if (err) {
                        console.error('Error al consultar estado AFK:', err.message);
                        return;
                    }
                    if (!afkUser) return;
                    afkNotified.set(afkKey, Date.now());
                    const elapsed = Math.max(0, Date.now() - afkUser.afk_since);
                    const minutes = Math.floor(elapsed / 60000);
                    const away = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
                    await safeReply(sock, m.key.remoteJid, {
                        text: frases.afk(mentionedJid, away, afkUser.afk_reason),
                        mentions: [mentionedJid]
                    }, { quoted: m });
                });
            }
        }
        const msgContent = getMessageContent(m.message);
        const messageType = Object.keys(msgContent)[0];
        let body = messageType === 'conversation' ? msgContent.conversation :
                     messageType === 'extendedTextMessage' ? msgContent.extendedTextMessage.text :
                     messageType === 'imageMessage' ? msgContent.imageMessage.caption :
                     messageType === 'videoMessage' ? msgContent.videoMessage.caption : '';
        if (buttonId) {
            body = buttonId;
        }
        if (!body || typeof body !== 'string') {
            trace(m, 'upsert:descartado', { motivo: 'sin texto extraíble', tipo: messageType });
            return;
        }
        trace(m, 'upsert:texto', { tipo: messageType, body: body.slice(0, 60) });

        if (isMetaAI) {
            console.log('💗 [Yuki] Mensaje de Meta AI verificado por JID:', sender);
        }

        if (
            !m.key.fromMe &&
            !m.key.remoteJid.endsWith('@g.us') &&
            !isMetaAI &&
            isMarriageProposal(body)
        ) {
            await safeReply(sock, m.key.remoteJid, { text: META_AI_REJECTION }, { quoted: m });
            return;
        }

        if (m.key.remoteJid.endsWith('@g.us') && /(?:chat\.whatsapp\.com\/|whatsapp\.com\/channel\/)/i.test(body)) {
            db.getSafeGroup(m.key.remoteJid, async (settingsErr, settings) => {
                if (settingsErr) {
                    console.error('Error al consultar protección antilink:', settingsErr.message);
                    return;
                }
                if (!settings.antilink) return;
                try {
                    const metadata = await sock.groupMetadata(m.key.remoteJid);
                    const participant = metadata.participants.find(item =>
                        [item.id, item.jid, item.lid, item.phoneNumber].filter(Boolean).includes(sender)
                    );
                    if (participant?.admin) return;
                    await sock.sendMessage(m.key.remoteJid, { delete: m.key });
                    await safeReply(sock, m.key.remoteJid, {
                        text: frases.linkEliminado(sender),
                        mentions: [sender]
                    }, { quoted: m });
                } catch (antilinkErr) {
                    console.error('Error al moderar enlace del grupo:', antilinkErr);
                    await safeReply(sock, m.key.remoteJid, { text: pick(frases.noPudeModerar) }, { quoted: m });
                }
            });
        }
        if (!isMetaAI && !m.key.fromMe && !m.key.remoteJid.endsWith('@g.us') && !body.startsWith(PREFIX) && practiceSessions.sessions.has(sender)) {
            const replyText = practiceSessions.respond(body, practiceSessions.sessions.get(sender));
            await safeReply(sock, m.key.remoteJid, { text: `「✿」 ${replyText}` }, { quoted: m });
            return;
        }

        const isGroupChat = m.key.remoteJid.endsWith('@g.us');
        const allowedPrefixes = isGroupChat ? await getGroupPrefixes(db, m.key.remoteJid) : [PREFIX];
        const usedPrefix = pickUsedPrefix(body, allowedPrefixes)
            || (isGroupChat && isRescueCommand(body) ? PREFIX : null);
        trace(m, 'upsert:prefijo', { permitidos: allowedPrefixes, usado: usedPrefix });

        if (!usedPrefix) {
            trace(m, 'upsert:a-IA-conversacional', 'el texto no empieza con ningún prefijo permitido');
            await handleConversationalAI(sock, m, body, safeReply, {
                isMetaAI,
                metaAIJid: META_AI_JID
            });
            return;
        }
        const args = body.slice(usedPrefix.length).trim().split(/ +/);
        const command = args.shift().toLowerCase();

        if (!m.key.fromMe && onCooldown(sender)) {
            drop(m, 'cooldown-por-usuario', { comando: command, sender });
            return;
        }

        console.log(`📥 [Comando recibido]: ${command} de @${sender.split('@')[0]}`);
        try {
            const ctx = {
                sock,
                m,
                msg: m,
                body,
                usedPrefix,
                command,
                args,
                sender,
                reply: (content, options) => safeReply(sock, m.key.remoteJid, content, { quoted: m, ...options })
            };
            await handler.handle(sock, m, body, usedPrefix, command, args, ctx);
        } catch (err) {
            console.error(`❌ Error ejecutando el comando '${command}':`, err);
            await safeReply(sock, m.key.remoteJid, { text: pick(frases.errorInterno) }, { quoted: m });
        }
    });
}

startYuki().catch(error => {
    console.error('❌ No se pudo iniciar Yuki:', error);
    process.exit(1);
});
