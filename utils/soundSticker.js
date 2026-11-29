/**
 * Stickers con sonido nativos de WhatsApp (función lanzada en noviembre de 2026).
 *
 * Baileys 7.0.0-rc14 todavía no conoce este formato, así que se escribe a mano.
 * El formato NO es oficial: se obtuvo por ingeniería inversa de los mensajes reales
 * (ver WhiskeySockets/Baileys#2932) y puede cambiar cuando WhatsApp o Baileys se actualicen.
 *
 * Estructura en el cable:
 *   Message.field 134 (envoltorio tipo FutureProofMessage)
 *     └─ field 1: Message
 *          └─ field 26 (stickerMessage): los campos 1-23 normales del sticker, más
 *               ├─ field 24 = 0
 *               └─ field 26 = AudioMessage completo (ya subido a los servidores de WhatsApp)
 *
 * Los stanzas del envío no cambian: sigue siendo un `<enc mediatype="sticker">` normal.
 */

const REGISTRATION_TTL_MS = 10 * 60 * 1000;
const MAX_REGISTRATIONS = 200;

// sha256 del sticker (hex) -> { audio, expires }. Se conserva unos minutos para que
// los reenvíos por "retry receipt" de Baileys vuelvan a codificar el mensaje igual.
const registry = new Map();
const patchedProtos = new WeakSet();

function varint(value) {
    const bytes = [];
    let n = value;
    while (n > 0x7f) {
        bytes.push((n & 0x7f) | 0x80);
        n = Math.floor(n / 128);
    }
    bytes.push(n);
    return Buffer.from(bytes);
}

function field(number, wireType, payload) {
    const tag = varint(number * 8 + wireType);
    return wireType === 2
        ? Buffer.concat([tag, varint(payload.length), payload])
        : Buffer.concat([tag, payload]);
}

function pruneRegistry(now = Date.now()) {
    for (const [key, entry] of registry) {
        if (entry.expires <= now) registry.delete(key);
    }
    while (registry.size > MAX_REGISTRATIONS) {
        registry.delete(registry.keys().next().value);
    }
}

function lookupAudio(message) {
    const sha = message?.stickerMessage?.fileSha256;
    if (!sha || !sha.length) return null;
    const entry = registry.get(Buffer.from(sha).toString('hex'));
    if (!entry) return null;
    if (entry.expires <= Date.now()) {
        registry.delete(Buffer.from(sha).toString('hex'));
        return null;
    }
    return entry.audio;
}

/**
 * Envuelve proto.Message.encode (una sola vez). Los mensajes que no están registrados
 * se codifican exactamente igual que antes. También funciona cuando el sticker va
 * anidado (por ejemplo dentro de deviceSentMessage), porque el código generado de
 * protobuf vuelve a llamar a proto.Message.encode para los mensajes internos.
 */
function installEncodePatch(proto) {
    if (patchedProtos.has(proto)) return;
    const originalEncode = proto.Message.encode;

    proto.Message.encode = function encodeWithSoundSticker(message, writer) {
        const audio = lookupAudio(message);
        if (!audio) return originalEncode.call(this, message, writer);

        const stickerBytes = Buffer.from(proto.Message.StickerMessage.encode(message.stickerMessage).finish());
        const audioBytes = Buffer.from(proto.Message.AudioMessage.encode(audio).finish());
        const soundSticker = Buffer.concat([
            stickerBytes,
            field(24, 0, Buffer.from([0])),
            field(26, 2, audioBytes)
        ]);
        const innerMessage = field(26, 2, soundSticker);          // Message { stickerMessage = 26 }
        const futureProof = field(1, 2, innerMessage);            // { message = 1 }

        // El resto del mensaje (messageContextInfo, etc.) se codifica normal, sin el sticker.
        const rest = originalEncode.call(this, { ...message, stickerMessage: undefined }, writer);
        return rest.uint32(134 * 8 + 2).bytes(futureProof);
    };
    patchedProtos.add(proto);
}

/**
 * Envía un sticker animado con sonido nativo.
 * @param sock     socket de Baileys
 * @param jid      chat de destino
 * @param sticker  Buffer webp animado (512x512, ≤ 500 KB)
 * @param audio    Buffer ogg/opus (el mismo largo que la animación)
 * @returns el mensaje enviado ({ key, message })
 */
async function sendSoundSticker(sock, jid, sticker, audio, { quoted } = {}) {
    if (!Buffer.isBuffer(sticker) || !sticker.length) throw new Error('Sticker vacío.');
    if (!Buffer.isBuffer(audio) || !audio.length) throw new Error('Audio vacío.');
    if (typeof sock?.waUploadToServer !== 'function' || typeof sock?.relayMessage !== 'function') {
        throw new Error('Esta versión de Baileys no expone waUploadToServer/relayMessage.');
    }

    // Baileys es ESM: en Node 20 solo se puede cargar con import().
    const { prepareWAMessageMedia, generateWAMessageFromContent, proto } = await import('@whiskeysockets/baileys');
    installEncodePatch(proto);

    const common = { upload: sock.waUploadToServer, logger: sock.logger, options: {} };
    const stickerMedia = await prepareWAMessageMedia(
        { sticker, mimetype: 'image/webp', isAnimated: true, width: 512, height: 512 },
        common
    );
    const audioMedia = await prepareWAMessageMedia(
        { audio, mimetype: 'audio/ogg; codecs=opus', ptt: false },
        common
    );
    if (!stickerMedia?.stickerMessage?.fileSha256 || !audioMedia?.audioMessage) {
        throw new Error('No se pudo subir el sticker o su audio.');
    }

    const full = generateWAMessageFromContent(
        jid,
        proto.Message.create({ stickerMessage: stickerMedia.stickerMessage }),
        { userJid: sock.user?.id, quoted }
    );

    pruneRegistry();
    registry.set(Buffer.from(stickerMedia.stickerMessage.fileSha256).toString('hex'), {
        audio: audioMedia.audioMessage,
        expires: Date.now() + REGISTRATION_TTL_MS
    });

    await sock.relayMessage(jid, full.message, { messageId: full.key.id });
    return full;
}

module.exports = { sendSoundSticker, installEncodePatch, _registry: registry };
