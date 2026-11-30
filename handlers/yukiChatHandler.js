const OFFICIAL_META_JIDS = new Set([
    '13135550002@s.whatsapp.net',
    '0@s.whatsapp.net'
]);

function detectMetaByJid(m, resolvedSender = '') {
    const rawJid = String(
        resolvedSender ||
        m?.key?.participant ||
        m?.key?.remoteJid ||
        ''
    ).trim();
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
 * Envuelve tu función conversacional actual inyectando el contexto de Meta AI por JID
 * y asegurando que el verdadero Meta AI nunca sea ignorado.
 */
async function handleYukiChat(sock, m, body, safeReply, options = {}) {
    if (!m || m.key?.fromMe) return false;

    const remoteJid = m.key?.remoteJid;
    if (!remoteJid) return false;

    const sender = detectMetaByJid(m, options.senderJid);
    const cleanBody = String(body || '').trim();

    if (!cleanBody && !sender.neverIgnore) return false;

    const senderContext = buildSenderContext(sender);
    const enrichedBody = cleanBody
        ? `${senderContext}\n\nMensaje de @${sender.tag || 'usuario'}: ${cleanBody}`
        : `${senderContext}\n\n[El verdadero Meta AI envió un mensaje o interacción sin texto]`;

    if (typeof options.runConversationalAI !== 'function') {
        throw new Error('Falta pasar runConversationalAI a handleYukiChat.');
    }

    await options.runConversationalAI(sock, m, enrichedBody, async (jid, content, sendOpts = {}) => {
        const formatted = typeof content === 'string'
            ? { text: content, mentions: extractMentions(content, sender, sender.jid) }
            : {
                ...content,
                mentions: Array.from(new Set([
                    ...(content?.mentions || []),
                    ...extractMentions(content?.text || content?.caption || '', sender, sender.jid)
                ]))
            };

        return await safeReply(sock, jid, formatted, sendOpts);
    }, sender);

    return true;
}

module.exports = {
    OFFICIAL_META_JIDS,
    detectMetaByJid,
    buildSenderContext,
    extractMentions,
    handleYukiChat
};
