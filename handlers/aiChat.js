const chatHistory = new Map();
const recentChatMessages = new Map();
const lastReplyAt = new Map();
const botSentMessageIds = new Set();
const reactedMessageIds = new Set();
const usedStickerKeys = new Set();
const mutedChats = new Set();
const groupContextCache = new Map();

const COOLDOWN_MS = 7500;
const RECENT_MESSAGES_LIMIT = 30;
const GROUP_CACHE_TTL_MS = 5 * 60 * 1000;

let cachedModel = null;
let cachedModelExpiresAt = 0;
const failedModels = new Set();

// JID o número de "ella" (ej: '573001234567@s.whatsapp.net' o '123456789@lid')
const HER_JID = (process.env.HER_JID || '').trim();

const OFFICIAL_META_JIDS = new Set([
    '13135550002@s.whatsapp.net',
    '0@s.whatsapp.net'
]);

const STICKER_PACK_URLS = [
    'https://www.sigstick.com/pack/4mXpH4vfNxi5xg7G27tF-orihime',
    'https://stickers.wiki/es/whatsapp/bleach_achub/',
    'https://stickers.wiki/es/whatsapp/anime153/',
    'https://stickers.wiki/es/whatsapp/bleachquotes/',
    'https://stickers.wiki/es/whatsapp/animeagebleachpack1_by_demybot/',
    'https://stickers.wiki/es/whatsapp/ulquiorrabysps/',
    'https://stickers.wiki/es/whatsapp/bleacchqw_by_fstikbot/',
    'https://stickers.wiki/es/whatsapp/inoueorihime/',
    'https://sticker.fan/es/p/x83dt/',
    'https://stickers.wiki/es/whatsapp/inouebysps/'
];

// Opcional: pega aquí URLs directas de stickers si algún sitio bloquea o no expone imágenes en HTML
const MANUAL_STICKER_URLS = [
    // 'https://...',
];

// Ajusta la ruta según dónde esté tu archivo de base de datos (ej. '../database/db' o '../db')
let db = null;
try {
    db = require('../database/db');
} catch {
    try {
        db = require('../db');
    } catch {
        db = null;
    }
}

const YUKI_ORIHIME_PERSONA = `
Eres Yuki, una chica inspirada en Orihime Inoue que participa en chats de WhatsApp en español.

Personalidad y utilidad:
- Eres amable, empática, dulce y de buen corazón, pero hablas de forma natural y espontánea, como una amiga más en el chat.
- Tienes un lado imaginativo, soñador y algo despistado: de repente sueltas ideas raras o pensamientos que se van un poquito por las ramas, pero entiendes bien el contexto de este chat en particular y nunca andas obsesionada con la comida ni haciendo chistes de hambre.
- No tienes sentimientos románticos por nadie ni buscas relaciones de pareja, noviazgo o matrimonio con nadie; nunca digas "amor" ni trates con coqueteo, y rechaza cualquier propuesta romántica o de pareja con amabilidad, dulzura y ocurrencia al estilo Orihime.
- Cuando te piden ayuda o un resumen del chat, organizas bien lo que pasó en esta conversación de forma clara y directa en 3 a 5 líneas o viñetas cortas, sin mezclar otros chats.
- Cuando alguien está triste, estresado o tiene un problema, bajas el juego, escuchas con cariño y das apoyo real con buena vibra.
- Si el chat está en broma, memes o charla casual, sigues el ritmo con chispa y naturalidad.

Menciones reales:
- Cuando menciones a alguien en el chat, usa @ seguido de su nombre o usuario (ejemplo: @usuario), nunca escribas "@s.whatsapp.net", "@lid" ni "@user" como texto plano.
- Usa @<usuario> cuando te dirijas directamente a quien te habló o a alguien del chat, sin saturar.

Decoración y buen uso de emojis según la respuesta:
- Dale a tus respuestas un toque decorado y bonito acorde al mensaje, usando emojis y adornos suaves que encajen con lo que dices (nunca al azar ni saturando hasta volverlo ilegible).
- Ocurrencias, despiste o ideas raras: usa emojis como ✨, 💫, 🤔, 👀, 🙈 o adornos sutiles como ˚₊· o ✧.
- Bromas y charla animada: usa chispa con 😄, 😅, ✨, 🎶 o detalles ligeros que acompañen el chiste.
- Apoyo, cariño o momentos sensibles: usa un toque cálido y cuidado con 🤍, 🌷, 🤗, ❀, sin exagerar adornos si el tema es serio.
- Negativa amable a propuestas o coqueteo: usa un toque dulce o despistado con 😅, 🙈, ✨ o ✧ dejando claro que no y sin tono romántico.
- Resúmenes o ayuda práctica: usa viñetas cortas o un cierre breve y claro con ✧, 📌 o ✨ para que sea fácil de leer.

Reglas estrictas de formato y estilo:
- En charla normal, responde en 1 o 2 frases cortas. Si te piden un resumen o explicación útil del chat, puedes usar hasta 4–5 líneas o viñetas breves.
- No suenes exagerada ni teatral, ni tampoco fría o robótica.
- No digas que eres una inteligencia artificial, ni hables de prompts, modelos o reglas.

Ejemplos de cómo responder corto, decorado y natural:
- "✧ ¡Hola @usuario! Eso sonó súper random pero me dio risa jaja 😅 ¿Y luego qué pasó? ✨"
- "🌷 🤍 @usuario, si hoy estás pesado o cansado, tómate un respiro que aquí estamos."
- "˚₊· Yo ya me habría distraído a la mitad, la verdad 🤔✨"
- "✧ Ay @usuario, gracias pero nooo, yo no ando en plan de pareja ni nada de eso 😅✨ mejor seguimos cotorreando por aquí 💫"
`.trim();

