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

async function clearTitleField(senderJid) {
    await ensureUserExists(senderJid);

    if (typeof db.updateProfileField === 'function') {
        return await db.updateProfileField(senderJid, 'title', null);
    }

    if (typeof db.updateUser === 'function') {
        return await new Promise((resolve, reject) => {
            db.updateUser(senderJid, { title: null }, (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    return await new Promise((resolve, reject) => {
        db.run(`UPDATE users SET title = NULL WHERE jid = ?`, [senderJid], (err) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

module.exports = {
    name: 'deltitle',
    aliases: ['deltitulo', 'quitartitulo', 'borrartitulo'],
    category: 'profile',
    description: 'Elimina tu título del perfil.',

    async execute(sock, m, args) {
        const jid = m?.key?.remoteJid;
        const sender = normalizeJid(getMessageSenderJid(m, sock));

        const sendYuki = async (text) => {
            if (!jid) return;
            return await sock.sendMessage(jid, { text }, { quoted: m });
        };

        try {
            await clearTitleField(sender);

            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Título*',
                    '────────────────────',
                    '✦ ¡Listo, ya quité tu título de tu tarjeta de perfil! 🏷️✨',
                    '✧ Cuando quieras poner otro, usa `!settitle <título>` 🌸'
                ].join('\n')
            );
        } catch (err) {
            console.error('❌ Error al eliminar título:', err?.message || err);
            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Título*',
                    '────────────────────',
                    '✦ Ay, algo falló al quitarlo de la base de datos 😅 ya lo revisamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
