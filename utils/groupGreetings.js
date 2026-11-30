'use strict';

/**
 * Bienvenidas y despedidas de grupo.
 *
 * Variables disponibles en las plantillas:
 *   {usuario}  mención del miembro        {fecha}     fecha y hora del evento
 *   {link}     enlace wa.me del miembro   {grupo}     nombre del grupo
 *   {miembros} total de miembros          {creacion}  fecha de creación del grupo
 * Se mantiene @user por compatibilidad con textos guardados antes.
 */

const DEFAULT_WELCOME_TEMPLATE = `˚₊· 🌸 *Yuki* ·₊˚
「✿」 ¡Nuevo integrante en el grupo! ✨

> ✦ Qué alegría tenerte por aquí; pasa, acomódate y disfruta del espacio.

  〔🌸〕//  DATOS DEL USUARIO

❀ ⁂❧ Usuario ::
> {usuario}

✨ ⁂❧ Fecha ::
> {fecha}

🔗 ⁂❧ Enlace ::
> {link}

  〔💎〕//  DATOS DEL GRUPO

❀ ⁂❧ Grupo ::
> {grupo}

⭐ ⁂❧ Miembros ::
> {miembros} incluyéndote

♡ ⁂❧ Fundación ::
> {creacion}

> ✦ Pásala genial por aquí y cuida las reglas del grupo 🌸`;

const DEFAULT_GOODBYE_TEMPLATE = `˚₊· 🌸 *Yuki* ·₊˚
「✿」 ¡Alguien ha dejado el grupo! 👋

> ✦ Qué pena verte partir; esperamos que te vaya genial donde vayas.

  〔🌸〕//  DATOS DE SALIDA

❀ ⁂❧ Usuario ::
> {usuario}

✨ ⁂❧ Fecha ::
> {fecha}

  〔💎〕//  DATOS DEL GRUPO

❀ ⁂❧ Grupo ::
> {grupo}

⭐ ⁂❧ Miembros ::
> {miembros} restantes

> ✦ Las puertas siempre quedan abiertas por si decides volver 🌸`;

// Valores que la columna tenía por defecto en la base de datos: cuentan como "sin personalizar".
const LEGACY_DEFAULT_TEXTS = new Set([
    '¡Bienvenid@ al grupo! 🌸',
    'Hasta luego... 👋'
]);

const TIMEZONE = process.env.YUKI_TZ || 'America/Bogota';
const NOT_AVAILABLE = 'No disponible';

function userPart(jid = '') {
    return String(jid || '').split('@')[0].split(':')[0];
}

function normalizeUserJid(jid) {
    if (typeof jid !== 'string' || !jid) return '';
    return jid.replace(/:([^@]+)(?=@)/, '').toLowerCase();
}

function trace(message) {
    if (process.env.YUKI_TRACE === '1') console.log(`🔎 [saludos] ${message}`);
}

function resolveTemplate(kind, storedText) {
    const fallback = kind === 'welcome' ? DEFAULT_WELCOME_TEMPLATE : DEFAULT_GOODBYE_TEMPLATE;
    const text = typeof storedText === 'string' ? storedText.trim() : '';
    if (!text || LEGACY_DEFAULT_TEXTS.has(text)) return fallback;
    return storedText;
}

function formatDateTime(value = Date.now()) {
    try {
        return new Intl.DateTimeFormat('es-CO', {
            dateStyle: 'long',
            timeStyle: 'short',
            timeZone: TIMEZONE
        }).format(new Date(value));
    } catch {
        return new Date(value).toISOString();
    }
}

function formatDate(value) {
    try {
        return new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeZone: TIMEZONE }).format(new Date(value));
    } catch {
        return NOT_AVAILABLE;
    }
}

function formatCreation(creationSeconds) {
    const seconds = Number(creationSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0) return NOT_AVAILABLE;
    return formatDate(seconds * 1000);
}

