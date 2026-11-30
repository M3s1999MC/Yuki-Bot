const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');
const { buildPreview } = require('../../utils/groupGreetings');

module.exports = {
    name: 'testbye',
    adminOnly: true,
    category: 'groups',
    description: 'Prueba la despedida del grupo (usa tu usuario como si fueras quien se va).',

    async execute(sock, m) {
        const jid = m.key.remoteJid;
        if (!jid.endsWith('@g.us')) {
            return await sock.sendMessage(jid, { text: '⚠️ Este comando solo se puede usar en grupos.' }, { quoted: m });
        }

        try {
            const content = await buildPreview({
                kind: 'goodbye',
                sock,
                db,
                groupJid: jid,
                senderJid: getMessageSenderJid(m, sock)
            });
            await sock.sendMessage(jid, content, { quoted: m });
        } catch (error) {
            console.error('❌ Error en !testbye:', error?.message || error);
            await sock.sendMessage(jid, { text: '⚠️ No pude generar la vista previa de la despedida.' }, { quoted: m });
        }
    }
};
