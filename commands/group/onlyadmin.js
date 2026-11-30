const onlyAdminChats = new Set();

let db = null;
try {
    db = require('../database/db');
} catch {
    try {
        db = require('../db');
    } catch {
        db = null;
    }
}

function normalizeChatId(jid = '') {
    return String(jid).split(':')[0].trim().toLowerCase();
}

function setOnlyAdminState(chatId, enabled) {
    const key = normalizeChatId(chatId);
    if (!key) return;

    if (enabled) {
        onlyAdminChats.add(key);
    } else {
        onlyAdminChats.delete(key);
    }

    if (typeof db?.setGroupOnlyAdmin === 'function') {
        try {
            db.setGroupOnlyAdmin(key, enabled);
        } catch (err) {
            console.error('Error guardando onlyAdmin:', err.message || err);
        }
    } else if (typeof db?.run === 'function') {
        try {
            db.run(
                `INSERT INTO group_settings (group_jid, only_admin) VALUES (?, ?)
                 ON CONFLICT(group_jid) DO UPDATE SET only_admin = excluded.only_admin`,
                [key, enabled ? 1 : 0],
                () => {}
            );
        } catch {}
    }
}

function isOnlyAdminEnabled(chatId) {
    const key = normalizeChatId(chatId);
    if (!key) return false;
    return onlyAdminChats.has(key);
}

module.exports = {
    name: 'onlyadmin',
    aliases: ['soloadmin'],
    category: 'groups',
    description: 'Activar o desactivar que el bot solo responda a los administradores del grupo.',
    isOnlyAdminEnabled,

    async execute(sock, m, args) {
        const jid = m.key.remoteJid;
        const estado = args[0]?.toLowerCase();

        if (!['on', 'off'].includes(estado)) {
            return await sock.sendMessage(jid, {
                text: [
                    '˚₊· 🌸 *Yuki • Modo Solo Admins*',
                    '────────────────────',
                    '✦ *Uso correcto:* `!onlyadmin on` o `!onlyadmin off`',
                    '✧ *Tip:* Con `off` todos pueden volver a usarme.'
                ].join('\n')
            }, { quoted: m });
        }

        const enabled = estado === 'on';
        setOnlyAdminState(jid, enabled);

        await sock.sendMessage(jid, {
            text: enabled
                ? [
                    '˚₊· 🛡️ *Yuki • Modo Solo Admins*',
                    '────────────────────',
                    '✦ *Estado:* `ACTIVADO`',
                    '✧ Solo los *administradores* podrán usarme aquí por ahora ✨'
                ].join('\n')
                : [
                    '˚₊· 🌸 *Yuki • Modo Solo Admins*',
                    '────────────────────',
                    '✦ *Estado:* `DESACTIVADO`',
                    '✧ ¡Listo! Ya todos los miembros pueden hablarme y usarme otra vez 🌷'
                ].join('\n')
        }, { quoted: m });
    }
};
