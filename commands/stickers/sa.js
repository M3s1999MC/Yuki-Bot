const { makeStickerWithAudio } = require('../../utils/stickerMaker');
const { resolveMedia } = require('../../utils/mediaSource');
const { trackBotSentMessage } = require('../../handlers/aiChat');

module.exports = {
    name: 'sa',
    aliases: ['saudio', 'stickeraudio', 'sconaudio'],
    category: 'stickers',
    description: 'Convierte un video en sticker animado y envía su audio justo después.',

    async execute(sock, m, args = []) {
        const jid = m?.key?.remoteJid;
        if (!jid) return;

        const media = resolveMedia(m, { allow: ['video'] });
        if (!media) {
            const sent = await sock.sendMessage(
                jid,
                { text: '✧ Responde a un video con `!sa` (o envía un video con `!sa` de caption) para hacerlo sticker con audio~ 🎬🔊' },
                { quoted: m }
            );
            trackBotSentMessage?.(sent?.key);
            return;
        }

        try {
            await sock.sendPresenceUpdate?.('composing', jid).catch(() => {});

            // Baileys es ESM: en Node 20 no se puede usar require() en el nivel superior.
            const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
            const buffer = await downloadMediaMessage(
                media.source,
                'buffer',
                {},
                { logger: sock.logger || console, reuploadRequest: sock.updateMediaMessage }
            );
            const { sticker, audio } = await makeStickerWithAudio(buffer);

            // WhatsApp no admite sonido dentro de un sticker: se envía el sticker animado
            // y a continuación el audio original del video.
            const sentSticker = await sock.sendMessage(jid, { sticker }, { quoted: m });
            trackBotSentMessage?.(sentSticker?.key);

            if (audio) {
                const sentAudio = await sock.sendMessage(
                    jid,
                    { audio, mimetype: 'audio/ogg; codecs=opus', ptt: false },
                    { quoted: m }
                );
                trackBotSentMessage?.(sentAudio?.key);
            }
        } catch (err) {
            console.error('[sa] Error creando sticker con audio:', err.message || err);
            const errMsg = await sock.sendMessage(
                jid,
                { text: `😅 No pude procesar ese video con \`!sa\`. ${err.message || ''}`.trim() },
                { quoted: m }
            );
            trackBotSentMessage?.(errMsg?.key);
        } finally {
            await sock.sendPresenceUpdate?.('paused', jid).catch(() => {});
        }
    }
};
