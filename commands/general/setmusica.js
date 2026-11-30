const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');

const MAX_MUSIC_LENGTH = 100;

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

function ensureUserExists(senderJid) {
    return new Promise((resolve) => {
        if (!senderJid || typeof db.getSafeUser !== 'function') {
            return resolve();
        }
        db.getSafeUser(senderJid, () => resolve());
    });
}

async function saveMusicField(senderJid, musicName) {
    await ensureUserExists(senderJid);

    if (typeof db.updateProfileField === 'function') {
        return await db.updateProfileField(senderJid, 'music_fav', musicName);
    }

    if (typeof db.updateUser === 'function') {
        return await new Promise((resolve, reject) => {
            db.updateUser(senderJid, { music_fav: musicName }, (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    return await new Promise((resolve, reject) => {
        db.run(`UPDATE users SET music_fav = ? WHERE jid = ?`, [musicName, senderJid], (err) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

module.exports = {
    name: 'setmusic',
    aliases: ['setmusica', 'setcancion', 'musica', 'cancion', 'music'],
    category: 'profile',
    description: 'Establecer tu música o canción favorita en el perfil.',

    async execute(sock, m, args) {
        const jid = m?.key?.remoteJid;
        const sender = normalizeJid(getMessageSenderJid(m, sock));
        const rawArgs = Array.isArray(args)
            ? args.join(' ')
            : String(args || '');
        const musicName = rawArgs.trim();

        const sendYuki = async (text) => {
            if (!jid) return;
            return await sock.sendMessage(jid, { text }, { quoted: m });
        };

        if (!musicName) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Música Favorita*',
                    '────────────────────',
                    '✦ Cuéntame qué canción, banda o ritmo te gusta para ponerlo en tu perfil ✨',
                    '✧ *Uso:* `!setmusic El Cuarteto de Nos` o `!setmusic Creep` 🎵'
                ].join('\n')
            );
        }

        if (musicName.length > MAX_MUSIC_LENGTH) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Música Favorita*',
                    '────────────────────',
                    `✦ ¡Se pasó de largo! Déjalo en máximo *${MAX_MUSIC_LENGTH}* caracteres para que quepa bonito 😅✨`
                ].join('\n')
            );
        }

        try {
            await saveMusicField(sender, musicName);

            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Música Favorita*',
                    '────────────────────',
                    '✦ ¡Anotado en tu perfil! Qué buena vibra 💫',
                    `✧ *Música:* _${musicName}_ 🎵`
                ].join('\n')
            );
        } catch (err) {
            console.error('❌ Error al guardar música favorita:', err);
            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Música Favorita*',
                    '────────────────────',
                    '✦ Ay, algo falló al guardarlo en la base de datos 😅 ya lo checamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
