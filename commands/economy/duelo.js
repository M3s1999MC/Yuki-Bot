const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');

module.exports = {
    name: 'duelo',
    aliases: ['fight', 'desafio'],
    category: 'economy',
    description: 'Desafía a un usuario apostando Bolívares en un duelo a muerte.',

    async execute(sock, m, args) {
        const jid = m.key.remoteJid;
        const sender = getMessageSenderJid(m, sock);

        // Obtener al usuario mencionado
        const targetUser = m.message.extendedTextMessage?.contextInfo?.mentionedJid?.[0] ||
                           (m.message.imageMessage?.contextInfo?.mentionedJid?.[0]);

        // Extraer el monto (último argumento o el que sea número válido)
        const argMonto = args.find(arg => /^\d+$/.test(arg));
        const monto = parseInt(argMonto);

        if (!targetUser || isNaN(monto) || monto <= 0) {
            return await sock.sendMessage(jid, {
                text: `🌸 °٩e★｡° * ¡DUELO DE APUESTAS! * °｡*٩e° 🌸\n` +
                      `🍡 *¡Menciona a tu rival y define el monto!* ✨\n\n` +
                      `✦ *Uso:* \`!duelo @usuario <cantidad>\`\n` +
                      `✦ *Ejemplo:* \`!duelo @usuario 1000\`\n` +
                      `──────────────── 🌸 ────────────────\n` +
                      `_Con cariño, Yuki_ 🌸`
            }, { quoted: m });
        }

        if (targetUser === sender) {
            return await sock.sendMessage(jid, {
                text: `🌸 °٩e★｡° * ¡DUELO INVÁLIDO! * °｡*٩e° 🌸\n` +
                      `🍡 *¿Pelear contra ti mismo? Qué raro...* ✨\n\n` +
                      `✦ *Motivo:* No puedes retarte a tu propia cuenta\n` +
                      `──────────────── 🌸 ────────────────\n` +
                      `_Con cariño, Yuki_ 🌸`
            }, { quoted: m });
        }

        // FIX: este callback ahora es async (antes tenía "await" sin async -> SyntaxError)
        db.getSafeUser(sender, async (err, userSender) => {
            if (err || !userSender) {
                return sock.sendMessage(jid, {
                    text: `🌸 °٩e★｡° * ¡UPS, FALLÓ! * °｡*٩e° 🌸\n` +
                          `🍡 *No pude revisar tu cuenta ahorita...* ✨\n\n` +
                          `✦ *Estado:* Error de conexión\n` +
                          `──────────────── 🌸 ────────────────\n` +
                          `_Con cariño, Yuki_ 🌸`
                }, { quoted: m });
            }

            const walletSender = Number(userSender.wallet) || 0;

            if (monto > walletSender) {
                return await sock.sendMessage(jid, {
                    text: `🌸 °٩e★｡° * ¡SIN FONDOS! * °｡*٩e° 🌸\n` +
                          `🍡 *Te faltan Bolívares para entrarle a este duelo~* ✨\n\n` +
                          `✦ *Tu saldo:* \`$${walletSender.toLocaleString('es-CO')} Bolívares\`\n` +
                          `✦ *Apuesta:* \`$${monto.toLocaleString('es-CO')} Bolívares\`\n` +
                          `──────────────── 🌸 ────────────────\n` +
                          `_Con cariño, Yuki_ 🌸`
                }, { quoted: m });
            }

            db.getSafeUser(targetUser, async (errTarget, userTarget) => {
                if (errTarget || !userTarget) {
                    return sock.sendMessage(jid, {
                        text: `🌸 °٩e★｡° * ¡SIN RIVAL! * °｡*٩e° 🌸\n` +
                              `🍡 *Ese usuario no aparece en mi registro...* ✨\n\n` +
                              `✦ *Estado:* Usuario no encontrado\n` +
                              `──────────────── 🌸 ────────────────\n` +
                              `_Con cariño, Yuki_ 🌸`
                    }, { quoted: m });
                }

                const walletTarget = Number(userTarget.wallet) || 0;

                if (monto > walletTarget) {
                    return await sock.sendMessage(jid, {
                        text: `🌸 °٩e★｡° * ¡RIVAL SIN SALDO! * °｡*٩e° 🌸\n` +
                              `🍡 *A tu rival no le alcanza para cubrir esa apuesta~* ✨\n\n` +
                              `✦ *Saldo del rival:* \`$${walletTarget.toLocaleString('es-CO')} Bolívares\`\n` +
                              `✦ *Apuesta:* \`$${monto.toLocaleString('es-CO')} Bolívares\`\n` +
                              `──────────────── 🌸 ────────────────\n` +
                              `_Con cariño, Yuki_ 🌸`
                    }, { quoted: m });
                }

                // Definir ganador aleatorio (50/50)
                const ganoSender = Math.random() < 0.5;
                const ganador = ganoSender ? sender : targetUser;
                const perdedor = ganoSender ? targetUser : sender;
                const nombreGanador = ganador.split('@')[0];
                const nombrePerdedor = perdedor.split('@')[0];

                // Transacción atómica en base de datos
                db.serialize(() => {
                    db.run(`UPDATE users SET wallet = wallet - ? WHERE jid = ?`, [monto, perdedor]);
                    db.run(`UPDATE users SET wallet = wallet + ? WHERE jid = ?`, [monto, ganador], async (updateErr) => {
                        if (updateErr) {
                            console.error('Error al procesar duelo:', updateErr.message);
                            return;
                        }

                        await sock.sendMessage(jid, {
                            text: `🌸 °٩e★｡° * ¡DUELO TERMINADO! * °｡*٩e° 🌸\n` +
                                  `🍡 *¡Qué combatazo acabo de ver!~* ✨\n\n` +
                                  `✦ *Ganador:* @${nombreGanador}\n` +
                                  `✦ *Derrotado:* @${nombrePerdedor}\n` +
                                  `✦ *Botín:* \`+$${monto.toLocaleString('es-CO')} Bolívares\`\n` +
                                  `──────────────── 🌸 ────────────────\n` +
                                  `_Con cariño, Yuki_ 🌸`,
                            mentions: [ganador, perdedor]
                        }, { quoted: m });
                    });
                });
            });
        });
    }
};
