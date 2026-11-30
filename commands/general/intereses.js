const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');

const MAX_INTERESTS_LENGTH = 150;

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

async function saveInterestsField(senderJid, interestsText) {
    await ensureUserExists(senderJid);

    if (typeof db.updateProfileField === 'function') {
        return await db.updateProfileField(senderJid, 'interests', interestsText);
    }

    if (typeof db.updateUser === 'function') {
        return await new Promise((resolve, reject) => {
            db.updateUser(senderJid, { interests: interestsText }, (err) => {
                if (err) reject(err);
                else resolve();
            });
        });
    }

    return await new Promise((resolve, reject) => {
        db.run(`UPDATE users SET interests = ? WHERE jid = ?`, [interestsText, senderJid], (err) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

module.exports = {
    name: 'intereses',
    aliases: ['gustos', 'setintereses', 'setgustos'],
    category: 'profile',
    description: 'Establece una lista de gustos o intereses en tu perfil.',

    async execute(sock, m, args) {
        const jid = m?.key?.remoteJid;
        const sender = normalizeJid(getMessageSenderJid(m, sock));
        const rawArgs = Array.isArray(args)
            ? args.join(' ')
            : String(args || '');
        const texto = rawArgs.trim();

        const sendYuki = async (text) => {
            if (!jid) return;
            return await sock.sendMessage(jid, { text }, { quoted: m });
        };

        if (!texto) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Intereses*',
                    '────────────────────',
                    '✦ Cuéntame qué cosas te llaman la atención para sumarlas a tu perfil ✨',
                    '✧ *Uso:* `!intereses Voleibol, Programar, Dibujar` 💫'
                ].join('\n')
            );
        }

        if (texto.length > MAX_INTERESTS_LENGTH) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Intereses*',
                    '────────────────────',
                    `✦ ¡Se pasó un poquito! Déjalo en máximo *${MAX_INTERESTS_LENGTH}* caracteres para que se vea limpio 😅✨`
                ].join('\n')
            );
        }

        try {
            await saveInterestsField(sender, texto);

            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Intereses*',
                    '────────────────────',
                    '✦ ¡Listo, ya guardé tus intereses en tu tarjeta! 🌸',
                    `✧ *Intereses:* _${texto}_ ✨`
                ].join('\n')
            );
        } catch (err) {
            console.error('❌ Error al actualizar intereses:', err?.message || err);
            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Intereses*',
                    '────────────────────',
                    '✦ Ay, algo falló al guardarlo en la base de datos 😅 ya lo revisamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
