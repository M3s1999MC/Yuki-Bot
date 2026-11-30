const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');
const { buildPreview } = require('../../utils/groupGreetings');

module.exports = {
    name: 'testwelcome',
    aliases: ['probarbienvenida', 'previewwelcome'],
    adminOnly: true,
    category: 'groups',
    description: 'Prueba la bienvenida del grupo (usa tu usuario como si fueras el nuevo miembro).',

    async execute(sock, m) {
        const jid = m.key.remoteJid;
        if (!jid.endsWith('@g.us')) {
            return await sock.sendMessage(jid, { text: '⚠️ Este comando solo se puede usar en grupos.' }, { quoted: m });
        }

        try {
            const content = await buildPreview({
                kind: 'welcome',
                sock,
                db,
                groupJid: jid,
                senderJid: getMessageSenderJid(m, sock)
            });
            await sock.sendMessage(jid, content, { quoted: m });
        } catch (error) {
            console.error('❌ Error en !testwelcome:', error?.message || error);
            await sock.sendMessage(jid, { text: '⚠️ No pude generar la vista previa de la bienvenida.' }, { quoted: m });
        }
    }
};
