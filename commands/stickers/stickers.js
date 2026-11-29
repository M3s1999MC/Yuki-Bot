const { makeSticker } = require('../../utils/stickerMaker');
const { resolveMedia } = require('../../utils/mediaSource');

module.exports = {
    name: 'sticker',
    aliases: ['s'],
    category: 'stickers',
    description: 'Convierte una imagen o video en sticker. Usa `!s a` para sticker con audio.',

    async execute(sock, m, args = []) {
        const jid = m.key.remoteJid;
        const firstArg = String(args?.[0] || '').trim().toLowerCase();

        if (firstArg === 'a' || firstArg === 'audio') {
            const saCmd = require('./sa');
            return saCmd.execute(sock, m, args.slice(1));
        }

        const media = resolveMedia(m);
        if (!media) {
            return await sock.sendMessage(jid, { text: '⚠️ Por favor responde a una imagen o video, o envía uno con el comando `!s`.' }, { quoted: m });
        }

        try {
            await sock.sendMessage(jid, { text: '🔄 Creando sticker...' }, { quoted: m });
            // Baileys es ESM: en Node 20 no se puede usar require() en el nivel superior.
            const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
            const buffer = await downloadMediaMessage(
                media.source,
                'buffer',
                {},
                { logger: sock.logger || console, reuploadRequest: sock.updateMediaMessage }
            );
            const sticker = await makeSticker(buffer, { video: media.type === 'video' });
            await sock.sendMessage(jid, { sticker }, { quoted: m });
        } catch (err) {
            console.error('Error al crear sticker:', err.message);
            await sock.sendMessage(jid, { text: `❌ No se pudo convertir el archivo en sticker. ${err.message}` }, { quoted: m });
        }
    }
};
