const M = require('../../utils/marriage');
const { tryRespondToDuel } = require('../../utils/duelReply');

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

module.exports = {
    name: 'rechazar',
    aliases: ['reject'],
    category: 'social',
    description: 'Rechaza una propuesta de matrimonio o un duelo.',

    async execute(sock, m) {
        const jid = m?.key?.remoteJid;
        const me = normalizeJid(M.getSender(m));
        M.proposals = M.proposals || {};
        const p = M.proposals[me];

        if (!p) {
            if (await tryRespondToDuel(sock, m, 'rechazar')) return;
            return await sock.sendMessage(
                jid,
                {
                    text: [
                        '˚₊· 🌸 *Yuki • Rechazar*',
                        '────────────────────',
                        '✦ No tienes ninguna propuesta ni reto pendiente por ahora 🌸',
                        '✧ Si es un duelo, responde al mensaje del reto con `!rechazar` ⚔️'
                    ].join('\n')
                },
                { quoted: m }
            );
        }

        clearTimeout(p.timer);
        delete M.proposals[me];

        const from = normalizeJid(p.from);
        const mentions = Array.from(new Set([me, from].filter(Boolean)));

        await sock.sendMessage(
            jid,
            {
                text: [
                    '˚₊· 🌸 *Yuki • Propuesta Declinada*',
                    '────────────────────',
                    `✦ ${M.tag(me)} decidió rechazar la propuesta de ${M.tag(from)} 🌸`,
                    '✧ Todo tranqui, ¡sigue fluyendo el chat! ✨'
                ].join('\n'),
                mentions
            },
            { quoted: m }
        );
    }
};
