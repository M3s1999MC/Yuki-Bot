const M = require('../../utils/marriage');

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

module.exports = {
    name: 'divorciar',
    aliases: ['divorcio', 'divorce'],
    category: 'social',
    description: 'Termina tu matrimonio.',

    async execute(sock, m) {
        const jid = m?.key?.remoteJid;
        const me = normalizeJid(M.getSender(m));
        const send = (text, mentions = []) =>
            sock.sendMessage(jid, { text, mentions }, { quoted: m });

        try {
            const partner = normalizeJid(M.partnerOf(await M.getUser(me)));
            if (!partner) {
                return await send(
                    [
                        '˚₊· 🌸 *Yuki • Divorcio*',
                        '────────────────────',
                        '✦ No tienes ninguna unión registrada en este momento 🌸'
                    ].join('\n')
                );
            }

            await M.setMarried(me, M.SINGLE);
            await M.setMarried(partner, M.SINGLE);

            const mentions = Array.from(new Set([me, partner].filter(Boolean)));
            await send(
                [
                    '˚₊· 🌸 *Yuki • Unión Cerrada*',
                    '────────────────────',
                    `✦ ${M.tag(me)} y ${M.tag(partner)} ya quedaron libres en el sistema 🌸`,
                    '✧ Todo bien por aquí, ¡sigue fluyendo el chat! ✨'
                ].join('\n'),
                mentions
            );
        } catch (e) {
            console.error('❌ Error en divorciar:', e?.message || e);
            await send(
                [
                    '˚₊· 🌸 *Yuki • Divorcio*',
                    '────────────────────',
                    '✦ Ay, algo falló al actualizar el registro 😅 ya lo revisamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
