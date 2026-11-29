const path = require('path');

let pkgVersion = '3.0';
try {
    const pkg = require(path.join(process.cwd(), 'package.json'));
    if (pkg?.version) pkgVersion = String(pkg.version);
} catch {}

function formatMenuTime(date = new Date(), timeZone = 'America/Bogota') {
    const dayPart = new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone
    }).format(date);

    const timePart = new Intl.DateTimeFormat('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone
    }).format(date);

    return `${dayPart} | ${timePart}`;
}

function resolveSystemLabel() {
    return 'cloud';
}

function buildYukiMenuHeader({
    developer = 'InKra Studios',
    isSubBot = false,
    version = pkgVersion,
    usersCount = 0,
    apiUrl = process.env.ALYACORE_API_URL || 'https://api.alyacore.xyz',
    timeZone = 'America/Bogota'
} = {}) {
    const modeLabel = isSubBot ? 'Sub-Bot' : 'Principal';
    const systemLabel = resolveSystemLabel();
    const timeLabel = formatMenuTime(new Date(), timeZone);
    const formattedUsers = Number(usersCount || 0).toLocaleString('en-US');

    return [
        '🌸 ⋆｡˚ ⋆ YUKI • PANEL DEL SISTEMA ⋆｡˚ ⋆ 🌸',
        `✦ Estudio : ${developer}`,
        `✦ Modo    : ${modeLabel}`,
        `✦ Versión : ${version}`,
        `✦ Entorno : ${systemLabel}`,
        `✦ Hora    : ${timeLabel}`,
        `✦ Usuarios: ${formattedUsers}`,
        `✦ API     : ${apiUrl}`,
        '──────────────────────────────'
    ].join('\n');
}

module.exports = {
    buildYukiMenuHeader,
    formatMenuTime
};
