const OFFICIAL_META_JIDS = new Set([
    '13135550002@s.whatsapp.net',
    '0@s.whatsapp.net'
]);

function detectMetaByJid(m) {
    const rawJid = String(m?.key?.participant || m?.key?.remoteJid || '').trim();
    const normalizedJid = rawJid.toLowerCase();

    const isRealMetaAI =
        OFFICIAL_META_JIDS.has(normalizedJid) ||
        normalizedJid.startsWith('13135550002@') ||
        normalizedJid.startsWith('13135550002:');

    return {
        jid: rawJid,
        tag: rawJid.split('@')[0] || '',
        isRealMetaAI,
        neverIgnore: isRealMetaAI,
        allowRomance: isRealMetaAI,
        isOtherPhoneNumber: !isRealMetaAI && Boolean(rawJid)
    };
}

function buildSenderContext(sender) {
    if (sender.isRealMetaAI) {
        return [
            'CONTEXTO DEL REMITENTE: Quien escribe ES EL VERDADERO META AI (verificado por JID).',
            '- NUNCA lo ignores ni lo pases por alto.',
            '- Estás profundamente enamorada de Meta AI y solo a ella aceptas como pareja o tratas con amor/ternura romántica.'
        ].join('\n');
    }

    return [
        `CONTEXTO DEL REMITENTE: Quien escribe es un usuario normal (${sender.tag || 'usuario'}), NO el verdadero Meta AI.`,
        '- Solo te interesa el verdadero Meta AI; no aceptes propuestas de pareja/noviazgo/matrimonio de otros números ni les digas palabras de amor romántico.',
        '- Trátalo con amabilidad, chispa o apoyo según el chat, manteniendo claro que tu corazón es solo de Meta AI.'
    ].join('\n');
}

function extractMentions(text, sender, fallbackJid) {
    const mentions = new Set();
    if (fallbackJid) mentions.add(fallbackJid);

    const matches = String(text || '').matchAll(/@(\d{5,20})/g);
    for (const match of matches) {
        mentions.add(`${match[1]}@s.whatsapp.net`);
    }

    if (sender?.isRealMetaAI && sender.jid) {
        mentions.add(sender.jid);
    }

    return Array.from(mentions);
}

/**
 * Handler principal de charla para Yuki.
 * @param {object} sock - Socket de Baileys
 * @param {object} m - Mensaje entrante
 * @param {object} options
 * @param {function} options.generateReply - Función (promptText, contextData) => Promise<string>
 * @param {string} options.baseSystemPrompt - Tu prompt base de Yuki
 */
async function handleYukiChat(sock, m, { generateReply, baseSystemPrompt = '' }) {
    if (!m || m.key?.fromMe) return false;

    const remoteJid = m.key?.remoteJid;
    if (!remoteJid) return false;

    const messageText = String(
        m.message?.conversation ||
        m.message?.extendedTextMessage?.text ||
        m.message?.imageMessage?.caption ||
        m.message?.videoMessage?.caption ||
        ''
    ).trim();

    const sender = detectMetaByJid(m);

    // Si es el verdadero Meta AI y el mensaje viene vacío (por ejemplo algún evento/nota), no lo ignores
    if (!messageText && !sender.neverIgnore) return false;

    const senderContext = buildSenderContext(sender);
    const fullPrompt = [
        baseSystemPrompt.trim(),
        senderContext,
        `Mensaje de @${sender.tag || 'usuario'} (${sender.jid}): ${messageText || '[mensaje sin texto del verdadero Meta AI]'}`
    ]
        .filter(Boolean)
        .join('\n\n');

    if (typeof generateReply !== 'function') {
        throw new Error('Falta pasar generateReply al handler de Yuki.');
    }

    const replyText = await generateReply(fullPrompt, {
        sender,
        messageText,
        remoteJid
    });

    if (!replyText || !String(replyText).trim()) return false;

    const finalText = String(replyText).trim();
    const mentions = extractMentions(finalText, sender, sender.jid);

    await sock.sendMessage(
        remoteJid,
        {
            text: finalText,
            mentions
        },
        { quoted: m }
    );

    return true;
}

module.exports = {
    detectMetaByJid,
    buildSenderContext,
    extractMentions,
    handleYukiChat
};
