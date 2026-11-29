const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');

const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_STICKER_BYTES = 500 * 1024;

// Orden: FFMPEG_PATH, binario incluido por npm (ffmpeg-static) y por último el ffmpeg del sistema.
// Hostings como Render no traen ffmpeg instalado, por eso se incluye uno con el proyecto.
function resolveFfmpegPath() {
    if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
    try {
        const bundled = require('ffmpeg-static');
        if (bundled && fs.existsSync(bundled)) return bundled;
    } catch {
        // ffmpeg-static no está instalado: se usa el del sistema.
    }
    return process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
}

function runFfmpeg(args) {
    return new Promise((resolve, reject) => {
        const child = spawn(resolveFfmpegPath(), args, { windowsHide: true, shell: false });
        let stderr = '';
        const timer = setTimeout(() => child.kill('SIGKILL'), 45_000);
        child.stderr.on('data', data => { stderr = (stderr + data.toString()).slice(-4000); });
        child.on('error', error => {
            clearTimeout(timer);
            reject(error.code === 'ENOENT' ? new Error('FFmpeg no está instalado o no está en PATH; se necesita para convertir videos a stickers animados.') : error);
        });
        child.on('close', code => {
            clearTimeout(timer);
            code === 0 ? resolve() : reject(new Error(stderr.trim().split('\n').slice(-2).join(' ') || 'FFmpeg no pudo convertir el video.'));
        });
    });
}

// Intentos de compresión para que el sticker animado quepa en el límite de WhatsApp.
const VIDEO_ATTEMPTS = [
    { fps: 10, quality: 65, seconds: 8 },
    { fps: 8, quality: 45, seconds: 6 },
    { fps: 6, quality: 30, seconds: 5 },
    { fps: 5, quality: 20, seconds: 4 }
];

async function encodeAnimatedWebp(input, out, { fps, quality, seconds }) {
    await runFfmpeg([
        '-y', '-i', input, '-t', String(seconds), '-an', '-vf',
        `fps=${fps},scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
        '-loop', '0', '-c:v', 'libwebp', '-quality', String(quality), '-preset', 'default', out
    ]);
    return fs.promises.readFile(out);
}

// Devuelve el webp y los segundos del intento que se usó (el audio del sticker con sonido
// debe durar lo mismo que la animación para que no se desfase al repetirse).
async function makeAnimatedWebp(input, dir) {
    const out = path.join(dir, 'sticker.webp');
    let last;
    let seconds = VIDEO_ATTEMPTS[0].seconds;
    for (const attempt of VIDEO_ATTEMPTS) {
        last = await encodeAnimatedWebp(input, out, attempt);
        seconds = attempt.seconds;
        if (last.length > 0 && last.length <= MAX_STICKER_BYTES) break;
    }
    return { buffer: last, seconds };
}

async function makeSticker(buffer, { video = false } = {}) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_INPUT_BYTES) {
        throw new Error('El archivo está vacío o supera el límite de 20 MB.');
    }
    let output;
    if (video) {
        const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'yuki-sticker-'));
        const input = path.join(dir, 'input-video');
        try {
            await fs.promises.writeFile(input, buffer);
            output = (await makeAnimatedWebp(input, dir)).buffer;
        } finally {
            await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
        }
    } else {
        output = await sharp(buffer)
            .rotate()
            .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .webp({ quality: 80, effort: 4 })
            .toBuffer();
    }
    if (!output?.length || output.length > MAX_STICKER_BYTES) {
        throw new Error('El sticker generado supera el límite de 500 KB; prueba con una imagen o video más corto.');
    }
    // Normaliza el resultado y rechaza formatos que no sean imágenes válidas.
    await sharp(output).metadata();
    return output;
}

/**
 * Convierte un video en sticker animado y extrae su pista de audio.
 * Devuelve el audio aparte (ogg/opus) con la misma duración que la animación, para
 * adjuntarlo al sticker como sticker con sonido (utils/soundSticker.js).
 * `audio` es null si el video no tiene sonido.
 */
async function makeStickerWithAudio(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_INPUT_BYTES) {
        throw new Error('El archivo está vacío o supera el límite de 20 MB.');
    }
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'yuki-sa-'));
    const input = path.join(dir, 'input-video');
    const audioOut = path.join(dir, 'audio.ogg');
    try {
        await fs.promises.writeFile(input, buffer);
        const { buffer: sticker, seconds } = await makeAnimatedWebp(input, dir);
        if (!sticker?.length || sticker.length > MAX_STICKER_BYTES) {
            throw new Error('El sticker generado supera el límite de 500 KB; prueba con un video más corto.');
        }
        await sharp(sticker, { animated: true }).metadata();

        let audio = null;
        try {
            await runFfmpeg(['-y', '-i', input, '-t', String(seconds), '-vn', '-c:a', 'libopus', '-b:a', '48k', audioOut]);
            const data = await fs.promises.readFile(audioOut);
            audio = data.length ? data : null;
        } catch {
            // Video sin pista de audio: se envía solo el sticker.
        }
        return { sticker, audio };
    } finally {
        await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
}

async function makeBratSticker(text) {
    const clean = text.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 160);
    const words = clean.split(/\s+/);
    const lines = [];
    let line = '';
    for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (candidate.length > 17 && line) { lines.push(line); line = word; }
        else line = candidate;
    }
    if (line) lines.push(line);
    const visible = lines.slice(0, 6);
    if (lines.length > 6) visible[5] = `${visible[5].slice(0, 12)}…`;
    const fontSize = visible.length >= 5 ? 43 : visible.length >= 3 ? 50 : 58;
    const lineHeight = fontSize * 1.05;
    const startY = 256 - ((visible.length - 1) * lineHeight) / 2;
    const escapeXml = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    const textNodes = visible.map((value, index) => `<text x="256" y="${startY + index * lineHeight}" text-anchor="middle" dominant-baseline="middle">${escapeXml(value)}</text>`).join('');
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#8ace00"/><g fill="#000" font-family="Arial,sans-serif" font-size="${fontSize}" font-weight="700" font-style="italic">${textNodes}</g></svg>`);
    const result = await sharp(svg).webp({ quality: 82 }).toBuffer();
    if (result.length > MAX_STICKER_BYTES) throw new Error('El sticker generado supera el límite de WhatsApp.');
    return result;
}

module.exports = { makeSticker, makeStickerWithAudio, makeBratSticker };