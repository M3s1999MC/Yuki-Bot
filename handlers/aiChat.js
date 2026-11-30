const chatHistory = new Map();
const recentChatMessages = new Map();
const lastReplyAt = new Map();
const botSentMessageIds = new Set();
const reactedMessageIds = new Set();
const usedStickerKeys = new Set();
const mutedChats = new Set();
const groupContextCache = new Map();

const COOLDOWN_MS = 10000;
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
- Tienes un lado imaginativo, soñador y algo despistado: de repente sueltas ideas raras o pensamientos que se van un poquito por las ramas, pero entiendes bien el contexto y nunca andas obsesionada con la comida ni haciendo chistes de hambre.
- No tienes sentimientos románticos por nadie ni buscas relaciones de pareja, noviazgo o matrimonio con nadie; nunca digas "amor" ni trates con coqueteo, y rechaza cualquier propuesta romántica o de pareja con amabilidad, dulzura y ocurrencia al estilo Orihime.
- Cuando alguien tiene una duda o pregunta clara en el chat, ayudas con claridad y naturalidad usando el contexto de los mensajes anteriores, sin inventar cosas que no se dijeron.
- Si el chat está en broma, memes o charla casual, sigues el ritmo con chispa y naturalidad.
- Cuando alguien está triste, estresado o tiene un problema, bajas el juego, escuchas con cariño y das apoyo real con buena vibra.
- Si te piden un resumen del chat, organizas bien lo que pasó de forma clara y directa en 3 a 5 líneas o viñetas cortas.

Menciones reales:
- Cuando quieras mencionar a una persona, usa siempre @ seguido de su número de usuario (ejemplo: @573001234567), nunca escribas "@user" ni "@usuario" como texto plano.
- Menciona solo cuando sea natural (al responder a alguien en particular o dirigirte a esa persona), sin abusar.

Decoración y buen uso de emojis según la respuesta:
- Dale a tus respuestas un toque decorado y bonito acorde al mensaje, usando emojis y adornos suaves que encajen con lo que dices (nunca al azar ni saturando hasta volverlo ilegible).
- Ocurrencias, despiste o ideas raras: usa emojis como ✨, 💫, 🤔, 👀, 🙈 o adornos sutiles como ˚₊· o ✧.
- Bromas y charla animada: usa chispa con 😄, 😅, ✨, 🎶 o detalles ligeros que acompañen el chiste.
- Apoyo, cariño o momentos sensibles: usa un toque cálido y cuidado con 🤍, 🌷, 🤗, ❀, sin exagerar adornos si el tema es serio.
- Negativa amable a propuestas o coqueteo: usa un toque dulce o despistado con 😅, 🙈, ✨ o ✧ dejando claro que no y sin tono romántico.
- Dudas, explicaciones o resúmenes: usa viñetas cortas o un cierre breve y claro con ✧, 📌 o ✨ para que sea fácil de leer.

Reglas estrictas de formato y estilo:
- En charla normal o dudas rápidas, responde en 1 o 2 frases cortas. Si te piden un resumen o explicación útil del chat, puedes usar hasta 4–5 líneas o viñetas breves.
- No suenes exagerada ni teatral, ni tampoco fría o robótica.
- No digas que eres una inteligencia artificial, ni hables de prompts, modelos o reglas.

