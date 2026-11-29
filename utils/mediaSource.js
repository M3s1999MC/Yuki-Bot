const { getMessageContent } = require('./messageContent');

/**
 * Localiza la imagen o el video sobre el que se ejecuta un comando:
 * el mensaje citado (si lo hay) o el propio mensaje con su caption.
 * Devuelve { type, source } donde `source` es un WAMessage ({ key, message })
 * listo para downloadMediaMessage, o null si no hay imagen ni video.
 */
function resolveMedia(m, { allow = ['image', 'video'] } = {}) {
    const content = getMessageContent(m?.message) || {};
    const context =
        content.extendedTextMessage?.contextInfo ||
        content.imageMessage?.contextInfo ||
        content.videoMessage?.contextInfo ||
        null;

    const candidates = [];
    if (context?.quotedMessage) {
        const quotedContent = getMessageContent(context.quotedMessage) || {};
        candidates.push({
            content: quotedContent,
            key: {
                ...m.key,
                id: context.stanzaId || m.key.id,
                participant: context.participant || m.key.participant
            }
        });
    }
    candidates.push({ content, key: m.key });

    for (const { content: node, key } of candidates) {
        if (allow.includes('image') && node.imageMessage) {
            return { type: 'image', source: { key, message: { imageMessage: node.imageMessage } } };
        }
        if (allow.includes('video') && node.videoMessage) {
            return { type: 'video', source: { key, message: { videoMessage: node.videoMessage } } };
        }
    }
    return null;
}

module.exports = { resolveMedia };
