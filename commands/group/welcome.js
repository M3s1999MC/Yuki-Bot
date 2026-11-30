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

function formatWelcomeText(template, { userTag, groupName, totalMembers }) {
    const base = String(template || '').trim();
    if (!base) {
        return [
            '˚₊· 🌸 *Yuki • Bienvenida*',
            '────────────────────',
            `✦ ¡Hola ${userTag}! Qué gusto verte por *${groupName}* ✨`,
            `✧ Ahora somos *${totalMembers}* miembros en el grupo 🌸`
        ].join('\n');
    }

    return base
        .replace(/\{usuario\}/gi, userTag)
        .replace(/\{grupo\}/gi, groupName)
        .replace(/\{miembros\}/gi, String(totalMembers));
}

async function resolveUserAvatar(sock, newUser) {
    if (typeof sock?.profilePictureUrl === 'function') {
        try {
            const url = await sock.profilePictureUrl(newUser, 'image');
            if (url) {
                return { image: { url } };
            }
        } catch {
            // Sin foto pública o restringida en WhatsApp
        }
    }

    const storedImage = await getStoredUserImage(newUser);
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

    const isAddParticipant =
        m?.messageStubType === 27 ||
        m?.messageStubType === 'GROUP_PARTICIPANT_ADD';
    if (!isAddParticipant) return false;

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
            `SELECT welcome_enabled, welcome_text FROM group_settings WHERE group_jid = ?`,
            [jid],
            (err, row) => {
                if (err) return resolve(null);
                resolve(row || null);
            }
        );
    });

    if (!settings || Number(settings.welcome_enabled) !== 1) {
        return false;
    }

    let groupName = 'este grupo';
    let totalMembers = participants.length;

    if (typeof sock.groupMetadata === 'function') {
        try {
            const metadata = await sock.groupMetadata(jid);
            if (metadata?.subject) groupName = metadata.subject;
            if (Array.isArray(metadata?.participants)) {
                totalMembers = metadata.participants.length;
            }
        } catch (err) {
            console.error('❌ Error al obtener metadata del grupo para bienvenida:', err?.message || err);
        }
    }

    for (const newUser of participants) {
        const username = newUser.split('@')[0];
        const userMentionTag = `@${username}`;
        const finalCaption = formatWelcomeText(settings.welcome_text, {
            userTag: userMentionTag,
            groupName,
            totalMembers
        });

        const avatarPayload = await resolveUserAvatar(sock, newUser);

        if (avatarPayload) {
            try {
                await sock.sendMessage(jid, {
                    ...avatarPayload,
                    caption: finalCaption,
                    mentions: [newUser]
                });
                continue;
            } catch (sendErr) {
                console.error('❌ Error al enviar foto de perfil en bienvenida, enviando texto:', sendErr?.message || sendErr);
            }
        }

        await sock.sendMessage(jid, {
            text: finalCaption,
            mentions: [newUser]
        });
    }

    return true;
}

module.exports = { before };
