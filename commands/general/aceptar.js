const M = require('../../utils/marriage');
const { tryRespondToDuel } = require('../../utils/duelReply');

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

module.exports = {
    name: 'aceptar',
    aliases: ['accept'],
    category: 'social',
    description: 'Acepta una propuesta de matrimonio o un duelo.',

    async execute(sock, m) {
        const jid = m?.key?.remoteJid;
        const me = normalizeJid(M.getSender(m));
        M.proposals = M.proposals || {};
        const p = M.proposals[me];
        const send = (text, mentions = []) =>
            sock.sendMessage(jid, { text, mentions }, { quoted: m });

        if (!p) {
            if (await tryRespondToDuel(sock, m, 'aceptar')) return;
            return await send(
                [
                    '˚₊· 🌸 *Yuki • Aceptar*',
                    '────────────────────',
                    '✦ No tienes ninguna propuesta pendiente por ahora 🌸',
                    '✧ Si es un duelo, responde directamente al mensaje del reto con `!aceptar` ⚔️'
                ].join('\n')
            );
        }

        clearTimeout(p.timer);
        delete M.proposals[me];

        const from = normalizeJid(p.from);

        try {
            const [u1, u2] = await Promise.all([M.getUser(me), M.getUser(from)]);
            if (M.partnerOf(u1) || M.partnerOf(u2)) {
                return await send(
                    [
                        '˚₊· 🌸 *Yuki • Unión*',
                        '────────────────────',
                        '✦ Uy, no se pudo completar: uno de los dos ya tiene pareja registrada 😅🌸'
                    ].join('\n')
                );
            }

            await M.setMarried(me, from);
            await M.setMarried(from, me);

            const mentions = Array.from(new Set([from, me].filter(Boolean)));
            await send(
                [
                    '˚₊· 🌸 *Yuki • Unión Confirmada*',
                    '────────────────────',
                    `✦ ¡Qué bonito! ${M.tag(from)} y ${M.tag(me)} ya quedaron unidos en el sistema 💍✨`,
                    '✧ ¡Que se lleven súper bien en el grupo! 🌸'
                ].join('\n'),
                mentions
            );
        } catch (e) {
            console.error('❌ Error en aceptar:', e?.message || e);
            await send(
                [
                    '˚₊· 🌸 *Yuki • Unión*',
                    '────────────────────',
                    '✦ Ay, algo falló al registrar el enlace 😅 ya lo revisamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
