const fs = require('fs');
const path = require('path');
const db = require('../database/db');
const { checkAdmin } = require('../utils/permissions');

const DEFAULT_PREFIX = '!';

function normalizeJid(jid = '') {
    return String(jid || '').split(':')[0].trim().toLowerCase();
}

function parseGroupPrefixes(rawValue) {
    if (!rawValue) return [DEFAULT_PREFIX];

    if (Array.isArray(rawValue)) {
        const clean = Array.from(
            new Set(
                rawValue
                    .map((p) => String(p || '').trim())
                    .filter((p) => p.length > 0 && p.length <= 10)
            )
        );
        return clean.length > 0 ? clean : [DEFAULT_PREFIX];
    }

    const str = String(rawValue).trim();
    if (!str) return [DEFAULT_PREFIX];

    try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) {
            const clean = Array.from(
                new Set(
                    parsed
                        .map((p) => String(p || '').trim())
                        .filter((p) => p.length > 0 && p.length <= 10)
                )
            );
            return clean.length > 0 ? clean : [DEFAULT_PREFIX];
        }
    } catch {
        // Fallback si viene separado por comas o espacios
    }

    const fallback = Array.from(
        new Set(
            str
                .split(/[\s,]+/)
                .map((p) => p.trim())
                .filter((p) => p.length > 0 && p.length <= 10)
        )
    );
    return fallback.length > 0 ? fallback : [DEFAULT_PREFIX];
}

function safeGetGroup(groupJid, timeoutMs = 4000) {
    return new Promise((resolve) => {
        let settled = false;
        const done = (row) => {
            if (!settled) {
                settled = true;
                resolve(row || null);
            }
        };

        const timer = setTimeout(() => done(null), timeoutMs);

        try {
            if (!db || typeof db.getSafeGroup !== 'function') {
                clearTimeout(timer);
                return done(null);
            }
            db.getSafeGroup(groupJid, (err, row) => {
                clearTimeout(timer);
                if (err) return done(null);
                done(row || null);
            });
        } catch {
            clearTimeout(timer);
            done(null);
        }
    });
}

class CommandHandler {
    constructor() {
        this.commands = new Map();
        this.aliases = new Map();
        this.loadCommands();
    }

    async getGroupPrefixes(groupJid) {
        const cleanJid = normalizeJid(groupJid);
        if (!cleanJid || !cleanJid.endsWith('@g.us')) {
            return [DEFAULT_PREFIX];
        }
        const settings = await safeGetGroup(cleanJid);
        return parseGroupPrefixes(settings?.group_prefixes);
    }

    loadCommands() {
        const categoriesPath = path.join(__dirname, '../commands');

        if (!fs.existsSync(categoriesPath)) {
            console.warn('⚠️ La carpeta "commands" no existe.');
            return;
        }

        const loadedFiles = [];
        const failedFiles = [];
        const categories = fs.readdirSync(categoriesPath);

        for (const category of categories) {
            const categoryPath = path.join(categoriesPath, category);

            if (fs.statSync(categoryPath).isDirectory()) {
                const commandFiles = fs.readdirSync(categoryPath).filter((file) => file.endsWith('.js'));

                for (const file of commandFiles) {
                    const filePath = path.join(categoryPath, file);

                    try {
                        delete require.cache[require.resolve(filePath)];
                        const command = require(filePath);

                        if (typeof command?.name !== 'string' || typeof command.execute !== 'function') {
                            failedFiles.push({ filePath, error: 'El módulo debe exportar un nombre y una función execute.' });
                            continue;
                        }

                        const previous = this.commands.get(command.name);
                        const aliases = [...new Set([
                            ...(Array.isArray(previous?.aliases) ? previous.aliases : []),
                            ...(Array.isArray(command.aliases) ? command.aliases : [])
                        ].filter((alias) => typeof alias === 'string' && alias.length > 0))];
                        const registeredCommand = {
                            ...command,
                            aliases,
                            adminOnly: Boolean(previous?.adminOnly || command.adminOnly),
                            botAdminOnly: Boolean(previous?.botAdminOnly || command.botAdminOnly)
                        };

                        if (previous) {
                            console.warn(
                                `⚠️ [Yuki] Comando duplicado "${command.name}": ` +
                                `${path.relative(categoriesPath, filePath)} reemplaza al módulo anterior; se conservarán sus alias y restricciones.`
                            );
                        }
                        this.commands.set(command.name, registeredCommand);
                        aliases.forEach((alias) => {
                            const aliasOwner = this.aliases.get(alias);
                            if (aliasOwner && aliasOwner !== command.name) {
                                console.error(
                                    `❌ [Yuki] Alias duplicado "${alias}": ` +
                                    `${aliasOwner} conserva el alias; no se asignó a ${command.name}.`
                                );
                                return;
                            }
                            this.aliases.set(alias, command.name);
                        });
                        loadedFiles.push({
                            filePath,
                            name: command.name,
                            aliases
                        });
                    } catch (error) {
                        failedFiles.push({ filePath, error });
                    }
                }
            }
        }

        console.log(`📦 [Yuki] Comandos cargados correctamente: ${loadedFiles.length}`);
        for (const command of loadedFiles) {
            const aliases = command.aliases.length ? ` | alias: ${command.aliases.join(', ')}` : '';
            console.log(`  ✅ ${path.relative(categoriesPath, command.filePath)} -> ${command.name}${aliases}`);
        }

        if (failedFiles.length) {
            console.error(`❌ [Yuki] Archivos de comandos con errores: ${failedFiles.length}`);
            for (const failure of failedFiles) {
                console.error(`  ❌ ${path.relative(categoriesPath, failure.filePath)}`);
                if (failure.error instanceof Error) {
                    console.error(failure.error.stack || failure.error.message);
                } else {
                    console.error(`     ${failure.error}`);
                }
            }
        } else {
            console.log('✅ [Yuki] Todos los archivos de comandos se cargaron correctamente.');
        }
    }

