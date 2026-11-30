'use strict';

/**
 * Diagnóstico de mensajes de Yuki.
 *
 *  - drop():  SIEMPRE se imprime. Se usa donde un comando real se descarta en silencio.
 *  - trace(): solo con YUKI_TRACE=1. Sigue el recorrido de cada mensaje paso a paso.
 *
 * Formato:  [trace a1b2c3] paso · detalle
 * El id corto (últimos 6 caracteres de m.key.id) permite filtrar un mensaje concreto:
 *   node index.js | grep a1b2c3
 */

function shortId(m) {
    return String(m?.key?.id || '??????').slice(-6);
}

function format(detail) {
    if (detail === undefined || detail === null || detail === '') return '';
    if (typeof detail === 'string') return ` · ${detail}`;
    try {
        return ` · ${JSON.stringify(detail)}`;
    } catch {
        return ` · ${String(detail)}`;
    }
}

function traceEnabled() {
    return process.env.YUKI_TRACE === '1';
}

function trace(m, step, detail) {
    if (!traceEnabled()) return;
    console.log(`🔎 [trace ${shortId(m)}] ${step}${format(detail)}`);
}

function drop(m, reason, detail) {
    console.warn(`⛔ [drop ${shortId(m)}] ${reason}${format(detail)}`);
}

module.exports = { trace, drop, shortId, traceEnabled };
