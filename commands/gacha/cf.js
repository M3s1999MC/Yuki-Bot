const db = require('../../database/db');
const rfCommand = require('./rf');
const { getMessageSenderJid } = require('../../utils/messageSender');

module.exports = {
    name: 'cf',
    aliases: ['claimfandom', 'atrapar', 'mio'],
    category: 'gacha',
    description: 'Reclama el personaje de fandom activo en el chat.',

    async execute(sock, m, args) {
        const jid = m.key.remoteJid;
        const sender = getMessageSenderJid(m, sock);
        const context = m.message?.extendedTextMessage?.contextInfo;
        const spawned = rfCommand.activeSpawns.get(jid);

        if (!context?.quotedMessage) {
            const text = [
                '🌸 *¡Ay, casi lo atrapas!* 💦',
                '🍡 _Responde directamente al mensaje del personaje con *!cf* para que sepa a quién quieres~_',
                '',
                '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                '_Con amor, Orihime 🌸_'
            ].join('\n');

            return sock.sendMessage(jid, { text }, { quoted: m });
        }

        if (!spawned || Date.now() > spawned.expiresAt) {
            if (spawned) rfCommand.activeSpawns.delete(jid);

            const text = [
                '🌸 *¡Se escapó por poquito!* 🍃',
                '🍡 _Ese personaje ya expiró o no hay ninguno activo ahora mismo. ¡Intenta con *!rf*! ♡_',
                '',
                '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                '_Con amor, Orihime 🌸_'
            ].join('\n');

            return sock.sendMessage(jid, { text }, { quoted: m });
        }

        if (spawned.messageId && context.stanzaId && context.stanzaId !== spawned.messageId) {
            const text = [
                '🌸 *¡Casi, pero no era ese!* 💦',
                '🍡 _Responde exactamente a la tarjeta del personaje activo con *!cf*~_',
                '',
                '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                '_Con amor, Orihime 🌸_'
            ].join('\n');

            return sock.sendMessage(jid, { text }, { quoted: m });
        }

        rfCommand.activeSpawns.delete(jid);

        db.getSafeUser(sender, (userErr, user) => {
            if (userErr) {
                rfCommand.activeSpawns.set(jid, spawned);
                console.error('Error al registrar usuario para reclamar personaje de fandom:', userErr.message);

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
                        if (!rfCommand.activeSpawns.has(jid)) rfCommand.activeSpawns.set(jid, spawned);
                        console.error('Error al guardar personaje de fandom reclamado:', err.message);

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
                        if (!rfCommand.activeSpawns.has(jid)) rfCommand.activeSpawns.set(jid, spawned);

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
                        '🌸 ˚୨୧⋆｡˚ ⋆ *¡NUEVO AMIGUITO!* ⋆ ˚｡⋆୨୧˚ 🌸',
                        `🍡 _¡@user atrapó a *{character}* [_{series}_] y ahora está en su colección!_`,
                        '',
                        `✦ *Personaje:* {character}`,
                        `✦ *Fandom:* {series}`,
                        spawned.rarity ? `✦ *Rareza:* ${spawned.rarity}` : null,
                        '',
                        '━━━━━━━━━━ 🌸 ━━━━━━━━━━',
                        '_Con amor, Orihime 🌸_'
                    ].filter(Boolean).join('\n');

                    const template = user?.claim_message || defaultMsg;
                    const text = template
                        .replace(/@user/g, `@${sender.split('@')[0]}`)
                        .replace(/\{character\}/g, spawned.name)
                        .replace(/\{series\}/g, spawned.serie);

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
