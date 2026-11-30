const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');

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

async function clearGameField(senderJid) {
    await ensureUserExists(senderJid);

    if (typeof db.updateProfileField === 'function') {
        return await db.updateProfileField(senderJid, 'game_fav', null);
    }

    if (typeof db.updateUser === 'function') {
        return await new Promise((resolve, reject) => {
            db.updateUser(senderJid, { game_fav: null }, (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    return await new Promise((resolve, reject) => {
        db.run(`UPDATE users SET game_fav = NULL WHERE jid = ?`, [senderJid], (err) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

module.exports = {
    name: 'delgame',
    aliases: ['deljuego', 'removegame', 'removejuego', 'quitargame', 'quitarjuego'],
    category: 'profile',
    description: 'Eliminar tu juego favorito del perfil.',

    async execute(sock, m, args) {
        const jid = m?.key?.remoteJid;
        const sender = normalizeJid(getMessageSenderJid(m, sock));

        const sendYuki = async (text) => {
            if (!jid) return;
            return await sock.sendMessage(jid, { text }, { quoted: m });
        };

        try {
            await clearGameField(sender);

            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Juego Favorito*',
                    '────────────────────',
                    '✦ ¡Listo, ya quité tu juego favorito de tu tarjeta de perfil! 🎮✨',
                    '✧ Cuando quieras poner otro, solo dime con `!setgame <juego>` 🌸'
                ].join('\n')
            );
        } catch (err) {
            console.error('❌ Error al eliminar juego favorito:', err?.message || err);
            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Juego Favorito*',
                    '────────────────────',
                    '✦ Ay, algo falló al quitarlo de la base de datos 😅 ya lo revisamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
