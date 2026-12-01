module.exports = {
    name: 'yukisecciones',
    aliases: ['seccionesyuki', 'menusecciones'],
    category: 'general',
    description: 'Muestra todas las secciones disponibles de yukimenu y sus variantes.',

    async execute(sock, m, _args, ctx = {}) {
        if (m.isProcessed) return;
        m.isProcessed = true;

        const jid = m.key.remoteJid;
        const p = ctx.usedPrefix || '!';

        const text = [
            '🌸 *Secciones disponibles en mi cuadernito:*',
            '',
            '• *perfil* → _variantes:_ perfil, conocerme, cuenta, matrimonio, boda',
            '• *random* → _variantes:_ random, reirnos, bromas, chistes, suerte',
            '• *dinamicas* → _variantes:_ dinamicas, dinamica, retos, reto, chat, ambiente, mood',
            '• *juegos rapidos* → _variantes:_ juegos rapidos, juegos, rapidos, voto, adivina, pista',
            '• *grupo* → _variantes:_ grupo, grupito, admin, moderacion, bienvenida, despedida',
            '• *economia* → _variantes:_ economia, moneditas, monedas, banco, trabajos, tienda, negocios',
            '• *gacha* → _variantes:_ gacha, coleccion, tesoro, waifus, harem, pokemon, brawlstars, dragon',
            '• *descargas* → _variantes:_ descargas, descargar, bajar, dl, youtube, tiktok, instagram',
            '• *stickers* → _variantes:_ stickers, sticker, s, brat, emojimix, qc',
            '• *utilidades* → _variantes:_ utilidades, ayuditas, util, ia, chatgpt, clima, traducir, calc',
            '• *subbot* → _variantes:_ subbot, sub-bot, sub bot, jadibot, serbot, propio yuki',
            '• *general* → _variantes:_ general, info, ping, estado',
            '• *secretitos* → _variantes:_ secretitos, secretos, secreto, otros secretitos, otros, otro, minar, minerales',
            '• *reacciones* → _variantes:_ reacciones, reaccion, abrazarnos, abrazo, beso',
            '',
            `💡 Ejemplo: *${p}yukimenu secretitos*`
        ].join('\n');

        await sock.sendMessage(jid, { text }, { quoted: m });
    }
};
