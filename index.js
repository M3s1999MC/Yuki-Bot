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
const aiChatModule = require('./handlers/aiChat');
const { handleConversationalAI } = aiChatModule;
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
// FIX (watchdog): momento de la última vez que el socket estuvo conectado
let lastConnectedAt = Date.now();
// FIX (watchdog): solo se vigila la conexión si ya hay una sesión vinculada
// (así no reinicia el proceso mientras estás escaneando el QR por primera vez)
let sessionLinked = false;
let activeSock = null;
let authStatePromise;
let reconnectTimer;
let authResetPromise;
let consecutive405Count = 0;
const MAX_CONSECUTIVE_405 = 3;

// --- Versión viva de WhatsApp Web (fix del 405 "client too old") -------------
// WhatsApp rechaza con 405 las versiones antiguas antes de emitir el QR.
// fetchLatestBaileysVersion() lee un JSON de GitHub que puede quedar atrasado,
// así que se consulta la build real en web.whatsapp.com y se pasa como `version`.
const WA_VERSION_TTL_MS = 6 * 60 * 60 * 1000;
const RECONNECT_DELAYS_405 = [5000, 15000];
// Versión que WhatsApp aceptaba el 2026-12-01. Es solo un último recurso: puede
// caducar cuando WhatsApp suba su mínimo. Para fijar otra sin redeploy, define
// WA_VERSION en Render (por ejemplo 2,3000,1056665813 o 2.3000.1056665813).
const KNOWN_GOOD_WA_VERSION = [2, 3000, 1056665813];
let waVersionCache = { version: null, at: 0 };
let waVersionFailures = 0;
let waVersionBlockedUntil = 0;
let currentWaVersion = null;
let force405Refresh = false;

function parseEnvWaVersion() {
    const raw = process.env.WA_VERSION;
    if (!raw) return null;
    const parts = raw.split(/[.,\s]+/).filter(Boolean).map(Number);
    return parts.length === 3 && parts.every(Number.isInteger) ? parts : null;
}

// Nunca lanza: siempre devuelve una versión para poder abrir el socket.
// Orden: WA_VERSION (env) -> caché -> consulta en vivo -> última buena -> versión conocida.
async function getWaVersion({ force = false } = {}) {
    const pinned = parseEnvWaVersion();
    if (pinned) {
        currentWaVersion = pinned;
        return pinned;
    }
    if (!force && waVersionCache.version && Date.now() - waVersionCache.at < WA_VERSION_TTL_MS) {
        currentWaVersion = waVersionCache.version;
        return waVersionCache.version;
    }
    // Tras un fallo (p. ej. 429) no se vuelve a consultar hasta que termine el enfriamiento.
    if (Date.now() < waVersionBlockedUntil) {
        currentWaVersion = waVersionCache.version || KNOWN_GOOD_WA_VERSION;
        return currentWaVersion;
    }
    try {
        const { fetchLatestWaWebVersion } = await import('@whiskeysockets/baileys');
        if (typeof fetchLatestWaWebVersion !== 'function') {
            throw new Error('esta versión de Baileys no exporta fetchLatestWaWebVersion');
        }
        const live = await fetchLatestWaWebVersion({ timeout: 10000 });
        if (!live || !Array.isArray(live.version) || live.isLatest === false) {
            throw new Error(live?.error?.message || 'respuesta sin versión válida');
        }
        waVersionCache = { version: live.version, at: Date.now() };
        waVersionFailures = 0;
        waVersionBlockedUntil = 0;
        currentWaVersion = live.version;
        console.log(`🌐 Versión viva de WA Web: ${live.version.join('.')}`);
        return live.version;
    } catch (error) {
        waVersionFailures += 1;
        const cooldownMs = Math.min(60000 * 2 ** (waVersionFailures - 1), 30 * 60 * 1000);
        waVersionBlockedUntil = Date.now() + cooldownMs;
        currentWaVersion = waVersionCache.version || KNOWN_GOOD_WA_VERSION;
        console.warn(`⚠️ No se pudo consultar la versión viva de WA Web (${error.message}). Se usará ${currentWaVersion.join('.')} y no se volverá a consultar durante ${Math.round(cooldownMs / 1000)} s.`);
        return currentWaVersion;
    }
}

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

