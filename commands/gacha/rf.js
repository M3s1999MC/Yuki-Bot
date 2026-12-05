const fs = require('fs');
const path = require('path');

const fandomsPath = path.join(__dirname, '../../utils/fandoms.json');
const fandomsData = JSON.parse(fs.readFileSync(fandomsPath, 'utf-8'));

// Guarda los personajes disponibles para atrapar (45 segundos)
const activeRolls = new Map();

function pickCharacter(tagFilter = null) {
    let pool = fandomsData;

    if (tagFilter) {
        const cleanTag = tagFilter.trim().toLowerCase();
        pool = fandomsData.filter(item => item.fandom_tag.toLowerCase() === cleanTag);
        if (pool.length === 0) return null;
    }

    const weights = {
        'Común': 50,
        'Raro': 30,
        'Épico': 15,
        'Mítico': 5
    };

    const weightedList = [];
    for (const char of pool) {
        const weight = weights[char.rarity] || 10;
        for (let i = 0; i < weight; i++) {
            weightedList.push(char);
        }
    }

    return weightedList[Math.floor(Math.random() * weightedList.length)];
}

module.exports = {
    name: 'rf',
    aliases: ['rollfandom', 'rg'],
    category: 'gacha',
    description: 'Saca un personaje aleatorio de los fandoms de Orihime.',
    activeRolls,

    async execute(sock, m, args) {
        const jid = m.key.remoteJid;
        const tagArg = args[0] || null;
        const char = pickCharacter(tagArg);

        await sock.sendMessage(jid, {
            react: {
                text: '🍡',
                key: m.key
            }
        });

        if (!char) {
            const availableTags = [...new Set(fandomsData.map(item => item.fandom_tag))].join(', ');
            const errorText = [
                '🌸 *¡Ups! No encontré ese fandom en mi libreta~* 💦',
                '',
                `✦ *Buscaste:* ${tagArg}`,
                `✦ *Disponibles:* ${availableTags}`,
                '',
                '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                '_Con amor, Orihime 🌸_'
            ].join('\n');

            return await sock.sendMessage(jid, { text: errorText }, { quoted: m });
        }

        const caption = [
            '🌸 ˚୨୧⋆｡˚ ⋆ *¡UN PERSONAJE APARECIÓ!* ⋆ ˚｡⋆୨୧˚ 🌸',
            '🍡 _¡Mira quién vino a visitar el diario!_',
            '',
            `✦ *Nombre:* ${char.name}`,
            `✦ *Fandom:* ${char.fandom}`,
            `✦ *Rareza:* ${char.rarity}`,
            `✦ *Valor:* ${char.value}`,
            '',
            '_Responde con *!cf* para atraparlo (tienes 45s) ♡_',
            '',
            '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
            '_Con amor, Orihime 🌸_'
        ].join('\n');

        const hasValidImage =
            char.image &&
            char.image.trim() !== '' &&
            char.image !== 'URL_DE_LA_IMAGEN';

        let sentMsg;
        if (hasValidImage) {
            sentMsg = await sock.sendMessage(
                jid,
                { image: { url: char.image }, caption },
                { quoted: m }
            );
        } else {
            sentMsg = await sock.sendMessage(
                jid,
                { text: caption },
                { quoted: m }
            );
        }

        if (sentMsg?.key?.id) {
            activeRolls.set(sentMsg.key.id, {
                char,
                expiresAt: Date.now() + 45000,
                claimed: false
            });

            setTimeout(() => {
                activeRolls.delete(sentMsg.key.id);
            }, 46000);
        }
    }
};