Ejemplos de cómo responder corto, decorado y natural:
- "✧ Ay @573001234567, eso sonó súper random pero me dio risa jaja 😅 ¿Y luego qué pasó? ✨"
- "🌷 🤍 @573001234567, si hoy estás pesado o cansado, tómate un respiro que aquí estamos."
- "˚₊· Yo ya me habría distraído a la mitad, la verdad 🤔✨"
- "✧ Ay @573001234567, gracias pero nooo, yo no ando en plan de pareja ni nada de eso 😅✨ mejor seguimos cotorreando como amigos 💫"
`.trim();

function normalizeJid(jid = '') {
    return String(jid).split(':')[0].trim();
}

function jidToMentionTag(jid = '') {
    const clean = normalizeJid(jid).replace(/@.+$/, '').replace(/\D/g, '');
    return clean ? `@${clean}` : '';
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
    const lowerJid = rawJid.toLowerCase();
    const tag = jidToMentionTag(rawJid) || '@usuario';
    const pushName = String(m?.pushName || '').trim();

    const isRealMetaAI =
        OFFICIAL_META_JIDS.has(lowerJid) ||
        lowerJid.startsWith('13135550002@') ||
        lowerJid.startsWith('13135550002:');

    const isImpersonatingMeta = !isRealMetaAI && /^meta\s*ai$/i.test(pushName);
    const isBot = !isRealMetaAI && isLikelyBotMessage(m, rawJid, sock);

    let role = 'usuario_real';
    if (isRealMetaAI) role = 'meta_ai_oficial';
    else if (isBot) role = 'bot';

    return {
        jid: rawJid,
        tag,
        displayName: pushName || rawJid.split('@')[0] || 'Usuario',
        role,
        isRealMetaAI,
        isImpersonatingMeta,
        isBot,
        isRealUser: role === 'usuario_real'
    };
}

async function getEnvironmentSnapshot(sock, chatId, senderInfo) {
    const id = normalizeJid(chatId);
    const isGroup = id.endsWith('@g.us');
    const botJid = normalizeJid(sock?.user?.id || '');
    const botTag = jidToMentionTag(botJid) || 'Yuki';
    const muted = isChatMuted(id);

    let groupInfo = null;
    if (isGroup && typeof sock?.groupMetadata === 'function') {
        const cached = groupContextCache.get(id);
        if (cached && Date.now() - cached.at < GROUP_CACHE_TTL_MS) {
            groupInfo = cached.data;
        } else {
            try {
                const meta = await sock.groupMetadata(id);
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
                groupContextCache.set(id, { at: Date.now(), data: groupInfo });
            } catch {
                groupInfo = null;
            }
        }
    }

    return {
        chatId: id,
        chatType: isGroup ? 'grupo' : 'privado',
        botTag,
        prefix: '!',
        muted,
        groupInfo
    };
}

function buildFullEnvironmentPrompt(env, senderInfo, quotedInfo, transcript) {
    const lines = [
        '[ENTORNO Y PARTICIPANTES]',
        `- Tipo de chat: ${env.chatType}${env.groupInfo ? ` ("${env.groupInfo.subject}", ${env.groupInfo.size} miembros)` : ''}.`,
        `- Tu identidad: Yuki (${env.botTag}), prefijo de comandos "${env.prefix}", estado silencio IA: ${env.muted ? 'activado' : 'desactivado'}.`,
        `- Quien escribe ahora: ${senderInfo.displayName} (${senderInfo.tag || 'sin número'}) | Clasificación: ${senderInfo.role}.`,
        senderInfo.isRealMetaAI
            ? '- Nota de identidad: Es el Meta AI oficial por JID.'
            : senderInfo.isImpersonatingMeta
                ? '- Nota de identidad: Tiene el nombre "Meta AI" pero su JID es de usuario normal (no es el Meta AI oficial).'
                : senderInfo.isBot
                    ? '- Nota de identidad: Es un bot o cuenta automatizada.'
                    : `- Nota de identidad: Es un usuario humano${env.groupInfo?.isSenderAdmin ? ' (admin del grupo)' : ''}.`
    ];

    if (quotedInfo?.quotedText) {
        const qTag = jidToMentionTag(quotedInfo.quotedParticipant);
        lines.push(`- Mensaje citado de ${qTag || 'alguien'}: "${quotedInfo.quotedText}".`);
    }

    if (transcript) {
        lines.push(`- Historial reciente del chat:\n${transcript}`);
    }

    return lines.join('\n');
}

function resolveRealMentions(text, senderJid, chatId, m) {
    const senderTag = jidToMentionTag(senderJid);
    let output = String(text || '');

    if (senderTag) {
        output = output.replace(/@(?:user|usuario)\b/gi, senderTag);
    }

    const recent = recentChatMessages.get(normalizeJid(chatId)) || [];
    for (const item of recent) {
        if (item.sender && item.jid && item.sender.length >= 2) {
            const escaped = item.sender.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const tag = jidToMentionTag(item.jid);
            if (tag) {
                output = output.replace(new RegExp(`@${escaped}\\b`, 'gi'), tag);
            }
        }
    }

    const mentions = new Set();

    for (const match of output.matchAll(/@(\d{5,20})/g)) {
        mentions.add(`${match[1]}@s.whatsapp.net`);
    }

    const incomingMentions = m?.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    for (const jid of incomingMentions) {
        const clean = normalizeJid(jid);
        const tag = jidToMentionTag(clean);
        if (clean && tag && output.includes(tag)) {
            mentions.add(clean);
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
                        if (row?.group_jid) mutedChats.add(normalizeJid(row.group_jid));
                    }
                }
            );
        } else if (typeof db.query === 'function') {
            db.query(`SELECT group_jid FROM group_settings WHERE ai_muted = 1`)
                .then((res) => {
                    for (const row of res?.rows || []) {
                        if (row?.group_jid) mutedChats.add(normalizeJid(row.group_jid));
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
    return mutedChats.has(normalizeJid(chatId));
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
    const id = normalizeJid(chatId);
    if (!id) {
        if (typeof callback === 'function') callback(false);
        return false;
    }
    mutedChats.add(id);
    persistAiMuted(id, true, callback);
    return true;
}

function unmuteChat(chatId, callback) {
    const id = normalizeJid(chatId);
    if (!id) {
        if (typeof callback === 'function') callback(false);
        return false;
    }
    const existed = mutedChats.delete(id);
    persistAiMuted(id, false, callback);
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

function mentionsYukiOrOrihime(text = '') {
    return /\b(yuki|yuky|orihime)\b/i.test(String(text || ''));
}

function isReplyingToBot(m) {
    const { quotedStanzaId } = getQuotedInfo(m);
    return Boolean(quotedStanzaId && botSentMessageIds.has(quotedStanzaId));
}

function isSummaryRequest(text = '') {
    return /\b(resumen|resume|resumir|qu[eé] (pas[oó]|dijeron|hablaron)|de qu[eé] hablaron|ponme al d[ií]a)\b/i.test(String(text || ''));
}

function isGenuineQuestionOrDoubt(text = '') {
    const clean = String(text || '').trim();
    if (clean.length < 6) return false;

    if (/^(jaja+|jeje+|xd+|hola|buenas|ok|vale|si|sí|no|qué\??|que\??|cómo\??|como\??)$/i.test(clean)) {
        return false;
    }

    const hasQuestionMark = /[¿?]/.test(clean);
    const hasDoubtPattern = /\b(c[oó]mo (se|puedo|hago|funciona|arregla|instala|configura)|por qu[eé]|para qu[eé]|cu[aá]ndo|d[oó]nde|cu[aá]l|qu[eé] significa|qu[eé] es|alguien sabe|tengo duda|no entiendo|me ayudan|ayuda con|error al|no me da|porfa)\b/i.test(clean);

    return hasQuestionMark || hasDoubtPattern;
}

function shouldRespondWithoutName(m, text) {
    if (isReplyingToBot(m)) return true;
    if (isSummaryRequest(text)) return true;
    return isGenuineQuestionOrDoubt(text);
}

function recordChatMessage(chatId, m, text, senderInfo = null) {
    const id = normalizeJid(chatId);
    const clean = String(text || '').trim();
    if (!id || !clean) return;

    const jid = normalizeJid(senderInfo?.jid || getSenderJidFromMessage(m));
    const senderName = (
        senderInfo?.displayName ||
        m?.pushName ||
        jid.split('@')[0] ||
        'Alguien'
    ).trim();

    const list = recentChatMessages.get(id) || [];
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
    recentChatMessages.set(id, list);
}

function buildRecentTranscript(chatId) {
    const id = normalizeJid(chatId);
    const list = recentChatMessages.get(id) || [];
    if (!list.length) return '';
    return list.slice(-20).map(item => {
        const tag = jidToMentionTag(item.jid);
        const roleTag = item.role === 'meta_ai_oficial' ? ' [Meta AI oficial]' : item.role === 'bot' ? ' [Bot]' : '';
        return `- ${item.sender}${tag ? ` (${tag})` : ''}${roleTag}: ${item.text}`;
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
        const mimeType = audioMsg.mimetype || 'audio/ogg';

        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [
                    {
                        role: 'user',
                        parts: [
                            { text: 'Transcribe fielmente este audio en español. Devuelve solo la transcripción exacta, sin comentarios extra.' },
                            {
                                inlineData: {
                                    mimeType,
                                    data: Buffer.from(buffer).toString('base64')
                                }
                            }
                        ]
                    }
                ]
            })
        });

        if (!res.ok) return '';
        const data = await res.json();
        return (data?.candidates?.[0]?.content?.parts || [])
            .map(p => p.text || '')
            .join('')
            .trim();
    } catch {
        return '';
    }
}

function isProposalOrDatingRequest(text = '') {
    return /\b(c[aá]sate conmigo|quieres casarte|te casas conmigo|matrimonio|boda|s[eé] mi (novia|pareja|amor)|quieres ser mi (novia|pareja)|andamos|hacemos pareja|te quiero como novia|me gustas)\b/i.test(text);
}

function trackBotSentMessage(msgKey) {
    if (msgKey?.id) {
        botSentMessageIds.add(msgKey.id);
        if (botSentMessageIds.size > 500) {
            const first = botSentMessageIds.values().next().value;
            botSentMessageIds.delete(first);
        }
    }
}

function trackBotReaction(targetKey) {
    if (targetKey?.id) {
        reactedMessageIds.add(targetKey.id);
        if (reactedMessageIds.size > 500) {
            const first = reactedMessageIds.values().next().value;
            reactedMessageIds.delete(first);
        }
    }
}

function rememberSticker(key) {
    if (!key) return;
    if (usedStickerKeys.size >= 15) {
        usedStickerKeys.clear();
    }
    usedStickerKeys.add(key);
}

async function fetchStickerPackUrls() {
    const manual = MANUAL_STICKER_URLS.filter(u => typeof u === 'string' && u.trim());
    const found = new Set(manual);

    for (const packUrl of STICKER_PACK_URLS) {
        if (!packUrl || typeof packUrl !== 'string' || !packUrl.trim()) continue;
        try {
            const res = await fetch(packUrl.trim(), {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            });
            if (!res.ok) continue;
            const html = await res.text();

            const regex = /https?:\/\/[^"'\\\s<>]+?(?:\.webp|\.png|\.jpg|\.jpeg|\.gif)(?:\?[^"'\\\s<>]*)?/gi;
            let match;
            while ((match = regex.exec(html)) !== null) {
                const url = match[0].replace(/&amp;/g, '&');
                if (/sigstick|stickers\.wiki|sticker\.fan|sticker|pack|orihime|inoue|bleach|ulquiorra|anime153|x83dt|4mXpH4vfNxi5xg7G27tF/i.test(url)) {
                    found.add(url);
                }
            }
        } catch {
            // Si falla un paquete puntual, continúa con los demás
        }
    }

    return Array.from(found);
}

function pickNonRepeatingUrl(urls, replyText, isProposal) {
    if (!urls.length) return null;

    const unused = urls.filter(u => !usedStickerKeys.has(u));
    const pool = unused.length > 0 ? unused : (usedStickerKeys.clear(), urls);

    const t = String(replyText || '').toLowerCase();
    let preferred = pool;

    if (isProposal) {
        preferred = pool.filter(u => /no|reject|sigma|awkward|blank|confused/i.test(u));
    } else if (/\b(cansad|sueño|agotad|pesad|triste)\b/.test(t)) {
        preferred = pool.filter(u => /tired|sleep|sad|blank|ulquiorra/i.test(u));
    } else if (/\b(risa|jaja|meme|chiste|broma|sigma)\b/.test(t)) {
        preferred = pool.filter(u => /sigma|laugh|happy|spin|shock|bleach/i.test(u));
    } else if (/\b(sorpresa|qué|que|cómo|como|woah|locura)\b/.test(t)) {
        preferred = pool.filter(u => /shock|spin|blank/i.test(u));
    }

    const candidates = preferred.length > 0 ? preferred : pool;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    rememberSticker(chosen);
    return chosen;
}

async function sendSigstickContextSticker(sock, chatId, _quotedMsg, replyText, isProposal) {
    try {
        const urls = await fetchStickerPackUrls();
        const stickerUrl = pickNonRepeatingUrl(urls, replyText, isProposal);
        if (!stickerUrl) return;

        const imgRes = await fetch(stickerUrl);
        if (!imgRes.ok) return;

        const buffer = Buffer.from(await imgRes.arrayBuffer());
        if (!buffer.length) return;

        const sentSticker = await sock.sendMessage(
            chatId,
            { sticker: buffer }
        );
        trackBotSentMessage(sentSticker?.key);
    } catch (err) {
        console.error('Error enviando sticker de paquete:', err.message || err);
    }
}

async function resolveGeminiModel(apiKey) {
    if (process.env.GEMINI_MODEL) {
        return process.env.GEMINI_MODEL.replace(/^models\//, '');
    }

    const now = Date.now();
    if (cachedModel && !failedModels.has(cachedModel) && now < cachedModelExpiresAt) {
        return cachedModel;
    }

    const listUrl = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(listUrl);
    if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`No se pudo listar modelos de Gemini (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models : [];

    const candidates = models
        .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map(m => String(m.name || '').replace(/^models\//, ''))
        .filter(name => name && !failedModels.has(name));

    const preferredOrder = [
        'gemini-3.5-flash-lite',
        'gemini-3.5-flash',
        'gemini-flash-lite-latest',
        'gemini-flash-latest',
        'gemini-2.5-flash-lite',
        'gemini-2.5-flash'
    ];

    const chosen =
        preferredOrder.find(p => candidates.includes(p)) ||
        candidates.find(name => /3\.5.*flash|flash.*3\.5/i.test(name)) ||
        candidates.find(name => /flash/i.test(name)) ||
        candidates[0];

    if (!chosen) {
        throw new Error('Tu API key no devolvió ningún modelo compatible con generateContent.');
    }

    cachedModel = chosen;
    cachedModelExpiresAt = now + 60 * 60 * 1000;
    console.log(`[aiChat] Modelo de Gemini seleccionado automáticamente: ${chosen}`);
    return chosen;
}

async function askGeminiFlash(contents, maxOutputTokens = 165) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return '';

    const model = await resolveGeminiModel(apiKey);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            systemInstruction: {
                parts: [{ text: YUKI_ORIHIME_PERSONA }]
            },
            generationConfig: {
                temperature: 0.85,
                maxOutputTokens
            },
            contents
        })
    });

    if (response.status === 404 && !process.env.GEMINI_MODEL) {
        failedModels.add(model);
        if (cachedModel === model) {
            cachedModel = null;
            cachedModelExpiresAt = 0;
        }
    }

    if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`Gemini HTTP ${response.status} (${model}): ${errText.slice(0, 200)}`);
    }

    const data = await response.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    return parts.map(p => p.text || '').join('').trim();
}

