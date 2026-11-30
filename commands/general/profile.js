const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');
const fs = require('fs');

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

function pickField(data = {}, keys = [], fallback = '') {
    for (const key of keys) {
        const val = data[key];
        if (typeof val === 'string' && val.trim() !== '') {
            return val.trim();
        }
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return fallback;
}

module.exports = {
    name: 'profile',
    aliases: ['perfil'],
    category: 'profile',
    description: 'Muestra tu tarjeta de perfil o la de otra persona.',

    async execute(sock, m) {
        const jid = m.key.remoteJid;
        const sender = normalizeJid(getMessageSenderJid(m, sock));

        const msg = m.message || {};
        const ext = msg.extendedTextMessage || msg.imageMessage || msg.videoMessage || {};
        const ctx = ext.contextInfo || msg.contextInfo || {};

        let target =
            ctx.mentionedJid?.[0] ||
            ctx.participant ||
            m.quoted?.sender ||
            m.quoted?.participant ||
            sender;

        target = normalizeJid(target);

        db.getSafeUser(target, async (err, data) => {
            if (err || !data) {
                console.error('Error al consultar perfil:', err?.message || 'Usuario no encontrado');
                return sock.sendMessage(jid, { text: '「✿」 No pude consultar ese perfil 🌸' }, { quoted: m });
            }

            const rawSpouse = pickField(data, ['married', 'partner', 'spouse'], '');
            const normalizedSpouse = normalizeJid(rawSpouse);
            const spouseIsJid = /^.+@(?:s\.whatsapp\.net|lid)$/.test(normalizedSpouse);
            const spouse = spouseIsJid
                ? `@${normalizedSpouse.split('@')[0]}`
                : (rawSpouse || 'Nadie 💔');

            const mentions = Array.from(
                new Set([target, ...(spouseIsJid ? [normalizedSpouse] : [])].filter(Boolean))
            );

            const customName = pickField(data, ['custom_name', 'customName', 'name'], '');
            const targetTag = `@${target.split('@')[0]}`;
            const displayName = customName ? `${customName} (${targetTag})` : targetTag;

            const title = pickField(data, ['title', 'titulo', 'custom_title'], 'Sin título');
            const gameFav = pickField(data, ['game_fav', 'gameFav', 'favorite_game', 'game'], 'Sin asignar');
            const musicFav = pickField(data, ['music_fav', 'musicFav', 'favorite_music', 'music'], 'Sin asignar');
            const hobby = pickField(data, ['hobby', 'pasatiempo'], 'Sin asignar');
            const gender = pickField(data, ['gender', 'genero', 'genre'], 'sin asignar');
            const bio = pickField(data, ['bio', 'biografia', 'description'], 'Sin asignar');
            const birthday = pickField(data, ['birthday', 'cumple', 'cumpleanos'], '??');
            const level = pickField(data, ['level', 'lvl'], '?');
            const exp = pickField(data, ['exp', 'xp'], '0');

            const text = `⋆ . . ︵ ⌢ 
            「✿」 Perfil de:
            ∘ 𓆩 💎 ${displayName} ¿
            ˚ ⋆*
            
            ⭐ Nivel: *${level}* · ✨ EXP: *${exp}*

            ❀ Título: *${title}*
            
            casado💍 ︶: *${spouse}*
            
            🎂 Birthday : *${birthday}*
            
            ︶⏝ Game fav.🎮 ︶: *${gameFav}*
            
            🎵 Músic🤘: *${musicFav}*
            
            🎨 Pasatiempo: *${hobby}*
            
            ⏝ ⚥ género ⚥ : *${gender}*
            
            ♡ Biografía「✿: _${bio}_`;

            try {
                const photoUrl = await sock.profilePictureUrl(target, 'image');
                await sock.sendMessage(jid, { image: { url: photoUrl }, caption: text, mentions }, { quoted: m });
            } catch (photoErr) {
                if (data.profile_image) {
                    try {
                        const image = await fs.promises.readFile(data.profile_image);
                        return await sock.sendMessage(jid, { image, caption: text, mentions }, { quoted: m });
                    } catch (fileErr) {
                        console.error('No se pudo cargar foto de perfil:', fileErr.message);
                    }
                }
                await sock.sendMessage(jid, {
                    text: `「✿」 No pude obtener la foto de perfil de WhatsApp; te muestro los datos en texto 🌸\n\n${text}`,
                    mentions
                }, { quoted: m });
            }
        });
    }
};
