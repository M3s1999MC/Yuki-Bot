const test = require('node:test');
const assert = require('node:assert/strict');

const {
    DEFAULT_PREFIX,
    parseGroupPrefixes,
    pickUsedPrefix,
    isRescueCommand,
    getGroupPrefixes,
    invalidateGroupPrefixes
} = require('../utils/groupPrefixes');

const GROUP = '120363000000000000@g.us';

function fakeDb(rowOrError) {
    const db = {
        calls: 0,
        getSafeGroup(jid, callback) {
            db.calls += 1;
            if (rowOrError instanceof Error) return callback(rowOrError);
            callback(null, rowOrError);
        }
    };
    return db;
}

test('parseGroupPrefixes acepta JSON, texto plano y vacío', () => {
    assert.deepEqual(parseGroupPrefixes('["!", "."]'), ['!', '.']);
    assert.deepEqual(parseGroupPrefixes('! , .'), ['!', '.']);
    assert.deepEqual(parseGroupPrefixes(''), [DEFAULT_PREFIX]);
    assert.deepEqual(parseGroupPrefixes(null), [DEFAULT_PREFIX]);
    assert.deepEqual(parseGroupPrefixes('[]'), [DEFAULT_PREFIX]);
});

test('pickUsedPrefix elige el prefijo más largo que coincide', () => {
    assert.equal(pickUsedPrefix('.menu', ['!', '.']), '.');
    assert.equal(pickUsedPrefix('!!menu', ['!', '!!']), '!!');
    assert.equal(pickUsedPrefix('hola', ['!', '.']), null);
});

test('isRescueCommand solo reconoce la familia gprefix con "!"', () => {
    assert.equal(isRescueCommand('!gprefix reset'), true);
    assert.equal(isRescueCommand('!resetgprefix'), true);
    assert.equal(isRescueCommand('!menu'), false);
    assert.equal(isRescueCommand('.gprefix reset'), false);
});

test('getGroupPrefixes lee group_prefixes y cachea el resultado', async () => {
    invalidateGroupPrefixes();
    const db = fakeDb({ group_prefixes: '["."]' });
    assert.deepEqual(await getGroupPrefixes(db, GROUP), ['.']);
    assert.deepEqual(await getGroupPrefixes(db, GROUP), ['.']);
    assert.equal(db.calls, 1);

    invalidateGroupPrefixes(GROUP);
    await getGroupPrefixes(db, GROUP);
    assert.equal(db.calls, 2);
});

test('getGroupPrefixes cae al prefijo base y NO cachea cuando la BD falla', async () => {
    invalidateGroupPrefixes();
    const db = fakeDb(new Error('boom'));
    const originalWarn = console.warn;
    const warnings = [];
    console.warn = (...args) => warnings.push(args.join(' '));
    try {
        assert.deepEqual(await getGroupPrefixes(db, GROUP), [DEFAULT_PREFIX]);
        assert.deepEqual(await getGroupPrefixes(db, GROUP), [DEFAULT_PREFIX]);
    } finally {
        console.warn = originalWarn;
    }
    assert.equal(db.calls, 2);
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /boom/);
});

test('getGroupPrefixes no consulta la BD en chats privados', async () => {
    const db = fakeDb({ group_prefixes: '["."]' });
    assert.deepEqual(await getGroupPrefixes(db, '573000000000@s.whatsapp.net'), [DEFAULT_PREFIX]);
    assert.equal(db.calls, 0);
});
