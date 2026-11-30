'use strict';

const DEFAULT_PREFIX = '!';
const MAX_PREFIX_LENGTH = 10;
const CACHE_TTL_MS = 10 * 1000;
const DB_TIMEOUT_MS = 4000;

// gprefix siempre debe poder invocarse con el prefijo base para no quedar bloqueado
// si un grupo guardó un prefijo distinto (por ejemplo "." y nadie recuerda cuál era).
const RESCUE_COMMAND_RE = /^!(?:gprefix|setgprefix|addgprefix|delgprefix|resetgprefix)(?:\s|$)/i;

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

function cleanList(list) {
    return Array.from(
        new Set(
            list
                .map((p) => String(p || '').trim())
                .filter((p) => p.length > 0 && p.length <= MAX_PREFIX_LENGTH)
        )
    );
}

function parseGroupPrefixes(rawValue) {
    if (!rawValue) return [DEFAULT_PREFIX];

    if (Array.isArray(rawValue)) {
        const clean = cleanList(rawValue);
        return clean.length > 0 ? clean : [DEFAULT_PREFIX];
    }

    const str = String(rawValue).trim();
    if (!str) return [DEFAULT_PREFIX];

    try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) {
            const clean = cleanList(parsed);
            return clean.length > 0 ? clean : [DEFAULT_PREFIX];
        }
    } catch {
        // Texto plano separado por comas o espacios.
    }

    const fallback = cleanList(str.split(/[\s,]+/));
    return fallback.length > 0 ? fallback : [DEFAULT_PREFIX];
}

/**
 * Devuelve el prefijo (el más largo primero) con el que empieza el texto, o null.
 */
function pickUsedPrefix(body, prefixes) {
    const text = String(body || '');
    const sorted = [...prefixes].sort((a, b) => b.length - a.length);
    return sorted.find((p) => text.startsWith(p)) || null;
}

function isRescueCommand(body) {
    return RESCUE_COMMAND_RE.test(String(body || '').trim());
}

const cache = new Map();

function invalidateGroupPrefixes(groupJid) {
    if (groupJid) cache.delete(normalizeJid(groupJid));
    else cache.clear();
}

/**
 * Lee los prefijos del grupo con caché corto (10 s) y timeout.
 * A diferencia del handler anterior, los fallos NO son silenciosos: se loguean.
 * En caso de fallo devuelve el prefijo base, sin cachearlo.
 */
function getGroupPrefixes(db, groupJid) {
    const jid = normalizeJid(groupJid);
    if (!jid.endsWith('@g.us')) return Promise.resolve([DEFAULT_PREFIX]);

    const hit = cache.get(jid);
    if (hit && hit.expires > Date.now()) return Promise.resolve(hit.prefixes);

    return new Promise((resolve) => {
        let settled = false;
        const finish = (prefixes, cacheIt) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (cacheIt) cache.set(jid, { prefixes, expires: Date.now() + CACHE_TTL_MS });
            resolve(prefixes);
        };
        const timer = setTimeout(() => {
            console.warn(`⚠️ [prefijos] Timeout (${DB_TIMEOUT_MS} ms) leyendo group_settings de ${jid}; uso "${DEFAULT_PREFIX}".`);
            finish([DEFAULT_PREFIX], false);
        }, DB_TIMEOUT_MS);

        try {
            db.getSafeGroup(jid, (err, row) => {
                if (err) {
                    console.warn(`⚠️ [prefijos] Error leyendo group_settings de ${jid}: ${err.message}; uso "${DEFAULT_PREFIX}".`);
                    return finish([DEFAULT_PREFIX], false);
                }
                finish(parseGroupPrefixes(row?.group_prefixes), true);
            });
        } catch (error) {
            console.warn(`⚠️ [prefijos] Excepción leyendo group_settings de ${jid}: ${error.message}; uso "${DEFAULT_PREFIX}".`);
            finish([DEFAULT_PREFIX], false);
        }
    });
}

module.exports = {
    DEFAULT_PREFIX,
    parseGroupPrefixes,
    pickUsedPrefix,
    isRescueCommand,
    getGroupPrefixes,
    invalidateGroupPrefixes
};
