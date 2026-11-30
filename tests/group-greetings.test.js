const test = require('node:test');
const assert = require('node:assert/strict');

const {
    DEFAULT_WELCOME_TEMPLATE,
    DEFAULT_GOODBYE_TEMPLATE,
    resolveTemplate,
    renderTemplate,
    normalizeParticipant,
    countMembers,
    handleParticipantsUpdate
} = require('../utils/groupGreetings');

const GROUP = '120363000000000000@g.us';
const CREATION = Date.UTC(2024, 0, 15, 12, 0, 0) / 1000;

function makeDb(settings) {
    return { getSafeGroup: (jid, callback) => setImmediate(() => callback(null, settings)) };
}

function makeSock({ participants, metadataError = false, mapping } = {}) {
    return {
        user: { id: '573999999999:3@s.whatsapp.net', lid: '999999999999999@lid' },
        signalRepository: mapping ? { lidMapping: mapping } : undefined,
        groupMetadata: async () => {
            if (metadataError) throw new Error('sin metadata');
            return { subject: 'Grupo Prueba', creation: CREATION, participants };
        }
    };
}

async function run({ settings, sock, update }) {
    const sent = [];
    // El handler registra cada saludo enviado con console.log; se silencia para no ensuciar el reporte.
    const originalLog = console.log;
    console.log = () => {};
    try {
        await handleParticipantsUpdate({
            sock,
            db: makeDb(settings),
            update,
            send: async (jid, content) => { sent.push({ jid, content }); }
        });
    } finally {
        console.log = originalLog;
    }
    return sent;
}

test('las plantillas por defecto conservan los textos de Yuki', () => {
    assert.match(DEFAULT_WELCOME_TEMPLATE, /^˚₊· 🌸 \*Yuki\* ·₊˚\n「✿」 ¡Nuevo integrante en el grupo! ✨/);
    assert.match(DEFAULT_WELCOME_TEMPLATE, /> \{miembros\} incluyéndote/);
    assert.match(DEFAULT_WELCOME_TEMPLATE, /> \{creacion\}/);
    assert.match(DEFAULT_WELCOME_TEMPLATE, /cuida las reglas del grupo 🌸$/);
    assert.match(DEFAULT_GOODBYE_TEMPLATE, /¡Alguien ha dejado el grupo! 👋/);
    assert.match(DEFAULT_GOODBYE_TEMPLATE, /> \{miembros\} restantes/);
    assert.doesNotMatch(DEFAULT_GOODBYE_TEMPLATE, /\{link\}|\{creacion\}/);
});

test('resolveTemplate trata el valor antiguo de la base como sin personalizar', () => {
    assert.equal(resolveTemplate('welcome', '¡Bienvenid@ al grupo! 🌸'), DEFAULT_WELCOME_TEMPLATE);
    assert.equal(resolveTemplate('welcome', null), DEFAULT_WELCOME_TEMPLATE);
    assert.equal(resolveTemplate('goodbye', 'Hasta luego... 👋'), DEFAULT_GOODBYE_TEMPLATE);
    assert.equal(resolveTemplate('welcome', 'Hola {usuario}'), 'Hola {usuario}');
});

test('renderTemplate reemplaza variables y @user sin interpretar "$" del valor', () => {
    const text = renderTemplate('{USUARIO} / {grupo} / {miembros} / @user', {
        usuario: '@573001', fecha: '', link: '', grupo: 'Equipo $& A', miembros: 7, creacion: ''
    });
    assert.equal(text, '@573001 / Equipo $& A / 7 / @573001');
});

test('normalizeParticipant acepta strings y objetos de Baileys 7', () => {
    assert.deepEqual(
        normalizeParticipant('573001112233:5@s.whatsapp.net'),
        { id: '573001112233@s.whatsapp.net', phone: '573001112233', identifiers: ['573001112233@s.whatsapp.net'] }
    );
    const lid = normalizeParticipant({ id: '111222333@lid', phoneNumber: '573001112233@s.whatsapp.net' });
    assert.equal(lid.id, '111222333@lid');
    assert.equal(lid.phone, '573001112233');
    assert.equal(normalizeParticipant(null), null);
});

test('countMembers corrige un groupMetadata desfasado', () => {
    const joined = normalizeParticipant('573001@s.whatsapp.net');
    const stale = { participants: [{ id: 'a@s.whatsapp.net' }, { id: 'b@s.whatsapp.net' }] };
    assert.equal(countMembers(stale, 'add', [joined]), 3);

    const upToDate = { participants: [{ id: 'a@s.whatsapp.net' }, { id: '573001@s.whatsapp.net' }] };
    assert.equal(countMembers(upToDate, 'add', [joined]), 2);
    assert.equal(countMembers(upToDate, 'remove', [joined]), 1);
    assert.equal(countMembers(stale, 'remove', [joined]), 2);
});