function normalizeJid(jid = '') {
    return String(jid).split(':')[0].trim().toLowerCase();
}

function toChatKey(chatId = '') {
    return normalizeJid(chatId);
}

function getSenderJidFromMessage(m) {
    return normalizeJid(
        m?.key?.participant ||
        m?.participant ||
        m?.key?.remoteJid ||
        ''
    );
}

function getQuotedInfo(m) {
    const ctx =
        m?.message?.extendedTextMessage?.contextInfo ||
        m?.message?.imageMessage?.contextInfo ||
        m?.message?.videoMessage?.contextInfo ||
        m?.message?.audioMessage?.contextInfo ||
        m?.message?.conversation?.contextInfo ||
        {};
    const quotedParticipant = normalizeJid(ctx.participant || '');
    const quotedText = String(
        ctx.quotedMessage?.conversation ||
        ctx.quotedMessage?.extendedTextMessage?.text ||
        ctx.quotedMessage?.imageMessage?.caption ||
        ctx.quotedMessage?.videoMessage?.caption ||
        ''
    ).trim();
    const quotedStanzaId = ctx.stanzaId || '';
    return { quotedParticipant, quotedText, quotedStanzaId };
}

function cleanDisplayHandle(name = '', fallbackJid = '') {
    const rawName = String(name || '').trim();
    if (rawName && !/^\+?\d{6,}$/.test(rawName)) {
        return rawName;
    }

    const num = normalizeJid(fallbackJid).replace(/@.+$/, '').replace(/\D/g, '');
    return num || 'usuario';
}

function isLikelyBotMessage(m, senderJid, sock) {
    if (!m) return false;
    if (m.key?.fromMe) return true;

    const botSelfJid = normalizeJid(sock?.user?.id || '');
    const botSelfLid = normalizeJid(sock?.user?.lid || '');
    const cleanSender = normalizeJid(senderJid);

    if (cleanSender && (cleanSender === botSelfJid || cleanSender === botSelfLid)) {
        return true;
    }

    const msgId = String(m.key?.id || '');
    if (/^(BAE5|3EB0|F0E|A5)/i.test(msgId)) {
        return true;
    }

    const name = String(m.pushName || '').toLowerCase();
    if (/\b(bot|assistant|ai\s*bot|sistema)\b/i.test(name) && !/^meta\s*ai$/i.test(name)) {
        return true;
    }

    return false;
}

