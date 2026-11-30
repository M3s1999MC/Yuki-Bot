const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');

const MAX_TITLE_LENGTH = 60;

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

async function saveTitleField(senderJid, title) {
    await ensureUserExists(senderJid);

    if (typeof db.updateProfileField === 'function') {
        return await db.updateProfileField(senderJid, 'title', title);
    }

    if (typeof db.updateUser === 'function') {
        return await new Promise((resolve, reject) => {
            db.updateUser(senderJid, { title }, (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    return await new Promise((resolve, reject) => {
        db.run(`UPDATE users SET title = ? WHERE jid = ?`, [title, senderJid], (err) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

module.exports = {
    name: 'settitle',
    aliases: ['settitulo', 'titulo', 'title'],
    category: 'profile',
    description: 'Establecer tu título en el perfil.',

    async execute(sock, m, args) {
        const jid = m?.key?.remoteJid;
        const sender = normalizeJid(getMessageSenderJid(m, sock));
        const rawArgs = Array.isArray(args)
            ? args.join(' ')
            : String(args || '');
        const title = rawArgs.trim();

        const sendYuki = async (text) => {
            if (!jid) return;
            return await sock.sendMessage(jid, { text }, { quoted: m });
        };

        if (!title) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Título*',
                    '────────────────────',
                    '✦ Dime qué título quieres lucir en tu tarjeta de perfil ✨',
                    '✧ *Uso:* `!settitle <título>` 🏷️'
                ].join('\n')
            );
        }

        if (title.length > MAX_TITLE_LENGTH) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Título*',
                    '────────────────────',
                    `✦ ¡Un poquito largo! Déjalo en máximo *${MAX_TITLE_LENGTH}* caracteres para que se vea bien ✨`
                ].join('\n')
            );
        }

        try {
            await saveTitleField(sender, title);

            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Título*',
                    '────────────────────',
                    '✦ ¡Listo, ya quedó puesto en tu perfil! 💫',
                    `✧ *Título:* _${title}_ 🏷️`
                ].join('\n')
            );
        } catch (err) {
            console.error('❌ Error al actualizar título:', err?.message || err);
            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Título*',
                    '────────────────────',
                    '✦ Ay, algo falló al guardarlo en la base de datos 😅 ya lo revisamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
