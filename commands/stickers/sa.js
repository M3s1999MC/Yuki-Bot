const { makeStickerWithAudio } = require('../../utils/stickerMaker');
const { resolveMedia } = require('../../utils/mediaSource');
const { sendSoundSticker } = require('../../utils/soundSticker');
const { trackBotSentMessage } = require('../../handlers/aiChat');

module.exports = {
    name: 'sa',
    aliases: ['saudio', 'stickeraudio', 'sconaudio'],
    category: 'stickers',
    description: 'Convierte un video en sticker animado con sonido (sticker con audio de WhatsApp).',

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

            // Sticker con sonido nativo de WhatsApp: el audio viaja dentro del sticker.
            let note = null;
            if (!audio) {
                note = '🔇 Ese video no tiene audio, así que quedó como sticker animado normal.';
            } else {
                try {
                    const sent = await sendSoundSticker(sock, jid, sticker, audio, { quoted: m });
                    trackBotSentMessage?.(sent?.key);
                    return;
                } catch (nativeErr) {
                    console.error('[sa] Falló el envío del sticker con sonido:', nativeErr.stack || nativeErr.message || nativeErr);
                    note = '⚠️ No pude adjuntarle el audio al sticker, así que lo mandé sin sonido.';
                }
            }

            const sentSticker = await sock.sendMessage(jid, { sticker }, { quoted: m });
            trackBotSentMessage?.(sentSticker?.key);
            if (note) {
                const sentNote = await sock.sendMessage(jid, { text: note }, { quoted: m });
                trackBotSentMessage?.(sentNote?.key);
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