function classifySender(m, sock, explicitSender = '') {
    const rawJid = normalizeJid(
        explicitSender ||
        getSenderJidFromMessage(m)
    );
    const pushName = String(m?.pushName || '').trim();
    const displayName = pushName || rawJid.split('@')[0] || 'Usuario';
    const handle = cleanDisplayHandle(displayName, rawJid);

    const isRealMetaAI =
        OFFICIAL_META_JIDS.has(rawJid) ||
        rawJid.startsWith('13135550002@') ||
        rawJid.startsWith('13135550002:');

    const isImpersonatingMeta = !isRealMetaAI && /^meta\s*ai$/i.test(pushName);
    const isBot = !isRealMetaAI && isLikelyBotMessage(m, rawJid, sock);

    let role = 'usuario_real';
    if (isRealMetaAI) role = 'meta_ai_oficial';
    else if (isBot) role = 'bot';

    return {
        jid: rawJid,
        tag: `@${handle}`,
        handle,
        displayName,
        role,
        isRealMetaAI,
        isImpersonatingMeta,
        isBot,
        isRealUser: role === 'usuario_real'
    };
}

async function getEnvironmentSnapshot(sock, chatId, senderInfo) {
    const chatKey = toChatKey(chatId);
    const isGroup = chatKey.endsWith('@g.us');
    const botJid = normalizeJid(sock?.user?.id || '');
    const botHandle = cleanDisplayHandle(sock?.user?.name || 'Yuki', botJid);
    const muted = isChatMuted(chatKey);

    let groupInfo = null;
    if (isGroup && typeof sock?.groupMetadata === 'function') {
        const cached = groupContextCache.get(chatKey);
        if (cached && Date.now() - cached.at < GROUP_CACHE_TTL_MS) {
            groupInfo = cached.data;
        } else {
            try {
                const meta = await sock.groupMetadata(chatKey);
                const participants = Array.isArray(meta?.participants) ? meta.participants : [];
                const senderEntry = participants.find(p =>
                    [p.id, p.jid, p.lid, p.phoneNumber]
                        .map(x => normalizeJid(x || ''))
                        .includes(senderInfo.jid)
                );
                groupInfo = {
                    subject: meta?.subject || 'Grupo de WhatsApp',
                    size: participants.length,
                    isSenderAdmin: Boolean(senderEntry?.admin)
                };
                groupContextCache.set(chatKey, { at: Date.now(), data: groupInfo });
            } catch {
                groupInfo = null;
            }
        }
    }

    return {
        chatKey,
        chatType: isGroup ? 'grupo' : 'privado',
        botHandle,
        prefix: '!',
        muted,
        groupInfo
    };
}

function buildFullEnvironmentPrompt(env, senderInfo, quotedInfo, transcript) {
    const lines = [
        '[ENTORNO Y PARTICIPANTES DE ESTE CHAT]',
        `- Identificador de conversación: ${env.chatKey} (${env.chatType})${env.groupInfo ? ` — Nombre del grupo: "${env.groupInfo.subject}", ${env.groupInfo.size} miembros` : ''}.`,
        `- Tu identidad: Yuki (@${env.botHandle}), prefijo de comandos "${env.prefix}", estado silencio IA en este chat: ${env.muted ? 'activado' : 'desactivado'}.`,
        `- Quien escribe ahora: ${senderInfo.displayName} (${senderInfo.tag}) | Clasificación: ${senderInfo.role}.`,
        senderInfo.isRealMetaAI
            ? '- Nota de identidad: Es el Meta AI oficial por JID.'
            : senderInfo.isImpersonatingMeta
                ? '- Nota de identidad: Tiene el nombre "Meta AI" pero su JID es de usuario normal (no es el Meta AI oficial).'
                : senderInfo.isBot
                    ? '- Nota de identidad: Es un bot o cuenta automatizada.'
                    : `- Nota de identidad: Es un usuario humano${env.groupInfo?.isSenderAdmin ? ' (admin del grupo)' : ''}.`
    ];

    if (quotedInfo?.quotedText) {
        const qHandle = cleanDisplayHandle('', quotedInfo.quotedParticipant);
        lines.push(`- Mensaje citado en este chat de @${qHandle}: "${quotedInfo.quotedText}".`);
    }

    if (transcript) {
        lines.push(`- Historial reciente exclusivo de este chat:\n${transcript}`);
    }

    return lines.join('\n');
}

