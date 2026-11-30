const db = require('../../database/db');
const fs = require('fs');

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

function getGroupJid(m) {
    const raw = m?.chat || m?.key?.remoteJid || '';
    const clean = normalizeJid(raw);
    return clean.endsWith('@g.us') ? clean : '';
}

function getSocket(context = {}, m = {}) {
    return context.sock || context.conn || m?.sock || m?.conn || null;
}

function isParticipantLeave(m) {
    const stub = m?.messageStubType;
    return (
        stub === 28 ||
        stub === 32 ||
        stub === 'GROUP_PARTICIPANT_REMOVE' ||
        stub === 'GROUP_PARTICIPANT_LEAVE'
    );
}

function getStoredUserImage(userJid) {
    return new Promise((resolve) => {
        if (!userJid || typeof db.getSafeUser !== 'function') {
            return resolve('');
        }
        db.getSafeUser(userJid, (err, row) => {
            if (err || !row?.profile_image) return resolve('');
            resolve(String(row.profile_image).trim());
        });
    });
}

function formatGoodbyeText(template, { userTag, groupName, totalMembers }) {
    const base = String(template || '').trim();
    if (!base) {
        return [
            '˚₊· 🌸 *Yuki • Despedida*',
            '────────────────────',
            `✦ ${userTag} ha salido de *${groupName}* 👋`,
            `✧ Ahora somos *${totalMembers}* miembros en el grupo 🌸`
        ].join('\n');
    }

    return base
        .replace(/\{usuario\}/gi, userTag)
        .replace(/\{grupo\}/gi, groupName)
        .replace(/\{miembros\}/gi, String(totalMembers));
}

async function resolveUserAvatar(sock, targetUser) {
    if (typeof sock?.profilePictureUrl === 'function') {
        try {
            const url = await sock.profilePictureUrl(targetUser, 'image');
            if (url) {
                return { image: { url } };
            }
        } catch {
            // Sin foto pública o restringida en WhatsApp
        }
    }

    const storedImage = await getStoredUserImage(targetUser);
    if (storedImage) {
        if (/^https?:\/\//i.test(storedImage)) {
            return { image: { url: storedImage } };
        }
        try {
            const buffer = await fs.promises.readFile(storedImage);
            return { image: buffer };
        } catch {
            // Archivo local no disponible
        }
    }

    return null;
}

async function before(m, context = {}) {
    const sock = getSocket(context, m);
    if (!sock || typeof sock.sendMessage !== 'function') return false;

    const jid = getGroupJid(m);
    if (!jid) return false;

    if (!isParticipantLeave(m)) return false;

    const participants = Array.isArray(m?.messageStubParameters)
        ? m.messageStubParameters.map(normalizeJid).filter(Boolean)
        : [];
    if (participants.length === 0) return false;

    const settings = await new Promise((resolve) => {
        if (typeof db.getSafeGroup === 'function') {
            return db.getSafeGroup(jid, (err, row) => {
                if (err) return resolve(null);
                resolve(row || null);
            });
        }
        db.get(
            `SELECT goodbye_enabled, goodbye_text FROM group_settings WHERE group_jid = ?`,
            [jid],
            (err, row) => {
                if (err) return resolve(null);
                resolve(row || null);
            }
        );
    });

    if (!settings || Number(settings.goodbye_enabled) !== 1) {
        return false;
    }

    let groupName = 'este grupo';
    let totalMembers = 0;

    if (typeof sock.groupMetadata === 'function') {
        try {
            const metadata = await sock.groupMetadata(jid);
            if (metadata?.subject) groupName = metadata.subject;
            if (Array.isArray(metadata?.participants)) {
                totalMembers = metadata.participants.length;
            }
        } catch (err) {
            console.error('❌ Error al obtener metadata del grupo para despedida:', err?.message || err);
        }
    }

    for (const leftUser of participants) {
        const username = leftUser.split('@')[0];
        const userMentionTag = `@${username}`;
        const finalCaption = formatGoodbyeText(settings.goodbye_text, {
            userTag: userMentionTag,
            groupName,
            totalMembers
        });

        const avatarPayload = await resolveUserAvatar(sock, leftUser);

        if (avatarPayload) {
            try {
                await sock.sendMessage(jid, {
                    ...avatarPayload,
                    caption: finalCaption,
                    mentions: [leftUser]
                });
                continue;
            } catch (sendErr) {
                console.error('❌ Error al enviar foto de perfil en despedida, enviando texto:', sendErr?.message || sendErr);
            }
        }

        await sock.sendMessage(jid, {
            text: finalCaption,
            mentions: [leftUser]
        });
    }

    return true;
}

module.exports = { before };
