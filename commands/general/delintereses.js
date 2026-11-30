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

async function clearInterestsField(senderJid) {
    await ensureUserExists(senderJid);

    if (typeof db.updateProfileField === 'function') {
        return await db.updateProfileField(senderJid, 'interests', null);
    }

    if (typeof db.updateUser === 'function') {
        return await new Promise((resolve, reject) => {
            db.updateUser(senderJid, { interests: null }, (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    return await new Promise((resolve, reject) => {
        db.run(`UPDATE users SET interests = NULL WHERE jid = ?`, [senderJid], (err) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

module.exports = {
    name: 'delintereses',
    aliases: ['quitargustos', 'borrargustos', 'borrarintereses'],
    category: 'profile',
    description: 'Elimina los intereses de tu perfil.',

    async execute(sock, m) {
        const chatJid = m?.key?.remoteJid;
        const sender = normalizeJid(getMessageSenderJid(m, sock));

        const sendYuki = async (text) => {
            if (!chatJid) return;
            return await sock.sendMessage(chatJid, { text }, { quoted: m });
        };

        try {
            await clearInterestsField(sender);

            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Intereses*',
                    '────────────────────',
                    '✦ ¡Listo, ya quité tus intereses de tu tarjeta de perfil! 🌸✨',
                    '✧ Cuando quieras agregar otros, usa `!intereses <tus gustos>` 💫'
                ].join('\n')
            );
        } catch (err) {
            console.error('❌ Error al eliminar intereses:', err?.message || err);
            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Intereses*',
                    '────────────────────',
                    '✦ Ay, algo falló al quitarlos de la base de datos 😅 ya lo revisamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
