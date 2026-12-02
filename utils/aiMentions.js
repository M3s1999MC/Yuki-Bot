/**
 * Menciones reales para las respuestas de la IA.
 *
 * La IA NO escribe @nombres. Escribe el marcador {{user}} y este helper lo convierte
 * en "@<número del JID>" + el arreglo `mentions`, que es lo que WhatsApp necesita
 * para dibujar una mención de verdad (azul y clicable).
 *
 * Uso:
 *   const { buildMentionReply } = require('../utils/aiMentions');
 *   const { text, mentions } = buildMentionReply(aiText, m.key.participant || m.key.remoteJid);
 *   await safeReply(sock, m.key.remoteJid, { text, mentions }, { quoted: m });
 */
function buildMentionReply(aiText, mentionJid) {
    let text = String(aiText || '');

    // 1. Quitar cualquier "@algo" inventado por la IA (nombres, símbolos raros).
    //    Los "@números" reales no se tocan.
    text = text.replace(/@(?!\d+\b)\S+/g, '');

    // 2. Convertir el marcador {{user}} en una mención real.
    const mentions = [];
    if (mentionJid) {
        const tag = '@' + String(mentionJid).split('@')[0];
        text = text.replace(/\{\{\s*user\s*\}\}/gi, () => {
            if (!mentions.includes(mentionJid)) mentions.push(mentionJid);
            return tag;
        });
    }

    // 3. Si quedó algún marcador sin resolver, quitarlo.
    text = text.replace(/\{\{[^}]*\}\}/g, '');

    return { text: text.replace(/[ \t]{2,}/g, ' ').trim(), mentions };
}

module.exports = { buildMentionReply };
