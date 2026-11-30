const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');

const PREFIX_MARKER = '__gprefixes__:';

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

function getUsedCommand(m, defaultName = 'gprefix') {
    const body = String(
        m?.message?.conversation ||
        m?.message?.extendedTextMessage?.text ||
        m?.message?.imageMessage?.caption ||
        m?.message?.videoMessage?.caption ||
        ''
    ).trim();

    const firstToken = body.split(/\s+/)[0] || '';
    const cleaned = firstToken.replace(/^[./#!$%^&*+~-]+/, '').toLowerCase();
    return cleaned || defaultName;
}

function ensureGroupExists(groupJid) {
    return new Promise((resolve) => {
        if (!groupJid || typeof db.getSafeGroup !== 'function') {
            return resolve();
        }
        db.getSafeGroup(groupJid, () => resolve());
    });
}

function parsePrefixesFromRow(row) {
    const raw = String(row?.primary_bot_jid || '').trim();
    if (!raw.startsWith(PREFIX_MARKER)) {
        return [];
    }
    try {
        const parsed = JSON.parse(raw.slice(PREFIX_MARKER.length));
        if (!Array.isArray(parsed)) return [];
        return Array.from(
            new Set(
                parsed
                    .map((p) => String(p || '').trim())
                    .filter((p) => p.length > 0 && p.length <= 10)
            )
        );
    } catch {
        return [];
    }
}

async function getGroupPrefixes(groupJid) {
    await ensureGroupExists(groupJid);

    return await new Promise((resolve) => {
        if (typeof db.getSafeGroup === 'function') {
            return db.getSafeGroup(groupJid, (err, row) => {
                if (err || !row) return resolve([]);
                resolve(parsePrefixesFromRow(row));
            });
        }

        db.get(
            `SELECT primary_bot_jid FROM group_settings WHERE group_jid = ?`,
            [groupJid],
            (err, row) => {
                if (err || !row) return resolve([]);
                resolve(parsePrefixesFromRow(row));
            }
        );
    });
}

async function saveGroupPrefixes(groupJid, prefixes = []) {
    await ensureGroupExists(groupJid);

    const cleanList = Array.from(
        new Set(
            (Array.isArray(prefixes) ? prefixes : [])
                .map((p) => String(p || '').trim())
                .filter((p) => p.length > 0 && p.length <= 10)
        )
    );

    const encodedValue = cleanList.length > 0
        ? `${PREFIX_MARKER}${JSON.stringify(cleanList)}`
        : null;

    if (typeof db.updateUser === 'function') {
        const updated = await new Promise((resolve) => {
            db.updateUser(groupJid, { primary_bot_jid: encodedValue }, (err) => {
                resolve(!err);
            });
        });
        if (updated) return cleanList;
    }

    await new Promise((resolve, reject) => {
        db.run(
            `UPDATE group_settings SET primary_bot_jid = ? WHERE group_jid = ?`,
            [encodedValue, groupJid],
            (err) => {
                if (err) reject(err);
                else resolve();
            }
        );
    });

    return cleanList;
}

async function isSenderAdmin(sock, groupJid, senderJid) {
    if (!sock || typeof sock.groupMetadata !== 'function' || !senderJid) {
        return true;
    }
    try {
        const metadata = await sock.groupMetadata(groupJid);
        const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];
        const match = participants.find((p) => {
            const pId = normalizeJid(p?.id || '');
            const pLid = normalizeJid(p?.lid || p?.jid || '');
            return pId === senderJid || pLid === senderJid;
        });
        if (!match) return false;
        return match.admin === 'admin' || match.admin === 'superadmin';
    } catch {
        return true;
    }
}

function extractPrefixTokens(rawItems = []) {
    const joined = rawItems.join(' ').trim();
    if (!joined) return [];

    if (joined.includes(',')) {
        return Array.from(
            new Set(
                joined
                    .split(',')
                    .map((item) => item.trim())
                    .filter((item) => item.length > 0 && item.length <= 10)
            )
        );
    }

    return Array.from(
        new Set(
            rawItems
                .map((item) => String(item || '').trim())
                .filter((item) => item.length > 0 && item.length <= 10)
        )
    );
}

module.exports = {
    name: 'gprefix',
    aliases: ['setgprefix', 'addgprefix', 'delgprefix', 'resetgprefix'],
    category: 'groups',
    description: 'Administra los prefijos propios del grupo (uno solo o varios).',

    async execute(sock, m, args = []) {
        const jid = normalizeJid(m?.key?.remoteJid || m?.chat || '');
        const sender = normalizeJid(getMessageSenderJid(m, sock));
        const usedCmd = getUsedCommand(m, 'gprefix');
        const argList = Array.isArray(args)
            ? args.map((a) => String(a || '').trim()).filter(Boolean)
            : String(args || '').trim().split(/\s+/).filter(Boolean);

        const sendYuki = async (text) => {
            if (!jid) return;
            return await sock.sendMessage(jid, { text }, { quoted: m });
        };

        if (!jid.endsWith('@g.us')) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Prefijos del Grupo*',
                    '────────────────────',
                    '✦ Este comando solo funciona dentro de grupos ✨'
                ].join('\n')
            );
        }

        const currentPrefixes = await getGroupPrefixes(jid);

        if (!argList.length && usedCmd !== 'resetgprefix') {
            const activeText = currentPrefixes.length > 0
                ? currentPrefixes.map((p) => `\`${p}\``).join(', ')
                : '_Prefijos por defecto del bot_';

            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Prefijos del Grupo*',
                    '────────────────────',
                    `✧ *Activos en este grupo:* ${activeText}`,
                    '✦ *Uso:*',
                    '• `!gprefix set !` o `!gprefix set !, .`',
                    '• `!gprefix add #`',
                    '• `!gprefix del #`',
                    '• `!gprefix reset` 🌸'
                ].join('\n')
            );
        }

        const allowed = await isSenderAdmin(sock, jid, sender);
        if (!allowed) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Prefijos del Grupo*',
                    '────────────────────',
                    '✦ Solo los administradores del grupo pueden cambiar los prefijos 🌸'
                ].join('\n')
            );
        }

        let action = '';
        let targetItems = [];

        if (usedCmd === 'setgprefix') {
            action = 'set';
            targetItems = argList;
        } else if (usedCmd === 'addgprefix') {
            action = 'add';
            targetItems = argList;
        } else if (usedCmd === 'delgprefix') {
            action = 'del';
            targetItems = argList;
        } else if (usedCmd === 'resetgprefix') {
            action = 'reset';
        } else {
            const firstLower = argList[0].toLowerCase();
            if (['set', 'add', 'del', 'remove', 'reset', 'clear'].includes(firstLower)) {
                action = firstLower === 'remove' ? 'del' : firstLower === 'clear' ? 'reset' : firstLower;
                targetItems = argList.slice(1);
            } else {
                action = 'set';
                targetItems = argList;
            }
        }

        try {
            if (action === 'reset') {
                await saveGroupPrefixes(jid, []);
                return await sendYuki(
                    [
                        '˚₊· 🌸 *Yuki • Prefijos del Grupo*',
                        '────────────────────',
                        '✦ ¡Listo! Quité los prefijos personalizados de este grupo 🌸',
                        '✧ Volvimos a usar los prefijos normales del bot ✨'
                    ].join('\n')
                );
            }

            const parsedItems = extractPrefixTokens(targetItems);
            if (!parsedItems.length) {
                return await sendYuki(
                    [
                        '˚₊· 🌸 *Yuki • Prefijos del Grupo*',
                        '────────────────────',
                        '✦ Escribe al menos un prefijo válido para continuar 🌸',
                        '✧ *Ejemplo:* `!gprefix set !` o `!gprefix add ?` ✨'
                    ].join('\n')
                );
            }

            let nextPrefixes = [...currentPrefixes];

            if (action === 'set') {
                nextPrefixes = parsedItems;
            } else if (action === 'add') {
                nextPrefixes = Array.from(new Set([...currentPrefixes, ...parsedItems]));
            } else if (action === 'del') {
                const toRemove = new Set(parsedItems);
                nextPrefixes = currentPrefixes.filter((p) => !toRemove.has(p));
            }

            const saved = await saveGroupPrefixes(jid, nextPrefixes);
            const formattedList = saved.length > 0
                ? saved.map((p) => `\`${p}\``).join(', ')
                : '_Ninguno (prefijos por defecto)_';

            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Prefijos del Grupo*',
                    '────────────────────',
                    '✦ ¡Listo, actualicé los prefijos de este grupo! 🌸✨',
                    `✧ *Prefijos activos:* ${formattedList}`
                ].join('\n')
            );
        } catch (err) {
            console.error('❌ Error al actualizar prefijos del grupo:', err?.message || err);
            await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Prefijos del Grupo*',
                    '────────────────────',
                    '✦ Ay, algo falló al guardar los prefijos en la base de datos 😅 ya lo revisamos luego, ¿sí? 🌷'
                ].join('\n')
            );
        }
    }
};
