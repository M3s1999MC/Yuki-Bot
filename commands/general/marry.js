const M = require('../../utils/marriage');

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

module.exports = {
    name: 'marry',
    aliases: ['casar'],
    category: 'social',
    description: 'Propón matrimonio a alguien.',

    async execute(sock, m) {
        const jid = m?.key?.remoteJid;
        const me = normalizeJid(M.getSender(m));
        const target = normalizeJid(M.getMentioned(m));
        const send = (text, mentions = []) =>
            sock.sendMessage(jid, { text, mentions }, { quoted: m });

        if (!target) {
            return await send(
                [
                    '˚₊· 🌸 *Yuki • Propuesta*',
                    '────────────────────',
                    '✦ Menciona a la persona a la que quieres invitar ✨',
                    '✧ *Uso:* `!marry @usuario` 💍'
                ].join('\n')
            );
        }

        if (target === me) {
            return await send(
                [
                    '˚₊· 🌸 *Yuki • Propuesta*',
                    '────────────────────',
                    '✦ ¡Oye, no puedes proponerte a ti mism@! Mejor busca a alguien más del grupo 😅🌸'
                ].join('\n')
            );
        }

        try {
            const [u1, u2] = await Promise.all([M.getUser(me), M.getUser(target)]);
            const p1 = normalizeJid(M.partnerOf(u1));
            const p2 = normalizeJid(M.partnerOf(u2));

            if (p1) {
                const mentions = Array.from(new Set([me, p1].filter(Boolean)));
                return await send(
                    [
                        '˚₊· 🌸 *Yuki • Propuesta*',
                        '────────────────────',
                        `✦ Ya tienes pareja registrada con ${M.tag(p1)} 💍✨`
                    ].join('\n'),
                    mentions
                );
            }

            if (p2) {
                const mentions = Array.from(new Set([me, target, p2].filter(Boolean)));
                return await send(
                    [
                        '˚₊· 🌸 *Yuki • Propuesta*',
                        '────────────────────',
                        `✦ Uy, ${M.tag(target)} ya está en una unión con ${M.tag(p2)} 💔`
                    ].join('\n'),
                    mentions
                );
            }

            M.proposals = M.proposals || {};
            if (M.proposals[target]?.timer) {
                clearTimeout(M.proposals[target].timer);
            }

            M.proposals[target] = {
                from: me,
                timer: setTimeout(() => {
                    delete M.proposals[target];
                }, 2 * 60 * 1000)
            };

            const mentions = Array.from(new Set([me, target].filter(Boolean)));
            await send(
                [
                    '˚₊· 🌸 *Yuki • Propuesta de Unión*',
                    '────────────────────',
                    `✦ ${M.tag(me)} le ha hecho una propuesta a ${M.tag(target)} 💍✨`,
                    '✧ Responde con `!aceptar` o `!rechazar` (tienes *2 minutos*) 🌸'
                ].join('\n'),
                mentions
            );
        } catch (e) {
            console.error('❌ Error en marry:', e?.message || e);
            await send(
                [
                    '˚₊· 🌸 *Yuki • Propuesta*',
                    '────────────────────',
                    '✦ Ay, algo falló al procesar la propuesta 😅 lo revisamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
