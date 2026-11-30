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

function queryGet(sql, params = []) {
    return new Promise((resolve) => {
        try {
            if (!db || typeof db.get !== 'function') return resolve(null);
            db.get(sql, params, (err, row) => {
                if (err) return resolve(null);
                resolve(row || null);
            });
        } catch {
            resolve(null);
        }
    });
}

function queryAll(sql, params = []) {
    return new Promise((resolve) => {
        try {
            if (!db || typeof db.all !== 'function') return resolve([]);
            db.all(sql, params, (err, rows) => {
                if (err || !Array.isArray(rows)) return resolve([]);
                resolve(rows);
            });
        } catch {
            resolve([]);
        }
    });
}

function fetchSafeUser(targetJid) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (val) => {
            if (!settled) {
                settled = true;
                resolve(val || null);
            }
        };

        const timer = setTimeout(() => {
            queryGet(`SELECT * FROM users WHERE LOWER(TRIM(jid)) = ?`, [targetJid]).then(finish);
        }, 5000);

        try {
            if (typeof db.getSafeUser === 'function') {
                db.getSafeUser(targetJid, (err, row) => {
                    clearTimeout(timer);
                    if (err || !row) {
                        queryGet(`SELECT * FROM users WHERE LOWER(TRIM(jid)) = ?`, [targetJid]).then(finish);
                        return;
                    }
                    finish(row);
                });
            } else {
                clearTimeout(timer);
                queryGet(`SELECT * FROM users WHERE LOWER(TRIM(jid)) = ?`, [targetJid]).then(finish);
            }
        } catch {
            clearTimeout(timer);
            finish(null);
        }
    });
}

async function getRankPosition(targetJid, exp) {
    const allUsers = await queryAll(`SELECT jid, exp FROM users`, []);
    if (!allUsers.length) return 1;

    const sorted = [...allUsers].sort((a, b) => Number(b?.exp || 0) - Number(a?.exp || 0));
    const idx = sorted.findIndex((u) => normalizeJid(u?.jid || '') === targetJid);
    if (idx >= 0) return idx + 1;

    const higherCount = sorted.filter((u) => Number(u?.exp || 0) > Number(exp || 0)).length;
    return higherCount + 1;
}

function formatNumber(num) {
    const n = Number(num || 0);
    return Number.isFinite(n) ? n.toLocaleString('es-ES') : '0';
}

module.exports = {
    name: 'profile',
    aliases: ['perfil'],
    category: 'profile',
    description: 'Muestra tu tarjeta de perfil o la de otra persona.',

    async execute(sock, m) {
        const jid = m?.key?.remoteJid;
        if (!jid) return;

        try {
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
            if (!target) {
                return await sock.sendMessage(jid, { text: '「✿」 No pude identificar el usuario 🌸' }, { quoted: m });
            }

            const data = await fetchSafeUser(target);
            if (!data) {
                return await sock.sendMessage(jid, { text: '「✿」 No pude consultar ese perfil 🌸' }, { quoted: m });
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

            const displayName = `@${target.split('@')[0]}`;

            const title = pickField(data, ['title', 'titulo', 'custom_title'], 'Sin título');
            const gameFav = pickField(data, ['game_fav', 'gameFav', 'favorite_game', 'game'], 'Sin asignar');
            const musicFav = pickField(data, ['music_fav', 'musicFav', 'favorite_music', 'music'], 'Sin asignar');
            const hobby = pickField(data, ['hobby', 'pasatiempo'], 'Sin asignar');
            const interests = pickField(data, ['interests', 'intereses', 'interest'], 'Sin asignar');
            const gender = pickField(data, ['gender', 'genero', 'genre'], 'sin asignar');
            const bio = pickField(data, ['bio', 'biografia', 'description'], 'Sin asignar');
            const birthday = pickField(data, ['birthday', 'cumple', 'cumpleanos'], '??');
            const level = pickField(data, ['level', 'lvl'], '0');
            const expNum = Math.max(0, Number(pickField(data, ['exp', 'xp'], '0')) || 0);
            const exp = formatNumber(expNum);

            const expStep = 100;
            const progressCurrent = expNum % expStep;
            const progressPercent = Math.min(100, Math.floor((progressCurrent / expStep) * 100));
            const rankPos = await getRankPosition(target, expNum);

            const haremCount = Math.max(
                0,
                Number(
                    data?.harem_count ??
                    data?.harem ??
                    data?.total_harem ??
                    0
                )
            );
            const haremValue = Math.max(
                0,
                Number(
                    data?.harem_value ??
                    data?.valor_total ??
                    data?.total_value ??
                    0
                )
            );

            const wallet = Math.max(0, Number(data?.wallet || 0));
            const bank = Math.max(0, Number(data?.bank || 0));
            const coins = Math.max(0, Number(data?.coins || 0));
            const balance = Math.max(0, Number(data?.balance || 0));
            const totalBolivares = wallet + bank + coins + balance;

            const totalCommands = Math.max(
                0,
                Number(
                    data?.total_commands ??
                    data?.commands_used ??
                    data?.commands ??
                    0
                )
            );

            const text = [
                '⋆ . . ︵ ⌢',
                '',
                '「✿」 Perfil de:',
                '',
                `∘ 𓆩 💎 ${displayName} ¿`,
                '',
                '˚ ⋆*',
                '',
                `⭐ Nivel: *${level}* · ✨ EXP: *${exp}*`,
                '',
                `Progreso: *${progressCurrent} / ${expStep}* (*${progressPercent}%*) · Puesto: *#${formatNumber(rankPos)}*`,
                '',
                `❀ Título: *${title}*`,
                '',
                `casado💍 ︶: *${spouse}*`,
                '',
                `🎂 Birthday : *${birthday}*`,
                '',
                `︶⏝ Game fav.🎮 ︶: *${gameFav}*`,
                '',
                `🎵 Músic🤘: *${musicFav}*`,
                '',
                `🎨 Pasatiempo: *${hobby}*`,
                '',
                `✨ Intereses: *${interests}*`,
                '',
                `⏝ ⚥ género ⚥ : *${gender}*`,
                '',
                `Harem: *${formatNumber(haremCount)}* · Valor total: *${formatNumber(haremValue)}*`,
                '',
                `Bolívares totales: *${formatNumber(totalBolivares)}* · Comandos totales: *${formatNumber(totalCommands)}*`,
                '',
                `♡ Biografía「✿: _${bio}_`
            ].join('\n');

            try {
                const photoUrl = await sock.profilePictureUrl(target, 'image');
                await sock.sendMessage(jid, { image: { url: photoUrl }, caption: text, mentions }, { quoted: m });
            } catch {
                if (data.profile_image) {
                    try {
                        const image = await fs.promises.readFile(data.profile_image);
                        return await sock.sendMessage(jid, { image, caption: text, mentions }, { quoted: m });
                    } catch {
                        // Continuar a texto plano
                    }
                }
                await sock.sendMessage(jid, {
                    text: `「✿」 No pude obtener la foto de perfil de WhatsApp; te muestro los datos en texto 🌸\n\n${text}`,
                    mentions
                }, { quoted: m });
            }
        } catch (err) {
            console.error('❌ Error en comando profile:', err?.message || err);
            await sock.sendMessage(jid, { text: '「✿」 Ocurrió un error al mostrar el perfil 🌸' }, { quoted: m });
        }
    }
};
