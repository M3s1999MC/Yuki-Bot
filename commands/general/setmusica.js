const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');

const MAX_MUSIC_LENGTH = 100;

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

module.exports = {
    name: 'setmusic',
    aliases: ['setmusica', 'setcancion', 'musica', 'cancion', 'music'],
    category: 'profile',
    description: 'Establecer tu música o canción favorita en el perfil.',

    async execute(sock, m, args) {
        const jid = m.key.remoteJid;
        const sender = normalizeJid(getMessageSenderJid(m, sock));
        const rawArgs = Array.isArray(args)
            ? args.join(' ')
            : String(args || '');
        const musicName = rawArgs.trim();

        if (!musicName) {
            return await sock.sendMessage(jid, {
                text: [
                    '˚₊· 🌸 *Yuki • Música Favorita*',
                    '────────────────────',
                    '✦ Cuéntame qué canción, banda o ritmo te gusta para ponerlo en tu perfil ✨',
                    '✧ *Uso:* `!setmusic El Cuarteto de Nos` o `!setmusic Creep` 🎵'
                ].join('\n')
            }, { quoted: m });
        }

        if (musicName.length > MAX_MUSIC_LENGTH) {
            return await sock.sendMessage(jid, {
                text: [
                    '˚₊· 🌸 *Yuki • Música Favorita*',
                    '────────────────────',
                    `✦ ¡Se pasó de largo! Déjalo en máximo *${MAX_MUSIC_LENGTH}* caracteres para que quepa bonito 😅✨`
                ].join('\n')
            }, { quoted: m });
        }

        db.run(`UPDATE users SET music = ? WHERE jid = ?`, [musicName, sender], async (err) => {
            if (err) {
                console.error('❌ Error al guardar música favorita:', err.message);
                return await sock.sendMessage(jid, {
                    text: [
                        '˚₊· 🌸 *Yuki • Música Favorita*',
                        '────────────────────',
                        '✦ Ay, algo falló al guardarlo en la base de datos 😅 ya lo checamos luego, ¿sí? 🌷'
                    ].join('\n')
                }, { quoted: m });
            }

            await sock.sendMessage(jid, {
                text: [
                    '˚₊· 🌸 *Yuki • Música Favorita*',
                    '────────────────────',
                    '✦ ¡Anotado en tu perfil! Qué buena vibra 💫',
                    `✧ *Música:* _${musicName}_ 🎵`
                ].join('\n')
            }, { quoted: m });
        });
    }
};