function renderTemplate(template, vars) {
    return String(template)
        .replace(/\{usuario\}/gi, () => vars.usuario)
        .replace(/\{fecha\}/gi, () => vars.fecha)
        .replace(/\{link\}/gi, () => vars.link)
        .replace(/\{grupo\}/gi, () => vars.grupo)
        .replace(/\{miembros\}/gi, () => String(vars.miembros))
        .replace(/\{creacion\}/gi, () => vars.creacion)
        .replace(/@user\b/g, () => vars.usuario);
}

/**
 * Baileys 7 entrega los participantes como objetos ({ id, phoneNumber, lid, ... });
 * versiones anteriores como strings. Se aceptan ambos.
 * `id` es el JID que se usa para mencionar; `phone` son los dígitos del número real, si se conocen.
 */
function normalizeParticipant(entry) {
    if (typeof entry === 'string') {
        const id = normalizeUserJid(entry);
        return { id, phone: id.endsWith('@s.whatsapp.net') ? userPart(id) : '', identifiers: [id] };
    }
    if (!entry || typeof entry !== 'object') return null;

    const id = normalizeUserJid(entry.id || entry.jid || entry.lid || entry.phoneNumber || '');
    if (!id) return null;
    const phoneJid = normalizeUserJid(entry.phoneNumber || (id.endsWith('@s.whatsapp.net') ? id : ''));
    const identifiers = [id, normalizeUserJid(entry.lid), normalizeUserJid(entry.jid), phoneJid].filter(Boolean);
    return { id, phone: phoneJid ? userPart(phoneJid) : '', identifiers };
}

async function resolvePhone(sock, participant) {
    if (participant.phone) return participant.phone;
    const mapping = sock?.signalRepository?.lidMapping;
    if (/@(?:hosted\.)?lid$/.test(participant.id) && typeof mapping?.getPNForLID === 'function') {
        try {
            const pn = normalizeUserJid(await mapping.getPNForLID(participant.id));
            if (pn) return userPart(pn);
        } catch {
            // Sin mapeo disponible.
        }
    }
    return '';
}

function isBotItself(sock, participant) {
    const own = [sock?.user?.id, sock?.user?.lid]
        .map((jid) => userPart(normalizeUserJid(jid)))
        .filter(Boolean);
    return participant.identifiers.some((identifier) => own.includes(userPart(identifier)));
}

/**
 * Cuenta de miembros corregida: groupMetadata puede estar un instante desfasado respecto del evento.
 *  - add:    "incluyéndote" => el nuevo miembro debe estar contado.
 *  - remove: "restantes"    => el miembro que salió no debe estar contado.
 */
function countMembers(metadata, action, participants) {
    const list = Array.isArray(metadata?.participants) ? metadata.participants : [];
    const known = new Set();
    for (const entry of list) {
        const p = normalizeParticipant(entry);
        if (p) p.identifiers.forEach((identifier) => known.add(identifier));
    }

    let total = list.length;
    for (const participant of participants) {
        const present = participant.identifiers.some((identifier) => known.has(identifier));
        if (action === 'add' && !present) total += 1;
        if (action === 'remove' && present) total -= 1;
    }
    return Math.max(total, 0);
}

async function loadMetadata(sock, groupJid) {
    if (typeof sock?.groupMetadata !== 'function') return null;
    try {
        return await sock.groupMetadata(groupJid);
    } catch (error) {
        console.warn(`⚠️ [saludos] No pude leer los datos de ${groupJid}: ${error?.message || error}`);
        return null;
    }
}

/**
 * Construye el texto final para un participante.
 * `participants` es el conjunto del evento completo (para corregir el conteo de miembros).
 */
