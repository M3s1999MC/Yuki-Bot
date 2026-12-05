const db = require('../../database/db');
const activeSpawns = require('../../utils/gachaSpawns');
const { getMessageSenderJid } = require('../../utils/messageSender');

module.exports = {
    name: 'claim',
    aliases: ['c', 'reclamar'],
    category: 'gacha',
    description: 'Reclama el personaje activo en el chat.',

    async execute(sock, m, args) {
        const jid = m.key.remoteJid;
        const sender = getMessageSenderJid(m, sock);
        const context = m.message?.extendedTextMessage?.contextInfo;
        const spawned = activeSpawns.get(jid);

        if (!context?.quotedMessage) {
            const text = [
                '🌸 *¡Ay, casi lo atrapas!* 💦',
                '🍡 _Responde directamente a la tarjeta del personaje con *!claim* para que sepa a quién quieres~_',
                '',
                '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                '_Con amor, Orihime 🌸_'
            ].join('\n');

            return sock.sendMessage(jid, { text }, { quoted: m });
        }

        if (!spawned) {
            const text = [
                '🌸 *¡Se escapó por poquito!* 🍃',
                '🍡 _Este personaje ya expiró o no hay ninguno activo ahora mismo. ¡Intenta con *!roll*! ♡_',
                '',
                '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                '_Con amor, Orihime 🌸_'
            ].join('\n');

            return sock.sendMessage(jid, { text }, { quoted: m });
        }

        activeSpawns.delete(jid);

        db.getSafeUser(sender, (userErr, user) => {
            if (userErr) {
                activeSpawns.set(jid, spawned);
                console.error('Error al registrar usuario para reclamar personaje:', userErr.message);

                const text = [
                    '🌸 *¡Ups! Algo salió mal en mi libretita~* 💦',
                    '✦ _No pude revisar tu cuenta en la base de datos. Inténtalo de nuevo en un ratito ♡_',
                    '',
                    '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                    '_Con amor, Orihime 🌸_'
                ].join('\n');

                return sock.sendMessage(jid, { text }, { quoted: m });
            }

            db.run(
                `INSERT INTO harem (owner_jid, character_name, series, image_url, value)
                 VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT (owner_jid, character_name, series) DO NOTHING`,
                [sender, spawned.name, spawned.serie, spawned.image_url, Number(spawned.price) || 0],
                async function (err) {
                    if (err) {
                        if (!activeSpawns.has(jid)) activeSpawns.set(jid, spawned);
                        console.error('Error al guardar personaje reclamado:', err.message);

                        const text = [
                            '🌸 *¡Ay, se me resbaló el lápiz!* 💦',
                            '✦ _Hubo un errorcito guardando al personaje. ¡Volvamos a intentarlo! ♡_',
                            '',
                            '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                            '_Con amor, Orihime 🌸_'
                        ].join('\n');

                        return sock.sendMessage(jid, { text }, { quoted: m });
                    }

                    if (!this.changes) {
                        if (!activeSpawns.has(jid)) activeSpawns.set(jid, spawned);

                        const text = [
                            '🌸 ˚୨୧⋆｡˚ ⋆ *¡YA ESTÁ CONTIGO!* ⋆ ˚｡⋆୨୧˚ 🌸',
                            `🍡 _¡Ya tienes a *${spawned.name}* en tu colección personal! ♡_`,
                            '',
                            '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                            '_Con amor, Orihime 🌸_'
                        ].join('\n');

                        return sock.sendMessage(jid, { text }, { quoted: m });
                    }

                    await sock.sendMessage(jid, {
                        react: {
                            text: '🍡',
                            key: m.key
                        }
                    });

                    const defaultMsg = [
                        '🌸 ˚୨୧⋆｡˚ ⋆ *¡NUEVO VINCULADO!* ⋆ ˚｡⋆୨୧˚ 🌸',
                        `🍡 _¡@user ha vinculado a *{character}* [_{series}_] a su red!_`,
                        '',
                        `✦ *Personaje:* {character}`,
                        `✦ *Serie:* {series}`,
                        '',
                        '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                        '_Con amor, Orihime 🌸_'
                    ].join('\n');

                    const template = user.claim_message || defaultMsg;
                    const text = template
                        .replace(/@user/g, `@${sender.split('@')[0]}`)
                        .replace(/\{character\}/g, spawned.name)
                        .replace(/\{series\}/g, spawned.serie) +
                        (spawned.role ? `\n✦ *Rol:* ${spawned.role}` : '');

                    sock.sendMessage(
                        jid,
                        { text, mentions: [sender] },
                        { quoted: m }
                    );
                }
            );
        });
    }
};
