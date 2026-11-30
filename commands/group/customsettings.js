const db = require('../../database/db');

// Solo imagen/GIF de bienvenida. Los textos viven en setwelcome.js y setbye.js, y las pruebas en
// testwelcome.js y testbye.js (antes este archivo compartía nombre con setwelcome.js y los alias
// !setgoodbye y !setwelcomeimg terminaban ejecutando el guardado del texto de bienvenida).
module.exports = {
    name: 'setwelcomeimg',
    aliases: ['setbienvenidaimg', 'welcomeimg', 'setwelcomegif'],
    adminOnly: true,
    category: 'grupo',
    description: 'Establece la imagen o GIF que acompaña la bienvenida del grupo.',

    async execute(sock, m, args) {
        const jid = m.key.remoteJid;
        if (!jid.endsWith('@g.us')) {
            return sock.sendMessage(jid, { text: '「✿」 Este comando solo funciona en grupos.' }, { quoted: m });
        }

        const value = args.join(' ').trim();
        if (!/^https?:\/\/\S+$/i.test(value)) {
            return sock.sendMessage(jid, { text: '「✿」 Envía una URL directa de imagen/GIF para establecer el banner de bienvenida.' }, { quoted: m });
        }

        db.getSafeGroup(jid, (ensureErr) => {
            if (ensureErr) {
                console.error('Error al registrar configuración del grupo:', ensureErr.message);
                return sock.sendMessage(jid, { text: '「✿」 No pude cargar la configuración del grupo.' }, { quoted: m });
            }
            db.run(`UPDATE group_settings SET welcome_image = ? WHERE group_jid = ?`, [value, jid], (err) => {
                if (err) {
                    console.error('Error al guardar welcome_image:', err.message);
                    return sock.sendMessage(jid, { text: '「✿」 No se pudo guardar la imagen de bienvenida.' }, { quoted: m });
                }
                sock.sendMessage(jid, { text: '「✿」 Imagen de bienvenida guardada. 🌸' }, { quoted: m });
            });
        });
    }
};
