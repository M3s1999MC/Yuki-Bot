const db = require('../../database/db');
const { getMessageSenderJid } = require('../../utils/messageSender');
const { invalidateGroupPrefixes } = require('../../utils/groupPrefixes');

const DEFAULT_PREFIX = '!';

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

function extractDigits(jid = '') {
    const clean = normalizeJid(jid);
    const userPart = clean.split('@')[0] || '';
    return userPart.replace(/\D/g, '');
}

function getUsedCommand(m, defaultName = 'gprefix', usedPrefix = '') {
    const body = String(
        m?.message?.conversation ||
        m?.message?.extendedTextMessage?.text ||
        m?.message?.imageMessage?.caption ||
        m?.message?.videoMessage?.caption ||
        ''
    ).trim();

    const firstToken = body.split(/\s+/)[0] || '';
    // Con prefijos personalizados (por ejemplo "?" o "¿") el regex fijo no alcanza:
    // primero se quita el prefijo exacto con el que el handler despachó el comando.
    const withoutPrefix = usedPrefix && firstToken.startsWith(usedPrefix)
        ? firstToken.slice(usedPrefix.length)
        : firstToken.replace(/^[./#!$%^&*+~-]+/, '');
    const cleaned = withoutPrefix.toLowerCase();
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

function parsePrefixes(rawValue) {
    if (!rawValue) return [DEFAULT_PREFIX];

    if (Array.isArray(rawValue)) {
        const clean = Array.from(
            new Set(
                rawValue
                    .map((p) => String(p || '').trim())
                    .filter((p) => p.length > 0 && p.length <= 10)
            )
        );
        return clean.length > 0 ? clean : [DEFAULT_PREFIX];
    }

    const str = String(rawValue).trim();
    if (!str) return [DEFAULT_PREFIX];

    try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) {
            const clean = Array.from(
                new Set(
                    parsed
                        .map((p) => String(p || '').trim())
                        .filter((p) => p.length > 0 && p.length <= 10)
                )
            );
            return clean.length > 0 ? clean : [DEFAULT_PREFIX];
        }
    } catch {
        // Fallback si estaba guardado como texto plano separado por comas o espacios
    }

    const fallback = Array.from(
        new Set(
            str
                .split(/[\s,]+/)
                .map((p) => p.trim())
                .filter((p) => p.length > 0 && p.length <= 10)
        )
    );
    return fallback.length > 0 ? fallback : [DEFAULT_PREFIX];
}

async function getGroupPrefixes(groupJid) {
    await ensureGroupExists(groupJid);

    return await new Promise((resolve) => {
        if (typeof db.getSafeGroup === 'function') {
            return db.getSafeGroup(groupJid, (err, row) => {
                if (err || !row) return resolve([DEFAULT_PREFIX]);
                resolve(parsePrefixes(row.group_prefixes));
            });
        }

        db.get(
            `SELECT group_prefixes FROM group_settings WHERE group_jid = ?`,
            [groupJid],
            (err, row) => {
                if (err || !row) return resolve([DEFAULT_PREFIX]);
                resolve(parsePrefixes(row.group_prefixes));
            }
        );
    });
}

async function saveGroupPrefixes(groupJid, prefixes = [DEFAULT_PREFIX]) {
    await ensureGroupExists(groupJid);

    const cleanList = Array.from(
        new Set(
            (Array.isArray(prefixes) ? prefixes : [])
                .map((p) => String(p || '').trim())
                .filter((p) => p.length > 0 && p.length <= 10)
        )
    );

    const finalList = cleanList.length > 0 ? cleanList : [DEFAULT_PREFIX];
    const serialized = JSON.stringify(finalList);

    // Escritura directa en group_settings. Antes se intentaba db.updateUser(), que en Neon
    // actualiza la tabla `users` (no `group_settings`): si esa columna existiera daría éxito
    // sin cambiar nada, y si no existe solo funcionaba por el error + fallback.
    await new Promise((resolve, reject) => {
        db.run(
            `UPDATE group_settings SET group_prefixes = ? WHERE group_jid = ?`,
            [serialized, groupJid],
            (err) => {
                if (err) reject(err);
                else resolve();
            }
        );
    });

    invalidateGroupPrefixes(groupJid);
    return finalList;
}

function matchesParticipant(participant, targetCandidates, targetDigits) {
    const pCandidates = [
        participant?.id,
        participant?.jid,
        participant?.lid,
        participant?.phoneNumber
    ]
        .map(normalizeJid)
        .filter(Boolean);

    if (pCandidates.some((c) => targetCandidates.has(c))) {
        return true;
    }

    const pDigits = pCandidates.map(extractDigits).filter((d) => d.length >= 6);
    return pDigits.some((d) => targetDigits.has(d));
}

async function checkGroupAdmins(sock, m, groupJid, senderJid) {
    if (!sock || typeof sock.groupMetadata !== 'function') {
        return { isUserAdmin: Boolean(m?.key?.fromMe), isBotAdmin: true };
    }

    const metadata = await sock.groupMetadata(groupJid);
    const participants = Array.isArray(metadata?.participants) ? metadata.participants : [];
    const admins = participants.filter(
        (p) => p?.admin === 'admin' || p?.admin === 'superadmin'
    );

    const userCandidates = new Set(
        [
            senderJid,
            m?.key?.participant,
            m?.key?.participantPn,
            m?.participant
        ]
            .map(normalizeJid)
            .filter(Boolean)
    );
    const userDigits = new Set(
        Array.from(userCandidates)
            .map(extractDigits)
            .filter((d) => d.length >= 6)
    );

    const isUserAdmin =
        Boolean(m?.key?.fromMe) ||
        admins.some((p) => matchesParticipant(p, userCandidates, userDigits));

    const botCandidates = new Set(
        [
            sock?.user?.id,
            sock?.user?.lid
        ]
            .map(normalizeJid)
            .filter(Boolean)
    );
    const botDigits = new Set(
        Array.from(botCandidates)
            .map(extractDigits)
            .filter((d) => d.length >= 6)
    );

    const isBotAdmin = admins.some((p) =>
        matchesParticipant(p, botCandidates, botDigits)
    );

    return { isUserAdmin, isBotAdmin };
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

    async execute(sock, m, args = [], usedPrefix = '') {
        const jid = normalizeJid(m?.key?.remoteJid || m?.chat || '');
        const sender = normalizeJid(
            getMessageSenderJid(m, sock) ||
            m?.key?.participant ||
            m?.key?.participantPn ||
            m?.participant ||
            ''
        );
        const usedCmd = getUsedCommand(m, 'gprefix', usedPrefix);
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
            const activeText = currentPrefixes.map((p) => `\`${p}\``).join(', ');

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

        const { isUserAdmin, isBotAdmin } = await checkGroupAdmins(sock, m, jid, sender);

        if (!isUserAdmin) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Prefijos del Grupo*',
                    '────────────────────',
                    '✦ Solo los administradores del grupo pueden cambiar los prefijos 🌸'
                ].join('\n')
            );
        }

        if (!isBotAdmin) {
            return await sendYuki(
                [
                    '˚₊· 🌸 *Yuki • Prefijos del Grupo*',
                    '────────────────────',
                    '✦ Necesito ser administradora del grupo para aplicar este ajuste 🌸'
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
                const resetList = await saveGroupPrefixes(jid, [DEFAULT_PREFIX]);
                return await sendYuki(
                    [
                        '˚₊· 🌸 *Yuki • Prefijos del Grupo*',
                        '────────────────────',
                        '✦ ¡Listo! Restauré el prefijo del grupo a su valor base 🌸',
                        `✧ *Prefijo activo:* ${resetList.map((p) => `\`${p}\``).join(', ')} ✨`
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
            const formattedList = saved.map((p) => `\`${p}\``).join(', ');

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