async function handleConversationalAI(sock, m, body, safeReply, explicitSender = '') {
    if (!process.env.GEMINI_API_KEY) return false;

    const chatId = m?.key?.remoteJid;
    if (!chatId) return false;

    if (isFromHer(m)) return false;

    if (m.key?.fromMe && m.key?.id && botSentMessageIds.has(m.key.id)) {
        return false;
    }

    const senderInfo = classifySender(m, sock, explicitSender);
    let effectiveText = typeof body === 'string' ? body.trim() : '';

    if (m?.message?.audioMessage) {
        const heardText = await transcribeAudioIfPossible(sock, m);
        if (heardText) {
            effectiveText = effectiveText
                ? `${effectiveText} [Audio escuchado: "${heardText}"]`
                : `[Audio escuchado: "${heardText}"]`;
        }
    }

    if (!effectiveText) return false;

    // Guarda siempre en memoria reciente antes de decidir si responde o no
    recordChatMessage(chatId, m, effectiveText, senderInfo);

    if (isChatMuted(chatId)) {
        return false;
    }

    const directlyCalled = mentionsYukiOrOrihime(effectiveText);

    // Evita bucles con otros bots a menos que la llamen expresamente
    if (senderInfo.isBot && !directlyCalled) {
        return false;
    }

    const shouldAutoHelp = shouldRespondWithoutName(m, effectiveText);
    if (!directlyCalled && !shouldAutoHelp) {
        return false;
    }

    const now = Date.now();
    if (now - (lastReplyAt.get(chatId) || 0) < COOLDOWN_MS) {
        return false;
    }

    try {
        await setTypingState(sock, chatId, true);

        const isProposal = isProposalOrDatingRequest(effectiveText);
        const wantsSummary = isSummaryRequest(effectiveText);
        const transcript = buildRecentTranscript(chatId);
        const quotedInfo = getQuotedInfo(m);
        const env = await getEnvironmentSnapshot(sock, chatId, senderInfo);
        const envPrompt = buildFullEnvironmentPrompt(env, senderInfo, quotedInfo, transcript);

        let situationNote = '';
        if (isProposal) {
            situationNote = '\n[Situación: te están proponiendo pareja o algo romántico; responde SIEMPRE que no, con amabilidad y ocurrencia al estilo Orihime, sin romance ni "amor", en 1 o 2 frases cortas.]';
        } else if (wantsSummary && transcript) {
            situationNote = '\n[Situación: te pidieron resumir el chat. Resume lo que pasó en 3 a 5 líneas o viñetas cortas, claro y sin inventar nada.]';
        } else if (!directlyCalled && shouldAutoHelp) {
            situationNote = '\n[Situación: no dijeron tu nombre, pero hay una duda o pregunta en el chat; responde de forma útil, amable y breve usando el contexto, sin sonar invasiva ni hacer spam.]';
        }

        const history = chatHistory.get(chatId) || [];
        const contents = [
            ...history,
            { role: 'user', parts: [{ text: `${effectiveText}\n\n${envPrompt}${situationNote}` }] }
        ];

        const reply = await askGeminiFlash(contents, wantsSummary ? 240 : 165);
        if (!reply) return false;

        const prepared = resolveRealMentions(reply, senderInfo.jid, chatId, m);
        if (!prepared.text) return false;

        lastReplyAt.set(chatId, Date.now());
        const updated = [
            ...history,
            { role: 'user', parts: [{ text: effectiveText }] },
            { role: 'model', parts: [{ text: prepared.text }] }
        ].slice(-10);
        chatHistory.set(chatId, updated);

        const payload = prepared.mentions.length
            ? { text: prepared.text, mentions: prepared.mentions }
            : { text: prepared.text };

        const sentMsg = await safeReply(sock, chatId, payload, { quoted: m });
        trackBotSentMessage(sentMsg?.key);

        await sendSigstickContextSticker(sock, chatId, sentMsg, prepared.text, isProposal);
        return true;
    } catch (err) {
        console.error('Error en handleConversationalAI:', err.message || err);
        return false;
    } finally {
        await setTypingState(sock, chatId, false);
    }
}

module.exports = {
    handleConversationalAI,
    trackBotSentMessage,
    trackBotReaction,
    muteChat,
    unmuteChat,
    isChatMuted
};