async function optimizeYukiBot() {
    const startedAt = Date.now();
    const beforeHeapMb = process.memoryUsage().heapUsed / 1024 / 1024;

    // 1. Vaciar cola de envíos pendientes para liberar tareas acumuladas
    const droppedQueuedTasks = messageQueue.queue.length;
    messageQueue.queue.length = 0;

    // 2. Limpiar cachés temporales y mapas en memoria
    cooldowns.clear();
    afkNotified.clear();

    if (typeof aiChatModule?.clearTransientMemory === 'function') {
        aiChatModule.clearTransientMemory();
    }

    // 3. Limpiar temporizador de reconexión colgado si no hay socket activo
    if (!isSocketConnected && reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }

    // 4. Forzar recolección de basura si Node se inició con --expose-gc
    const gcTriggered = typeof global.gc === 'function';
    if (gcTriggered) {
        global.gc();
    }

    const afterMem = process.memoryUsage();
    const afterHeapMb = Math.round((afterMem.heapUsed / 1024 / 1024) * 10) / 10;
    const rssMb = Math.round((afterMem.rss / 1024 / 1024) * 10) / 10;
    const freedMb = Math.max(0, Math.round((beforeHeapMb - afterHeapMb) * 10) / 10);

    return {
        elapsedMs: Date.now() - startedAt,
        droppedQueuedTasks,
        freedMb,
        heapMb: afterHeapMb,
        rssMb,
        gcTriggered,
        connected: Boolean(isSocketConnected)
    };
}

