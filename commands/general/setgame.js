const { updateProfileField } = require('../../database/db');

const MAX_GAME_LENGTH = 100;

module.exports = {
    name: 'setgame',
    aliases: ['setjuego', 'juego', 'game', 'juegofav', 'gamefav'],
    category: 'profile',
    description: 'Establecer tu juego favorito en el perfil.',

    async execute(message, args) {
        const rawArgs = Array.isArray(args)
            ? args.join(' ')
            : String(args || '');
        const game = rawArgs.trim();

        if (!game) {
            return await message.reply(
                '˚₊· 🌸 *Yuki • Juego Favorito*\n────────────────────\n✦ Dime qué juego te gusta para apuntarlo en tu perfil ✨\n✧ *Uso:* `!setgame <nombre del juego>` 🎮'
            );
        }

        if (game.length > MAX_GAME_LENGTH) {
            return await message.reply(
                `˚₊· 🌸 *Yuki • Juego Favorito*\n────────────────────\n✦ ¡Uf, qué nombre tan largo! Déjalo en máximo *${MAX_GAME_LENGTH}* caracteres para que quepa bien 😅✨`
            );
        }

        try {
            await updateProfileField(message.author.id, 'favorite_game', game);

            await message.reply(
                `˚₊· 🌸 *Yuki • Juego Favorito*\n────────────────────\n✦ ¡Listo, ya lo anoté en tu tarjeta! 💫\n✧ *Juego:* _${game}_ 🎮`
            );
        } catch (err) {
            console.error('❌ Error al actualizar juego favorito:', err);
            await message.reply(
                '˚₊· 🌸 *Yuki • Juego Favorito*\n────────────────────\n✦ Ay, algo falló al guardarlo en la base de datos 😅 ya lo revisamos, ¿sí? 🌷'
            );
        }
    }
};