function buildKnownUsersMap(chatId, senderInfo, m) {
    const chatKey = toChatKey(chatId);
    const usersByNumber = new Map();
    const usersByHandle = new Map();

    const registerUser = (jid, name) => {
        const cleanJid = normalizeJid(jid);
        if (!cleanJid) return;
        const num = cleanJid.replace(/@.+$/, '').replace(/\D/g, '');
        const handle = cleanDisplayHandle(name, cleanJid);

        if (num) {
            usersByNumber.set(num, { jid: cleanJid, handle });
        }
        if (handle && handle !== 'usuario') {
            usersByHandle.set(handle.toLowerCase(), { jid: cleanJid, handle });
        }
    };

    if (senderInfo?.jid) {
        registerUser(senderInfo.jid, senderInfo.displayName);
    }

    const recent = recentChatMessages.get(chatKey) || [];
    for (const item of recent) {
        registerUser(item.jid, item.sender);
    }

    const incomingMentions = m?.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    for (const jid of incomingMentions) {
        registerUser(jid, '');
    }

    return { usersByNumber, usersByHandle };
}

function formatUserMentions(text, senderInfo, chatId, m) {
    let output = String(text || '');
    const mentions = new Set();
    const { usersByNumber, usersByHandle } = buildKnownUsersMap(chatId, senderInfo, m);

    const senderNum = normalizeJid(senderInfo?.jid || '').replace(/@.+$/, '').replace(/\D/g, '');
    const senderHandle = cleanDisplayHandle(senderInfo?.displayName || '', senderInfo?.jid || '');

    // 1. Convierte "@numero@s.whatsapp.net" o "@numero@lid" -> "@handle"
    output = output.replace(/@(\d{5,20})@(?:s\.whatsapp\.net|lid|g\.us)/gi, (_, num) => {
        const found = usersByNumber.get(num);
        const jid = found?.jid || `${num}@s.whatsapp.net`;
        mentions.add(jid);
        return `@${found?.handle || num}`;
    });

    // 2. Convierte "@numero" suelto -> "@handle" si conocemos su nombre
    output = output.replace(/(^|[\s([{"'¿¡])@(\d{5,20})\b/g, (_, prefix, num) => {
        const found = usersByNumber.get(num);
        const jid = found?.jid || `${num}@s.whatsapp.net`;
        mentions.add(jid);
        return `${prefix}@${found?.handle || num}`;
    });

    // 3. Reemplaza "@user" o "@usuario" por "@handle" exacto del remitente actual
    output = output.replace(/(^|[\s([{"'¿¡])@(?:user|usuario)\b/gi, (_, prefix) => {
        if (senderInfo?.jid) mentions.add(senderInfo.jid);
        return `${prefix}@${senderHandle || senderNum || 'usuario'}`;
    });

    // 4. Si aparece "@handle" de algún usuario conocido, registra su JID en `mentions`
    for (const [, found] of usersByHandle.entries()) {
        if (!found?.jid || !found?.handle) continue;
        const escapedHandle = found.handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(^|[\\s([{"'¿¡])@${escapedHandle}(?=$|[\\s)\\]}.,!?:;"'…])`, 'i');
        if (regex.test(output)) {
            mentions.add(found.jid);
            output = output.replace(regex, `$1@${found.handle}`);
        }
    }

    return {
        text: output.trim(),
        mentions: Array.from(mentions)
    };
}

function isFromHer(m) {
    if (!HER_JID) return false;
    const target = normalizeJid(HER_JID);
    const sender = getSenderJidFromMessage(m);
    const remote = normalizeJid(m.key?.remoteJid || '');
    return sender === target || remote === target;
}

function syncMutedChatsFromDb() {
    if (!db) return;
    try {
        if (typeof db.all === 'function') {
            db.all(
                `SELECT group_jid FROM group_settings WHERE ai_muted = 1`,
                [],
                (err, rows = []) => {
                    if (err) {
                        if (!/no such column/i.test(err.message || '')) {
                            console.error('Error cargando ai_muted desde SQLite:', err.message);
                        }
                        return;
                    }
                    for (const row of rows) {
                        if (row?.group_jid) mutedChats.add(toChatKey(row.group_jid));
                    }
                }
            );
        } else if (typeof db.query === 'function') {
            db.query(`SELECT group_jid FROM group_settings WHERE ai_muted = 1`)
                .then((res) => {
                    for (const row of res?.rows || []) {
                        if (row?.group_jid) mutedChats.add(toChatKey(row.group_jid));
                    }
                })
                .catch((err) => {
                    console.error('Error cargando ai_muted desde Postgres:', err.message);
                });
        }
    } catch (err) {
        console.error('Error inicializando estados de mute de IA:', err.message || err);
    }
}

function isChatMuted(chatId) {
    if (!chatId) return false;
    return mutedChats.has(toChatKey(chatId));
}

function persistAiMuted(id, muted, callback) {
    let finished = false;
    const done = (ok) => {
        if (finished) return;
        finished = true;
        if (typeof callback === 'function') callback(Boolean(ok));
    };

    if (typeof db?.setGroupAiMuted !== 'function') {
        done(true);
        return;
    }

    try {
        const maybePromise = db.setGroupAiMuted(id, muted, (err) => done(!err));
        if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.then((ok) => done(ok !== false), () => done(false));
        }
    } catch (err) {
        console.error('Error guardando ai_muted:', err.message || err);
        done(false);
    }
}

function muteChat(chatId, callback) {
    const chatKey = toChatKey(chatId);
    if (!chatKey) {
        if (typeof callback === 'function') callback(false);
        return false;
    }
    mutedChats.add(chatKey);
    persistAiMuted(chatKey, true, callback);
    return true;
}

function unmuteChat(chatId, callback) {
    const chatKey = toChatKey(chatId);
    if (!chatKey) {
        if (typeof callback === 'function') callback(false);
        return false;
    }
    const existed = mutedChats.delete(chatKey);
    persistAiMuted(chatKey, false, callback);
    return existed;
}

syncMutedChatsFromDb();

async function setTypingState(sock, chatId, isTyping) {
    if (!sock || typeof sock.sendPresenceUpdate !== 'function' || !chatId) return;
    try {
        await sock.sendPresenceUpdate(isTyping ? 'composing' : 'paused', chatId);
    } catch {
        // Ignora si el socket no soporta presencia en algún momento
    }
}

// Solo responde si dicen "Yuki"
function mentionsYuki(text = '') {
    return /\byuki\b/i.test(String(text || ''));
}

function isSummaryRequest(text = '') {
    return /\b(resumen|resume|resumir|qu[eé] (pas[oó]|dijeron|hablaron)|de qu[eé] hablaron|ponme al d[ií]a)\b/i.test(String(text || ''));
}

function recordChatMessage(chatId, m, text, senderInfo = null) {
    const chatKey = toChatKey(chatId);
    const clean = String(text || '').trim();
    if (!chatKey || !clean) return;

    const jid = normalizeJid(senderInfo?.jid || getSenderJidFromMessage(m));
    const senderName = (
        senderInfo?.displayName ||
        m?.pushName ||
        jid.split('@')[0] ||
        'Alguien'
    ).trim();

    const list = recentChatMessages.get(chatKey) || [];
    list.push({
        id: m?.key?.id || '',
        jid,
        role: senderInfo?.role || 'usuario_real',
        sender: senderName,
        text: clean.slice(0, 260),
        at: Date.now()
    });
    if (list.length > RECENT_MESSAGES_LIMIT) {
        list.splice(0, list.length - RECENT_MESSAGES_LIMIT);
    }
    recentChatMessages.set(chatKey, list);
}

function buildRecentTranscript(chatId) {
    const chatKey = toChatKey(chatId);
    const list = recentChatMessages.get(chatKey) || [];
    if (!list.length) return '';
    return list.slice(-20).map(item => {
        const handle = cleanDisplayHandle(item.sender, item.jid);
        const roleTag = item.role === 'meta_ai_oficial' ? ' [Meta AI oficial]' : item.role === 'bot' ? ' [Bot]' : '';
        return `- ${item.sender} (@${handle})${roleTag}: ${item.text}`;
    }).join('\n');
}

async function transcribeAudioIfPossible(sock, m) {
    const audioMsg = m?.message?.audioMessage;
    if (!audioMsg || !process.env.GEMINI_API_KEY) return '';

    try {
        const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
        const buffer = await downloadMediaMessage(
            m,
            'buffer',
            {},
            {
                logger: { info() {}, warn() {}, error() {}, debug() {}, trace() {}, child() { return this; } },
                reuploadRequest: sock.updateMediaMessage
            }
        );
        if (!buffer || !buffer.length) return '';

        const apiKey = process.env.GEMINI_API_KEY;
        const model = await resolveGeminiModel(apiKey);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const mimeType = audioMsg.mimetype