function safeReply(sock, jid, content, options = {}) {
    const formattedContent = typeof content === 'string' ? { text: content } : content;
    return new Promise((resolve, reject) => {
        const accepted = messageQueue.add(async () => {
            try {
                // FIX: límite de 30 s por envío para que un sendMessage colgado no atasque toda la cola
                const result = await Promise.race([
                    sock.sendMessage(jid, formattedContent, options),
                    new Promise((_, rej) => setTimeout(() => rej(new Error('sendMessage timeout 30s')), 30000))
                ]);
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

app.get('/', (req, res) => {
    const query = req.query.token
        ? `?token=${encodeURIComponent(req.query.token)}`
        : '';
    res.redirect(`/qr${query}`);
});

// FIX: /health ahora informa cuánto lleva desconectado el socket
app.get('/health', (req, res) => {
    res.status(200).json({
        ok: true,
        connected: isSocketConnected,
        offlineSec: isSocketConnected ? 0 : Math.round((Date.now() - lastConnectedAt) / 1000)
    });
});

// FIX (watchdog): si hay sesión vinculada y lleva más de 5 min sin conexión a WhatsApp,
// se reinicia el proceso y Render lo vuelve a levantar solo.
const WATCHDOG_MAX_OFFLINE_MS = 5 * 60 * 1000;
setInterval(() => {
    if (isSocketConnected) {
        lastConnectedAt = Date.now();
        return;
    }
    if (!sessionLinked) return;
    if (Date.now() - lastConnectedAt > WATCHDOG_MAX_OFFLINE_MS) {
        console.error('⛔ [Watchdog] Sin conexión a WhatsApp por más de 5 min. Reiniciando proceso.');
        process.exit(1);
    }
}, 30 * 1000);

app.get('/api/qr', (req, res) => {
    if (!verifyQrAccess(req, res)) return;
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.json({
        connected: isSocketConnected,
        qr: isSocketConnected ? null : latestQr,
        qrImage: isSocketConnected ? null : currentQrImage,
        loopPaused: consecutive405Count >= MAX_CONSECUTIVE_405,
        waVersion: currentWaVersion ? currentWaVersion.join('.') : null
    });
});

// Reanuda la vinculación tras la pausa del bucle 405 (refresca la versión de WA Web).
app.post('/api/qr/retry', (req, res) => {
    if (!verifyQrAccess(req, res)) return;
    res.set('Cache-Control', 'no-store');
    if (isSocketConnected) {
        return res.json({ ok: true, message: 'Ya está conectada.' });
    }
    consecutive405Count = 0;
    force405Refresh = true;
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
    console.log('🔁 Reintento manual de vinculación solicitado desde /qr.');
    scheduleReconnect(500);
    res.json({ ok: true, message: 'Reintentando conexión con la versión actual de WA Web.' });
});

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
  <title>Yuki-Bot MD — Vincular por QR</title>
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
      width: min(100%, 280px);
      height: auto;
      border-radius: 12px;
      margin: 16px auto;
      background: #fff;
      padding: 10px;
    }
    .muted {
      color: #9ca3af;
      font-size: 13px;
      line-height: 1.5;
    }
    .retry-btn {
      margin-top: 12px;
      padding: 10px 18px;
      border: 0;
      border-radius: 10px;
      background: #25d366;
      color: #0f1117;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h2>Yuki-Bot MD</h2>
    <p id="status" class="muted">Esperando código QR de WhatsApp...</p>

    <img id="qr-img" class="qr-img" alt="Código QR de WhatsApp" style="display:none;" />

    <button id="retry-btn" class="retry-btn" style="display:none;">Reintentar conexión</button>

    <p class="muted" style="margin-top:16px;">
      WhatsApp &rarr; Dispositivos vinculados &rarr; Vincular un dispositivo
    </p>
  </div>

  <script>
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token") || "";
    const apiUrl = \`/api/qr\${token ? \`?token=\${encodeURIComponent(token)}\` : ""}\`;
    const retryUrl = \`/api/qr/retry\${token ? \`?token=\${encodeURIComponent(token)}\` : ""}\`;

    document.getElementById("retry-btn").addEventListener("click", async () => {
      const statusEl = document.getElementById("status");
      try {
        const res = await fetch(retryUrl, { method: "POST", cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        statusEl.textContent = data.message || "Reintentando conexión...";
      } catch {
        statusEl.textContent = "No se pudo solicitar el reintento.";
      }
    });

    async function refreshStatus() {
      const statusEl = document.getElementById("status");
      const qrImgEl = document.getElementById("qr-img");
      const retryEl = document.getElementById("retry-btn");

      try {
        const res = await fetch(apiUrl, { cache: "no-store" });
        if (res.status === 401) {
          qrImgEl.style.display = "none";
          retryEl.style.display = "none";
          statusEl.textContent = "Falta o es incorrecto el token en la URL (?token=...) o autenticación.";
          return;
        }

        const data = await res.json();

        if (data.connected) {
          qrImgEl.style.display = "none";
          retryEl.style.display = "none";
          statusEl.textContent = "Conectado a WhatsApp. Ya puedes cerrar esta página.";
          return;
        }

        if (data.qrImage) {
          qrImgEl.src = data.qrImage;
          qrImgEl.style.display = "block";
          retryEl.style.display = "none";
          statusEl.textContent = "Escanea este código QR con el teléfono del número de Yuki.";
        } else {
          qrImgEl.style.display = "none";
          retryEl.style.display = data.loopPaused ? "inline-block" : "none";
          statusEl.textContent = data.loopPaused
            ? "WhatsApp cerró el socket con código 405 y se pausó el bucle de reconexión. Revisa los logs del servidor o pulsa Reintentar."
            : "No hay un código QR activo todavía. Consultando automáticamente...";
        }
      } catch {
        qrImgEl.style.display = "none";
        statusEl.textContent = "No se pudo conectar con el servidor del bot.";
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
        // FIX: ahora el log muestra si WhatsApp está realmente conectado
        console.log(`[Pinger] status: ${res.status} | WhatsApp conectado: ${isSocketConnected}`);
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

function scheduleReconnect(delayMs = 4000) {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        startYuki().catch(error => {
            console.error('❌ No se pudo restablecer la conexión de Yuki:', error.message);
            scheduleReconnect();
        });
    }, delayMs);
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
    // FIX: antes exigía también state.creds.registered, que en el flujo por QR suele quedar en false
    const hasRegisteredSession = Boolean(state.creds.me?.id);
    sessionLinked = hasRegisteredSession;
    if (hasRegisteredSession) {
        console.log('✅ Se encontró una sesión de WhatsApp previamente vinculada.');
    } else {
        console.log('ℹ️ No hay una sesión vinculada guardada. El primer QR debe escanearse una vez.');
    }

    // Versión viva de WA Web: sin ella WhatsApp responde 405 antes de emitir el QR.
    const version = await getWaVersion({ force: force405Refresh });
    force405Refresh = false;
    console.log(`🔧 Iniciando socket con WA Web ${version.join('.')}`);

    const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: Browsers.ubuntu('Chrome'),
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
            consecutive405Count = 0;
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
                sessionLinked = false;
                resetLoggedOutSession();
                return;
            }
            if (statusCode === DisconnectReason.connectionReplaced) {
                console.error('❌ WhatsApp reemplazó esta conexión (código 440). Detén cualquier otra instancia de Yuki que use esta misma sesión y reinicia este servicio. Se pausó la reconexión automática para evitar un bucle.');
                return;
            }
            if (statusCode === 405) {
                // Un 405 suele indicar versión de WA Web rechazada: renovarla en el próximo intento.
                force405Refresh = true;
            }
            if (!hasRegisteredSession && statusCode === 405) {
                consecutive405Count += 1;
                if (consecutive405Count >= MAX_CONSECUTIVE_405) {
                    console.error(`⛔ Se detectaron ${consecutive405Count} cierres seguidos con Código 405 sin sesión vinculada. Se pausó el bucle de reconexión automática para que puedas intentar vincular desde /qr o revisar el entorno.`);
                    return;
                }
                const wait405 = RECONNECT_DELAYS_405[consecutive405Count - 1] ?? 15000;
                console.log(`🔄 Conexión cerrada (Código: 405). Reconectando en ${wait405 / 1000} segundos con la versión de WA Web renovada...`);
                scheduleReconnect(wait405);
                return;
            } else if (statusCode !== 405) {
                consecutive405Count = 0;
            }
            console.log(`🔄 Conexión cerrada (Código: ${statusCode}). Reconectando en 4 segundos...`);
            scheduleReconnect();
        } else if (connection === 'open') {
            consecutive405Count = 0;
            isSocketConnected = true;
            lastConnectedAt = Date.now();
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            latestQr = null;
            currentQr = null;
            currentQrImage = null;
            console.log(`\n🌸 °٩e★｡° * ¡YUKI EN LÍNEA! * °｡*٩e° 🌸
🍡 *¡Lista y conectada en WhatsApp!* ✨

✦ *Estado:* Online
✦ *Prefijo:* ${PREFIX}
──────────────── 🌸 ────────────────
_Con cariño, Yuki_ 🌸\n`);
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

        const buscarBoton = (obj) => {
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
    };

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (messages.length > 1) {
            console.log(`ℹ️ [upsert] Llegó un lote de ${messages.length} mensajes; se procesarán todos (ids: ${messages.map(x => String(x?.key?.id || '').slice(-6)).join(', ')}).`);
        }

        const recordStartedAt = Date.now();
        recordGroupMessages(db, sock, messages)
            .then(() => {
                const recordMs = Date.now() - recordStartedAt;
                if (recordMs > 1500) {
                    console.warn(`⚠️ [upsert] recordGroupMessages tardó ${recordMs} ms (se ejecuta en segundo plano, no bloquea comandos).`);
                }
            })
            .catch(e => console.error('Error recordGroupMessages:', e.message));

        for (const m of messages) {
            // FIX: ignorar mensajes viejos (backlog que WhatsApp entrega al reconectar)
            const msgTs = Number(m?.messageTimestamp?.low ?? m?.messageTimestamp ?? 0);
            if (msgTs && Date.now() / 1000 - msgTs > 90) {
                console.log(`⏭️ [upsert] mensaje viejo ignorado (${Math.round(Date.now() / 1000 - msgTs)}s de antigüedad)`);
                continue;
            }

            trace(m, 'upsert:recibido', { type, lote: messages.length, chat: m?.key?.remoteJid, fromMe: Boolean(m?.key?.fromMe) });

            if (!m?.message) {
                trace(m, 'upsert:descartado', 'sin m.message (stub/protocolo/recibo)');
                continue;
            }
            const sender = getMessageSenderJid(m, sock);
            const isMetaAI = isMetaAIMessage(m, sender);
            if (!sender) {
                console.error('❌ No se pudo identificar al remitente; se omite el mensaje para proteger las cuentas.');
                continue;
            }
            trace(m, 'upsert:remitente', sender);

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
                continue;
            }
            trace(m, 'upsert:texto', { tipo: messageType, body: body.slice(0, 60) });
            // DIAGNÓSTICO (temporal): deja rastro de cada mensaje de texto recibido. Quítalo cuando encuentres el problema.
            console.log(`💬 [msg] ${m.key.remoteJid.endsWith('@g.us') ? 'grupo' : 'privado'} | ${body.slice(0, 40)}`);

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
                continue;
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
                continue;
            }

            const isGroupChat = m.key.remoteJid.endsWith('@g.us');
            const allowedPrefixes = isGroupChat ? await getGroupPrefixes(db, m.key.remoteJid) : [PREFIX];
            const usedPrefix = pickUsedPrefix(body, allowedPrefixes)
                || (isGroupChat && isRescueCommand(body) ? PREFIX : null);
            trace(m, 'upsert:prefijo', { permitidos: allowedPrefixes, usado: usedPrefix });

            if (!usedPrefix) {
                trace(m, 'upsert:a-IA-conversacional', 'el texto no empieza con ningún prefijo permitido');
                await handleConversationalAI(sock, m, body, safeReply, {
                    senderJid: sender,
                    isMetaAI,
                    metaAIJid: META_AI_JID
                });
                continue;
            }
            const args = body.slice(usedPrefix.length).trim().split(/ +/);
            const command = args.shift().toLowerCase();

            if (!m.key.fromMe && onCooldown(sender)) {
                drop(m, 'cooldown-por-usuario', { comando: command, sender });
                continue;
            }

            if (command === 'yukirefresh' || command === 'ykopt' || command === 'purgar') {
                const stats = await optimizeYukiBot();
                console.log(`⚡ [YukiRefresh] Optimizada en ${stats.elapsedMs} ms | Heap: ${stats.heapMb} MB | RSS: ${stats.rssMb} MB`);
                await safeReply(
                    sock,
                    m.key.remoteJid,
                    {
                        text: `⚡ *Yuki refrescada y optimizada* (${stats.elapsedMs} ms)\n• Cola limpiada: *${stats.droppedQueuedTasks}* tareas\n• Heap liberado: *${stats.freedMb} MB*\n• Heap actual: *${stats.heapMb} MB* | RSS: *${stats.rssMb} MB*\n• GC forzado: *${stats.gcTriggered ? 'Sí' : 'No (--expose-gc)'}*`
                    },
                    { quoted: m }
                );
                continue;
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
        }
    }); 
} 

startYuki().catch(error => {
    console.error('❌ No se pudo iniciar Yuki:', error);
    process.exit(1);
});
