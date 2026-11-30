const db = require('../database/db');

const SINGLE = 'Nadie 💔';
const proposals = {}; // { destinatario: { from, timer } } en memoria, expiran en 2 min

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

const getUser = (jid) => new Promise((res, rej) => {
    const cleanJid = normalizeJid(jid);
    if (!cleanJid) return rej(new Error('JID inválido para consultar usuario'));
    db.getSafeUser(cleanJid, (err, user) => (err ? rej(err) : res(user)));
});

const setMarried = (jid, value) => new Promise((res, rej) => {
    const cleanJid = normalizeJid(jid);
    if (!cleanJid) return rej(new Error('JID inválido para actualizar estado'));
    db.updateUser(cleanJid, { married: value }, (err) => (err ? rej(err) : res()));
});

const partnerOf = (user) => {
    if (typeof user?.married !== 'string' || !user.married.includes('@')) {
        return null;
    }
    return normalizeJid(user.married);
};

const getSender = (m) => {
    const raw = m?.key?.participant || m?.key?.remoteJid || '';
    return normalizeJid(raw);
};

const getMentioned = (m) => {
    const msg = m?.message || {};
    const ext = msg.extendedTextMessage || msg.imageMessage || msg.videoMessage || {};
    const ctx = ext.contextInfo || msg.contextInfo || {};
    const raw = ctx.mentionedJid?.[0] || ctx.participant || null;
    return raw ? normalizeJid(raw) : null;
};

const tag = (jid) => {
    const cleanJid = normalizeJid(jid);
    if (!cleanJid) return '@usuario';
    return '@' + cleanJid.split('@')[0];
};

const marriedDisplay = (user) => {
    const partner = partnerOf(user);
    return {
        text: partner ? `${tag(partner)} 💍` : SINGLE,
        mentions: partner ? [partner] : [],
    };
};

module.exports = {
    SINGLE,
    proposals,
    getUser,
    setMarried,
    partnerOf,
    getSender,
    getMentioned,
    tag,
    marriedDisplay,
};
