const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');

const MAX_GAME_LENGTH = 100;

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

function saveFavoriteGame(senderJid, game) {
    return new Promise((resolve, reject) => {
        if (typeof db.updateProfileField === 'function') {
            Promise.resolve()
                .then(() => db.updateProfileField(senderJid, 'game_fav', game))
                .then(resolve)
                .catch(() => {
                    if (typeof db.run === 'function') {
                        db.run(
                            `UPDATE users SET game_fav = ? WHERE jid = ?`,
                            [game, senderJid],
                            (err) => (err ? reject(err) : resolve())
                        );
                    } else {
                        resolve();
                    }
                });
            return;
        }

        if (typeof db.run === 'function') {
            db.run(
                `UPDATE users SET game_fav = ? WHERE jid = ?`,
                [game, senderJid],
                (err) => (err ? reject(err) : resolve())
            );
            return;
        }

        reject(new Error('No se encontró un método válido para guardar en db'));
    });
}

module.exports = {
    name: 'setgame',
    aliases: ['setjuego', 'juego', 'game', 'juegofav', 'gamefav'],
    category: 'profile',
    description: 'Establecer tu juego favorito en el perfil.',

    async execute(sock, m, args) {
        const jid = m?.key?.remoteJid;
        const sender = normalizeJid(getMessageSenderJid(m, sock));
        const rawArgs = Array.isArray(args)
            ? args.join(' ')
            : String(args || '');
        const game = rawArgs.trim();

        const sendYuki = async (text) => {
            if (!jid) return;
            return await sock.sendMessage(jid, { text }, { quoted: m });
        };

        if (!game) {
            return await sendYuki(
                '˚₊· 🌸 *Yuki • Juego Favorito*\n────────────────────\n✦ Dime qué juego te gusta para apuntarlo en tu perfil ✨\n✧ *Uso:* `!setgame <nombre del juego>` 🎮'
            );
        }

        if (game.length > MAX_GAME_LENGTH) {
            return await sendYuki(
                `˚₊· 🌸 *Yuki • Juego Favorito*\n────────────────────\n✦ ¡Uf, qué nombre tan largo! Déjalo en máximo *${MAX_GAME_LENGTH}* caracteres para que quepa bien 😅✨`
            );
        }

        try {
            await saveFavoriteGame(sender, game);

            await sendYuki(
                `˚₊· 🌸 *Yuki • Juego Favorito*\n────────────────────\n✦ ¡Listo, ya lo anoté en tu tarjeta! 💫\n✧ *Juego:* _${game}_ 🎮`
            );
        } catch (err) {
            console.error('❌ Error al actualizar juego favorito:', err);
            await sendYuki(
                '˚₊· 🌸 *Yuki • Juego Favorito*\n────────────────────\n✦ Ay, algo falló al guardarlo en la base de datos 😅 ya lo revisamos, ¿sí? 🌷'
            );
        }
    }
};