test('bienvenida: envía la plantilla completa con mención, enlace y conteo', async () => {
    const sock = makeSock({
        participants: [
            { id: 'a@s.whatsapp.net' },
            { id: 'b@s.whatsapp.net' },
            { id: '111222333@lid', phoneNumber: '573001112233@s.whatsapp.net' }
        ]
    });
    const sent = await run({
        settings: { welcome_enabled: 1, welcome_text: '¡Bienvenid@ al grupo! 🌸' },
        sock,
        update: { id: GROUP, action: 'add', participants: [{ id: '111222333@lid', phoneNumber: '573001112233@s.whatsapp.net' }] }
    });

    assert.equal(sent.length, 1);
    const { jid, content } = sent[0];
    assert.equal(jid, GROUP);
    assert.deepEqual(content.mentions, ['111222333@lid']);
    assert.match(content.text, /¡Nuevo integrante en el grupo!/);
    assert.match(content.text, /> @111222333\n/);
    assert.match(content.text, /> https:\/\/wa\.me\/573001112233\n/);
    assert.match(content.text, /> Grupo Prueba\n/);
    assert.match(content.text, /> 3 incluyéndote/);
    assert.match(content.text, /> 15 de enero de 2024/);
    assert.doesNotMatch(content.text, /\{[a-z]+\}/i);
});

test('despedida: cuenta restantes sin el miembro que salió y no incluye enlace', async () => {
    const sock = makeSock({ participants: [{ id: 'a@s.whatsapp.net' }, { id: '573001@s.whatsapp.net' }] });
    const sent = await run({
        settings: { goodbye_enabled: 1, goodbye_text: null },
        sock,
        update: { id: GROUP, action: 'remove', participants: ['573001@s.whatsapp.net'] }
    });

    assert.equal(sent.length, 1);
    assert.match(sent[0].content.text, /¡Alguien ha dejado el grupo!/);
    assert.match(sent[0].content.text, /> 1 restantes/);
    assert.doesNotMatch(sent[0].content.text, /wa\.me/);
});

test('texto personalizado guardado en la base tiene prioridad sobre la plantilla', async () => {
    const sock = makeSock({ participants: [{ id: '573001@s.whatsapp.net' }] });
    const sent = await run({
        settings: { welcome_enabled: 1, welcome_text: 'Hola {usuario}, somos {miembros} en {grupo}' },
        sock,
        update: { id: GROUP, action: 'add', participants: ['573001@s.whatsapp.net'] }
    });
    assert.equal(sent[0].content.text, 'Hola @573001, somos 1 en Grupo Prueba');
});

test('si la función está desactivada no se envía nada', async () => {
    const sock = makeSock({ participants: [] });
    const sent = await run({
        settings: { welcome_enabled: 0, goodbye_enabled: 0 },
        sock,
        update: { id: GROUP, action: 'add', participants: ['573001@s.whatsapp.net'] }
    });
    assert.equal(sent.length, 0);
});

test('no saluda al propio bot cuando lo agregan al grupo', async () => {
    const sock = makeSock({ participants: [] });
    const sent = await run({
        settings: { welcome_enabled: 1 },
        sock,
        update: { id: GROUP, action: 'add', participants: ['573999999999@s.whatsapp.net', '573001@s.whatsapp.net'] }
    });
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].content.mentions, ['573001@s.whatsapp.net']);
});

test('si falla groupMetadata igualmente envía el mensaje con "No disponible"', async () => {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
        const sent = await run({
            settings: { welcome_enabled: 1 },
            sock: makeSock({ metadataError: true }),
            update: { id: GROUP, action: 'add', participants: ['573001@s.whatsapp.net'] }
        });
        assert.equal(sent.length, 1);
        assert.match(sent[0].content.text, /> No disponible\n/);
    } finally {
        console.warn = originalWarn;
    }
});

test('el enlace usa el mapeo LID→número cuando el evento no trae phoneNumber', async () => {
    const sock = makeSock({
        participants: [{ id: '111222333@lid' }],
        mapping: { getPNForLID: async () => '573005556677:0@s.whatsapp.net' }
    });
    const sent = await run({
        settings: { welcome_enabled: 1 },
        sock,
        update: { id: GROUP, action: 'add', participants: [{ id: '111222333@lid' }] }
    });
    assert.match(sent[0].content.text, /> https:\/\/wa\.me\/573005556677\n/);
});

test('con imagen de bienvenida configurada se envía como pie de foto', async () => {
    const sock = makeSock({ participants: [{ id: '573001@s.whatsapp.net' }] });
    const sent = await run({
        settings: { welcome_enabled: 1, welcome_image: 'https://example.com/banner.jpg' },
        sock,
        update: { id: GROUP, action: 'add', participants: ['573001@s.whatsapp.net'] }
    });
    assert.deepEqual(sent[0].content.image, { url: 'https://example.com/banner.jpg' });
    assert.match(sent[0].content.caption, /¡Nuevo integrante en el grupo!/);
});

test('un fallo al enviar a un miembro no impide saludar a los demás', async () => {
    const originalError = console.error;
    console.error = () => {};
    const originalLog = console.log;
    console.log = () => {};
    const attempts = [];
    try {
        await handleParticipantsUpdate({
            sock: makeSock({ participants: [] }),
            db: makeDb({ welcome_enabled: 1 }),
            update: { id: GROUP, action: 'add', participants: ['573001@s.whatsapp.net', '573002@s.whatsapp.net'] },
            send: async (jid, content) => {
                attempts.push(content.mentions[0]);
                if (attempts.length === 1) throw new Error('falló el envío');
            }
        });
    } finally {
        console.error = originalError;
        console.log = originalLog;
    }
    assert.deepEqual(attempts, ['573001@s.whatsapp.net', '573002@s.whatsapp.net']);
});
