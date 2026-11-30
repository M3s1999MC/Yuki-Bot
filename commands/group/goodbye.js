const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

function ensureGroupExists(groupJid) {
    return new Promise((resolve) => {
        if (!groupJid || typeof db.getSafeGroup !== 'function') {
            return resolve();
        }
        db.getSafeGroup(groupJid, () => resolve());
    });
}

async function setGoodbyeEnabled(groupJid, enabled) {
    await ensureGroupExists(groupJid);
    const value = enabled ? 1 : 0;

    if (typeof db.updateUser === 'function') {
        const updated = await new Promise((resolve) => {
            db.updateUser(groupJid, { goodbye_enabled: value }, (err) => {
                resolve(!err);
            });
        });
        if (updated) return;
    }

    await new Promise((resolve, reject) => {
        db.run(
            `UPDATE group_settings SET goodbye_enabled = ? WHERE group_jid = ?`,
            [value, groupJid],
            (err) => {
                if (err) reject(err);
                else resolve();
            }
        );
    });
}

async function isSenderAdmin(sock, groupJid, senderJid) {
    if (!sock || typeof sock.groupMetadata !== 'function' || !senderJid) {
        return true;
    }
    try {
        const metadata = await sock.groupMetadata(groupJid);
        const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];
        const match = participants.find((p) => {
            const pId = normalizeJid(p?.id || '');
            const pLid = normalizeJid(p?.lid || p?.jid || '');
            return pId === senderJid || pLid === senderJid;
        });
        if (!match) return false;
        return match.admin === 'admin' || match.admin === 'superadmin';
    } catch {
        return true;
    }
}

module.exports = {
    name: 'goodbye',
    aliases: ['despedida'],
    category: 'groups',
    description: 'Activa o desactiva la despedida del grupo.',

    async execute(sock, m, args = []) {
        const jid = normalizeJid(m?.key?.remoteJid || m?.chat || '');
        const sender = normalizeJid(getMessageSenderJid(m, sock));
        const estado = Array.isArray(args)
            ? String(args[0] || '').trim().toLowerCase()
            : String(args || '').trim().split(/\s+/)[0]?.toLowerCase();

        const sendYuki = async (text) => {
            if (!jid) return;
            return await sock.sendMessage(jid, { text }, { quoted: m });
        };

        if (!jid.endsWith('@g.us')) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Despedida*',
                    '────────────────────',
                    '✦ Este comando solo funciona dentro de grupos ✨'
                ].join('\n')
            );
        }

        if (!['on', 'off'].includes(estado)) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Despedida*',
                    '────────────────────',
                    '✦ Elige si quieres encender o apagar los mensajes de despedida 🌸',
                    '✧ *Uso:* `!goodbye on` o `!goodbye off` ✨'
                ].join('\n')
            );
        }

        const allowed = await isSenderAdmin(sock, jid, sender);
        if (!allowed) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Despedida*',
                    '────────────────────',
                    '✦ Solo los administradores del grupo pueden cambiar este ajuste 🌸'
                ].join('\n')
            );
        }

        const enabled = estado === 'on';

        try {
            await setGoodbyeEnabled(jid, enabled);

            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Despedida*',
                    '────────────────────',
                    enabled
                        ? '✦ ¡Listo, activé los mensajes de despedida en el grupo! 👋✨'
                        : '✦ ¡Listo, desactivé los mensajes de despedida en el grupo! 🌸',
                    `✧ *Estado:* *${enabled ? 'ON' : 'OFF'}*`
                ].join('\n')
            );
        } catch (err) {
            console.error('❌ Error al actualizar despedida:', err?.message || err);
            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Despedida*',
                    '────────────────────',
                    '✦ Ay, algo falló al guardar el ajuste en la base de datos 😅 ya lo revisamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