    async handle(sock, m, body, usedPrefix, commandName, args) {
        const jid = normalizeJid(m?.key?.remoteJid || m?.chat || '');
        const normalizedCmd = String(commandName || '').toLowerCase();

        const resolvedCommandName = this.commands.has(normalizedCmd)
            ? normalizedCmd
            : this.aliases.get(normalizedCmd);
        const command = this.commands.get(resolvedCommandName);

        if (!command) {
            return;
        }

        try {
            if (jid.endsWith('@g.us')) {
                const settings = await safeGetGroup(jid);

                const allowedPrefixes = parseGroupPrefixes(settings?.group_prefixes);
                if (usedPrefix && !allowedPrefixes.includes(usedPrefix)) {
                    return;
                }

                const isBotActive = settings?.bot_active === undefined || settings?.bot_active === null
                    ? true
                    : Boolean(Number(settings.bot_active));

                if (!isBotActive && !['bot', 'botgc', 'onbot'].includes(resolvedCommandName)) {
                    await sock.sendMessage(
                        jid,
                        { text: '˚₊· 🌸 *Yuki*\n✦ Estoy en pausa por aquí. Un admin puede activarme con `!bot on` ✨' },
                        { quoted: m }
                    );
                    return;
                }

                const currentBotJid = normalizeJid(sock.user?.id || '');
                const primaryCommands = ['setprimary', 'botprincipal', 'setbot', 'delprimary', 'unsetprimary', 'quitarprimary', 'delbotprincipal'];
                if (
                    settings?.primary_bot_jid &&
                    currentBotJid &&
                    currentBotJid !== normalizeJid(settings.primary_bot_jid) &&
                    !primaryCommands.includes(resolvedCommandName)
                ) {
                    return;
                }

                const requiresAdmin = Boolean(settings?.admin_only || command.adminOnly || command.botAdminOnly);
                if (requiresAdmin) {
                    const sender = normalizeJid(m?.key?.participant || m?.participant || jid);
                    const permissions = await checkAdmin(sock, jid, sender);
                    if (!permissions.isUserAdmin) {
                        await sock.sendMessage(
                            jid,
                            {
                                text: settings?.admin_only
                                    ? '˚₊· 🌸 *Yuki*\n✦ El modo *Solo Admins* está activo en este grupo 🌸'
                                    : '˚₊· 🌸 *Yuki*\n✦ Este comando es exclusivo para administradores del grupo ✨'
                            },
                            { quoted: m }
                        );
                        return;
                    }
                    if (command.botAdminOnly && !permissions.isBotAdmin) {
                        await sock.sendMessage(
                            jid,
                            { text: '˚₊· 🌸 *Yuki*\n✦ Necesito ser administradora para completar este comando 🌸' },
                            { quoted: m }
                        );
                        return;
                    }
                }
            }

            const senderJid = normalizeJid(m?.key?.participant || m?.participant || jid);
            if (senderJid && typeof db.incrementTotalCommands === 'function') {
                db.incrementTotalCommands(senderJid);
            }

            await command.execute(sock, m, args, usedPrefix || DEFAULT_PREFIX);
        } catch (error) {
            console.error(`❌ Error crítico ejecutando el comando '${resolvedCommandName}':`, error);
            await sock.sendMessage(
                jid,
                {
                    text: `˚₊· 🌸 *Yuki*\n✦ Ay, algo falló al ejecutar *${usedPrefix || DEFAULT_PREFIX}${resolvedCommandName}* 😅 ya lo revisamos luego, ¿sí? 🌷`
                },
                { quoted: m }
            );
        }
    }
}

module.exports = CommandHandler;