async function buildGreeting({ kind, sock, groupJid, settings, participant, participants, metadata, now = Date.now() }) {
    const action = kind === 'welcome' ? 'add' : 'remove';
    const phone = await resolvePhone(sock, participant);
    const vars = {
        usuario: `@${userPart(participant.id)}`,
        fecha: formatDateTime(now),
        link: phone ? `https://wa.me/${phone}` : NOT_AVAILABLE,
        grupo: metadata?.subject || 'este grupo',
        miembros: metadata ? countMembers(metadata, action, participants || [participant]) : NOT_AVAILABLE,
        creacion: formatCreation(metadata?.creation)
    };

    const template = resolveTemplate(kind, kind === 'welcome' ? settings?.welcome_text : settings?.goodbye_text);
    return { text: renderTemplate(template, vars), mentions: [participant.id] };
}

function readSettings(db, groupJid) {
    return new Promise((resolve, reject) => {
        db.getSafeGroup(groupJid, (error, row) => (error ? reject(error) : resolve(row || {})));
    });
}

/**
 * Vista previa para !testwelcome / !testbye: mismo texto que verá un miembro real,
 * usando a quien ejecuta el comando como si fuera el que entra o sale.
 */
async function buildPreview({ kind, sock, db, groupJid, senderJid }) {
    const settings = await readSettings(db, groupJid);
    const participant = normalizeParticipant(senderJid);
    if (!participant) throw new Error('No pude identificar a quien ejecutó el comando.');
    const metadata = await loadMetadata(sock, groupJid);
    const { text, mentions } = await buildGreeting({
        kind, sock, groupJid, settings, participant, participants: [participant], metadata
    });
    return kind === 'welcome' && settings.welcome_image
        ? { image: { url: settings.welcome_image }, caption: text, mentions }
        : { text, mentions };
}

/**
 * Atiende el evento group-participants.update de Baileys.
 * `send(jid, content)` envía el mensaje (en Yuki: safeReply).
 * Nunca lanza: cualquier fallo se registra en consola.
 */
async function handleParticipantsUpdate({ sock, db, update, send }) {
    try {
        if (!['add', 'remove'].includes(update?.action)) return;
        const kind = update.action === 'add' ? 'welcome' : 'goodbye';
        const groupJid = update.id;

        const settings = await readSettings(db, groupJid);
        const enabled = kind === 'welcome' ? settings.welcome_enabled : settings.goodbye_enabled;
        if (!Number(enabled)) {
            trace(`${kind} desactivada en ${groupJid}; no envío nada.`);
            return;
        }

        const participants = (update.participants || []).map(normalizeParticipant).filter(Boolean);
        if (participants.length === 0) {
            console.warn(`⚠️ [saludos] Evento ${update.action} sin participantes legibles en ${groupJid}.`);
            return;
        }

        const metadata = await loadMetadata(sock, groupJid);

        for (const participant of participants) {
            if (isBotItself(sock, participant)) {
                trace(`Omito al propio bot en ${groupJid}.`);
                continue;
            }
            try {
                const { text, mentions } = await buildGreeting({
                    kind, sock, groupJid, settings, participant, participants, metadata
                });
                const content = kind === 'welcome' && settings.welcome_image
                    ? { image: { url: settings.welcome_image }, caption: text, mentions }
                    : { text, mentions };
                await send(groupJid, content);
                console.log(`🌸 [saludos] ${kind === 'welcome' ? 'Bienvenida' : 'Despedida'} enviada a ${participant.id} en ${groupJid}.`);
            } catch (error) {
                console.error(`❌ [saludos] No pude enviar la ${kind === 'welcome' ? 'bienvenida' : 'despedida'} a ${participant.id} en ${groupJid}:`, error?.message || error);
            }
        }
    } catch (error) {
        console.error('❌ [saludos] Error atendiendo group-participants.update:', error?.message || error);
    }
}

module.exports = {
    DEFAULT_WELCOME_TEMPLATE,
    DEFAULT_GOODBYE_TEMPLATE,
    resolveTemplate,
    renderTemplate,
    normalizeParticipant,
    countMembers,
    buildGreeting,
    buildPreview,
    loadMetadata,
    handleParticipantsUpdate
};
