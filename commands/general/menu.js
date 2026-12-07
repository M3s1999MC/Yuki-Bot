const fs = require('fs');
const path = require('path');

let db = null;
try {
    db = require('../database/db');
} catch {
    try {
        db = require('../db');
    } catch {
        db = null;
    }
}

const CHANNELS_FOOTER = `
━━━━━━━━━━ 🌸 ━━━━━━━━━━
🍡 Mi canal oficial:
https://whatsapp.com/channel/0029Vb9AOpk9WtC12RHEEj0Y
🍡 Canal que Yuki patrocina - Duvalin:
https://whatsapp.com/channel/0029Vb92LdaCnA7rdqUbdw38`;

function getSystemPanel(sock) {
    let version = '3.0';
    try {
        const pkg = require(path.join(process.cwd(), 'package.json'));
        if (pkg?.version) version = String(pkg.version);
    } catch {}

    let usersCount = 0;
    const candidateFiles = [
        path.join(process.cwd(), 'database', 'users.json'),
        path.join(process.cwd(), 'data', 'users.json'),
        path.join(process.cwd(), 'users.json')
    ];

    for (const filePath of candidateFiles) {
        try {
            if (!fs.existsSync(filePath)) continue;
            const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            if (Array.isArray(raw)) {
                usersCount = raw.length;
                break;
            }
            if (raw && typeof raw === 'object') {
                usersCount = Object.keys(raw).length;
                break;
            }
        } catch {}
    }

    const now = new Date();
    const dayPart = new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'America/Bogota'
    }).format(now);
    const timePart = new Intl.DateTimeFormat('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'America/Bogota'
    }).format(now);

    const mode = (sock?.isSubBot || sock?.user?.isSubBot) ? 'Sub-Bot' : 'Principal';
    const system = 'cloud';
    const users = Number(usersCount || 0).toLocaleString('en-US');
    const api = process.env.ALYACORE_API_URL || 'https://api.alyacore.xyz';

    return [
        `✿ Modo    : ${mode}`,
        `✿ Versión : ${version}`,
        `✿ Entorno : ${system}`,
        `✿ Hora    : ${dayPart} | ${timePart}`,
        `✿ Usuarios: ${users}`,
        `✿ API     : ${api}`
    ].join('\n');
}

const SECTION_PERFIL = `🍡 *Si quieres conocerme mejor - Perfil*
✦ !profile / !perfil
♡ Mira tu perfil, ¡yo lo hice con amor!
✦ !level / !lvl
♡ ¿Qué tan fuerte te has vuelto conmigo?
✦ !lboard / !lb / !xptop
♡ Los que más me visitan
✦ !marry / !casar @usuario
♡ ¿Te quieres casar? ¡Yo seré la madrina!
✦ !divorciar / !divorce / !divorcio
♡ ¿Te vas a separar? ¡Me pones triste!
✦ !aceptar / !accept
♡ Si te proponen algo, dime que sí, ¿sí?
✦ !rechazar / !reject
♡ Si no quieres, dile que no, yo te apoyo
✦ !boda / !bodas
♡ ¿Ya te casaste? ¡Cuéntame el chisme!
✦ !setbirth / !delbirth
♡ Tu cumple, ¡para celebrarte!
✦ !setdesc / !deldesc
♡ Tu descripción, ponla bonita
✦ !sethobby / !delhobby
♡ ¿Qué te gusta hacer?
✦ !setgenre / !delgenre
♡ Tu género
✦ !intereses / !delintereses
♡ Tus gustitos
✦ !titulo / !deltitulo
♡ Tu titulito arriba de tu nombre
✦ !setbio / !setbiografia
♡ Tu biografía
✦ !setgame / !setjuego
♡ Tu juego favorito
✦ !setmusica / !setcancion / !setmusic
♡ Tu cancioncita
✦ !setpfp
♡ Tu fotito de perfil`;

const SECTION_RANDOM = `🍡 Para reírnos un ratito - Random
✦ !8ball / !pregunta / !duda
♡ Pregúntame sí o no
✦ !chiste / !joke
♡ Te cuento un chiste para que sonrías
✦ !frase / !consejo
♡ Un consejito de Orihime
✦ !ruletarusa / !shot
♡ ¿Jugamos a la suerte?
✦ !hack / !hackear
♡ Te hackeo de mentira, ¡no te asustes!
✦ !dado
♡ Lanza un dado de 2 a 100 caritas
✦ !f
♡ Un respetito con GIF
✦ !taza / !café / !mate
♡ ¿Te invito un cafecito?
✦ !confesion / !confesar
♡ Una confesión chistosa
✦ !funar / !funa
♡ Funamos a alguien de broma
✦ !maldicion / !hex
♡ Te echo una maldición de mentira
✦ !sueldo / !salario
♡ Te digo tu sueldito imaginario
✦ !iq / !cerebro
♡ ¿Qué tan listo estás hoy?
✦ !futuro / !destino
♡ Te invento tu futuro bonito
✦ !compatibilidad / !shipbot
♡ ¿Qué tan compatible eres conmigo? ¡Ojalá mucho!
✦ !cantar / !letra
♡ Te canto un versito
✦ !ship
♡ ¿Hacen buena pareja? Yo los shipeo`;

const SECTION_DINAMICAS = `🍡 Dinámicas y retos del chat
✦ !moodgrupo / !ambiente / !termometro
♡ Detecta el ambiente o mood reciente del grupo
✦ !corte / !clipchat
♡ Guarda y destaca una frase o momento del chat
✦ !desmentir / !chequeo
♡ Evalúa con chispa una afirmación o chisme del chat
✦ !quien / !voto
♡ Lanza una votación rápida de etiqueta o pregunta en el grupo
✦ !pista / !adivina
♡ Lanza una adivinanza rápida en el grupo; el primero en acertar gana
✦ !reto / !verdadoreto
♡ Saca una verdad o un reto rápido para animar el chat
✦ !chisme / !boladecristal
♡ Lanza una predicción chistosa sobre lo que pasará en el chat`;

const SECTION_JUEGOS_RAPIDOS = `🍡 Juegos rápidos en grupo
✦ !quien / !voto
♡ Lanza una votación rápida de etiqueta o pregunta en el grupo
✦ !pista / !adivina
♡ Lanza una adivinanza rápida en el grupo; el primero en acertar gana`;

const SECTION_GRUPO = `🍡 Para cuidar tu grupito - Grupo
✦ !promote / !promover / !admin
♡ Te ayudo a poner admins
✦ !demote / !degradar
♡ Le quito el admin
✦ !yuki on / !yuki off
♡ Si me apagas me pongo triste, ¿eh?
✦ !clear
♡ Limpio los claims de inactivos
✦ !close / !cerrar
♡ Cierro tu grupo
✦ !open / !abrir
♡ Abro tu grupo
✦ !link / !enlace / !invite
♡ Te doy el link del grupo
✦ !count / !mensajes / !messages / !msgcount
♡ ¿Cuánto hablaste?
✦ !topcount / !topmensajes
♡ Los que más hablan
✦ !groupinfo / !gp / !infogrupo
♡ Info de tu grupo
✦ !kick / !ban / !expulsar
♡ Si se porta mal, yo lo saco
✦ !hidetag / !tag / !etiquetar
♡ Llamo a todos en silencio
✦ !tagall / !todos / !invocar
♡ Llamo a todos con ruido
✦ !warn / !advertir
♡ Les doy un jalón de orejas
✦ !delwarn / !eliminaradvertencia
♡ Le quito su warn
✦ !listwarn / !warnings / !advertencias
♡ Sus warns
✦ !setwarnlimit / !limiteadvertencias
♡ ¿Cuántos warns aguantamos?
✦ !welcome / !bienvenida
♡ Prendo o apago mi bienvenida
✦ !setwelcome / !setbienvenida
♡ Mi mensajito de bienvenida
✦ !setwelcomeimg / !welcomeimg
♡ Mi fotito de bienvenida
✦ !testwelcome / !probarbienvenida
♡ ¿Quieres ver cómo quedó?
✦ !goodbye / !despedida / !bye
♡ Mi despedida
✦ !setgoodbye / !setdespedida
♡ Mi mensajito de despedida
✦ !setgpdesc / !setdescripciongrupo
♡ La descripción del grupo
✦ !setgpname / !nombregrupo
♡ El nombre del grupo
✦ !setgpbanner / !setgpimage / !fotogrupo
♡ La fotito del grupo
✦ !antilink / !antienlace
♡ Yo borro links de otros grupos
✦ !adminonly / !soloadmin
♡ Solo admins pueden usarme
✦ !inactivos / !listainactivos
♡ ¿Quién no ha venido?
✦ !topactivos / !topmensajessemana
♡ Los más activos de la semana
✦ !mute / !silenciar
♡ Lo silencio para que no me use
✦ !unmute / !desilenciar
♡ Ya puede usarme otra vez
✦ !add / !agregar
♡ Añado a alguien al grupo
✦ !banbot / !bloquearbot
♡ No lo dejo usarme
✦ !baneados / !silenciados
♡ ¿A quién silencié?
✦ !del / !eliminar
♡ Borro el mensaje que me digas
✦ !fotogp / !photogp
♡ Cambio la foto del grupo
✦ !gprefix / !setgprefix / !addgprefix / !delgprefix / !resetgprefix
♡ Los prefijos del grupo
✦ !groupcontrol
♡ Abro o cierro el grupo
✦ !namegp / !nombregp
♡ Cambio el nombre del grupo
✦ !setbye
♡ Edito mi despedida con broches
✦ !testbye
♡ Pruebo mi despedida
✦ !unbanbot / !desbloquearbot
♡ Ya puede usarme
✦ !unvetar / !perdonar
♡ Ya puede volver
✦ !vetar / !banpermanente
♡ Lo saco y no lo dejo volver`;

const SECTION_ECONOMIA = `🍡 Mis moneditas - Economía
✦ !afk / !ausente
♡ ¿Te vas? ¡Te extrañaré!
✦ !balance / !bal / !saldo
♡ ¿Cuánto tienes?
✦ !alltop / !tops
♡ Todos los tops en uno
✦ !banco / !bank
♡ Tu banquito con intereses
✦ !cofre / !chest
♡ Te escondí un cofrecito, ¡ábrelo cada 24h!
✦ !daily
♡ Tu regalito diario, ¡ven todos los días!
✦ !apostar / !ruleta / !bet
♡ ¿Apostamos contra mí?
✦ !apostar @usuario
♡ Reta a tu amigo
✦ !duelo @usuario
♡ Desafíalo, ¡que acepte!
✦ !weekly
♡ Tu regalito semanal
✦ !monthly
♡ Tu regalito mensual
✦ !work / !trabajar
♡ Trabaja conmigo y te pago
✦ !crime / !crimen
♡ ¿Te atreves a un crimen?
✦ !rob / !robar
♡ ¿Le vas a robar a alguien? ¡Qué malo!
✦ !deposit / !depositar / !dep
♡ Guarda tu dinerito
✦ !withdraw / !retirar / !wd
♡ Saca tu dinerito
✦ !transfer / !transferir / !pay / !dar
♡ Mándale dinero a tu amigo
✦ !leaderboard / !top / !ranking
♡ Los más ricos
✦ !tienda / !shop
♡ Compra tickets y cositas
✦ !invertir / !inversion
♡ Invierte, ¿ganamos o perdemos?
✦ !negocios / !shopnegocios / !tiendanegocios
♡ Mi tiendita de negocios
✦ !negocio / !compraryukisnegocio
♡ Compra tu negocito
✦ !minegocios / !misnegocios / !miempresa
♡ Tus negocitos
✦ !yukicobrar / !reclamarnegocios / !ygc
♡ Cobra lo de tus negocios
✦ !yukipagar / !pagarnegocios / !ygp
♡ Paga el mantenimiento
✦ !emisiones / !misioneseconomia / !tareas
♡ Tus misioncitas diarias
✦ !prestamo / !prestar
♡ Si te falta, yo te presto
✦ !pagardeuda / !pagarprestamo
♡ Paga lo que me debes
✦ !trivia
♡ ¿Sabes mucho? ¡Gana moneditas!
✦ !hitos / !elogros / !metas
♡ Tus insignias de rico
✦ !esperas / !cooldowns
♡ ¿Cuánto falta para volver a usar?
✦ !allw / !todostrabajos
♡ Todos tus trabajitos de una
✦ !espiar / !espia
♡ Espía, ¡que no te descubran!
✦ !explorar / !investigar
♡ Ve a explorar conmigo
✦ !influencer / !tiktoker
♡ Hazte viral conmigo
✦ !mazmorra / !castillo
♡ Mucho riesgo, mucha recompensa
✦ !migajear / !limosna / !ayudas
♡ Pide ayudita
✦ !niñero / !cuidador
♡ Cuida niños conmigo
✦ !superalbañil / !albañil
♡ ¡La mejor paga, pero pesa!
✦ !uber / !conductor
♡ Maneja conmigo
✦ !vendedor / !ambulante
♡ Vende conmigo
✦ !youtuber / !cc
♡ Haz videos conmigo
✦ !bombardear / !bomb
♡ ¡Confeti para un país!
✦ !coinflip / !flip / !cf
♡ ¿Cara o cruz?
✦ !ppt
♡ Piedra, papel o tijera contra mí
✦ !math / !mates
♡ ¿Eres bueno en mates? ¡Demuéstralo!
✦ !aventura / !adventure
♡ Vámonos de aventura, ¡gastas vidita!
✦ !curar / !heal
♡ Te curo tu vidita
✦ !cazar / !hunt
♡ Vamos a cazar
✦ !pescar / !fish
♡ Vamos a pescar
✦ !economyboard / !eboard / !baltop
♡ Ranking de ricos
✦ !economyinfo / !einfo
♡ Tu info de economía
✦ !economy
♡ Todo mi sistema de economía`;

const SECTION_GACHA = `🍡 Mi colección, mi tesoro - Gacha
✦ !roll / !rw / !rollwaifu / !waifu
♡ ¡Tira! ¡Ojalá te salga yo!
✦ !rollcatalog / !catalogoroll
♡ ¿Qué personajes faltan?
✦ !genchar / !generar / !genrandom
♡ Crea un personaje con IA
✦ !claim / !c / !reclamar
♡ ¡Reclámalo rápido!
✦ !harem / !waifus / !claims
♡ Tus reclamados
✦ !principal / !setmain / !waifuprincipal
♡ Tu favorito
✦ !waifusboard / !waifustop / !wtop
♡ Top de personajes
✦ !vote / !votar
♡ Vota por tu personaje
✦ !trade / !intercambiar
♡ Intercambia con tu amigo
✦ !setclaimmsg / !setclaim
♡ Tu mensajito al reclamar
✦ !serielist / !slist / !animelist
♡ Series disponibles
✦ !serieinfo / !ainfo / !animeinfo
♡ Info de una serie
✦ !charimage / !waifuimage
♡ Fotito de un personaje
✦ !sell / !vender
♡ Pon en venta tu personaje
✦ !buychar / !buyc / !comprar
♡ Compra uno en venta
✦ !wshop / !haremshop / !tiendawaifus
♡ Tiendita de waifus
✦ !removesale / !removerventa
♡ Quita tu venta
✦ !gachainfo / !ginfo / !infogacha
♡ Tu info y esperas de gacha
✦ !givechar / !givewaifu / !regalar
♡ Regala un personaje
✦ !giveallharem
♡ Regala todo tu harem
✦ !deletewaifu / !delchar / !delwaifu
♡ Borra un personaje
✦ !deletefav / !delfav
♡ Quita tu favorito
✦ !charinfo / !winfo / !waifuinfo
♡ Info de un personaje
✦ !favboard / !favtop
♡ Top de favoritos
✦ !delclaimmsg / !resetclaimmsg
♡ Resetea tu mensaje
✦ !atrapar / !catch / !usarticket
♡ Atrapa con ticket por ID
✦ !serie / !series / !catalogo / !personajes
♡ Lista de series y personajes
✦ !ascender / !ascension / !estrella
♡ ¡Hazlo más fuerte!
✦ !banner / !destacados
♡ Personajes destacados de la semana
✦ !buscarpj / !buscarpersonaje / !pj
♡ Busca un personaje
✦ !equipo / !team / !miequipo
♡ Tu equipito de batalla
✦ !gacha
♡ Mi sistema de gacha
✦ !gachadiag / !diagnosticogacha
♡ ¿Mi gacha está bien?
✦ !logros / !achievements
♡ Tus logros
✦ !misiones / !misionesgacha / !quests
♡ Tus misioncitas de gacha
✦ !pase / !pases / !reclamarpase
♡ Reclama tu pasecito
✦ !perfilgacha / !gachaperfil
♡ Tu perfil de coleccionista
✦ !poderes / !powers / !habilidades
♡ Poderes de un personaje
✦ !regalartodo / !regalarharem
♡ Regala toda tu colección
✦ !rwinfo / !gachacd / !cooldownsgacha
♡ Esperas de tiradas
✦ !mispokemon
♡ Tu Pokédex
✦ !pokecomida
♡ Tiendita de comida Pokémon
✦ !pokedar / !pokealimentar
♡ Dale de comer a tu Pokémon
✦ !pokefood / !pokecomprar
♡ Compra comidita Pokémon
✦ !pokemon
♡ ¡Genera un Pokémon!
✦ !pokemonpvp
♡ Pelea con tu Pokémon
✦ !poketop / !pokemontop
♡ Top de Pokémon
✦ !ticketpoke / !ticketpokemon
♡ Usa ticket Pokémon
✦ !brawlstars / !brawl
♡ ¡Genera un Brawler!
✦ !brawlstarspvp / !brawlpvp
♡ Pelea con tu Brawler
✦ !comprarcubitos / !cubitoscomprar
♡ Compra cubitos
✦ !cubitos / !cubitosdefuerza
♡ Tiendita de cubitos
✦ !drop
♡ Reclama tu Brawler
✦ !misbrawlers
♡ Tus Brawlers
✦ !subirbrawler
♡ Sube a tu Brawler
✦ !ticketbs / !ticketbrawl
♡ Ticket Brawler
✦ !adoptar
♡ Adopta tu gusanito
✦ !darorbe / !usarorbe
♡ Usa un orbe en tu Snake
✦ !missnakes / !misgusanitos
♡ Tus Snakes
✦ !orbe / !comprarorbe
♡ Compra orbes
✦ !orbes / !snakeorbes
♡ Tiendita de orbes
✦ !snake / !gusanito
♡ ¡Genera un gusanito!
✦ !ticketsnake
♡ Ticket Snake
✦ !clashcomprar
♡ Compra para Clash
✦ !clashmejorar
♡ Mejora tu carta
✦ !clashroyale / !cr
♡ ¡Genera una carta!
✦ !clashtienda
♡ Tiendita de Clash
✦ !desbloquear
♡ Reclama tu carta
✦ !miscartas
♡ Tus cartitas
✦ !ticketcr
♡ Ticket Clash
✦ !codcomprar
♡ Compra para COD
✦ !codmejorar
♡ Mejora tu ítem COD
✦ !codtienda
♡ Tiendita de COD
✦ !callofduty / !cod
♡ ¡Genera un ítem COD!
✦ !equipar
♡ Reclama tu ítem COD
✦ !miscod
♡ Tus ítems COD
✦ !ticketcod
♡ Ticket COD
✦ !criar
♡ Reclama tu dragón
✦ !dragon / !dragonmania
♡ ¡Genera un dragón!
✦ !dragoncomprar
♡ Compra comida de dragón
✦ !dragondar
♡ Alimenta a tu dragón
✦ !dragonfood
♡ Tiendita de dragones
✦ !misdragones
♡ Tus dragoncitos
✦ !ticketdragon
♡ Ticket Dragón`;

const SECTION_DESCARGAS = `🍡 Para bajar cositas - Descargas
✦ !pinterest / !pin / !pinsearch
♡ Busca en Pinterest
✦ !tiktoksearch / !ttsearch
♡ Busca en TikTok
✦ !ytsearch / !ytbuscar / !yts
♡ Busca en YouTube
✦ !facebook / !fb / !facebookdl
♡ Descarga de Facebook
✦ !instagram / !ig / !igdl
♡ Descarga de Instagram
✦ !play / !yta / !ytmp3 / !play2 / !ytv / !ytmp4
♡ Descarga de YouTube
✦ !tiktok / !tt / !tiktokdl
♡ Descarga de TikTok
✦ !tiktokmp3 / !ttmp3 / !tiktokaudio
♡ Audio de TikTok
✦ !twitter / !x / !xdl
♡ Descarga de X`;

const SECTION_STICKERS = `🍡 Para hacer stickers bonitos - Stickers
✦ !sticker / !s
♡ Haz tu sticker
✦ !sa / !saudio
♡ Sticker animado + su audio
✦ !setmeta / !setstickermeta
♡ Tu pack y autor
✦ !delmeta / !delstickermeta
♡ Borra tu pack
✦ !brat
♡ Sticker brat
✦ !bratv
♡ Brat animado
✦ !wm / !take
♡ Roba el pack de un sticker
✦ !emojimix / !mix
♡ Mezcla dos emojis
✦ !qc / !quote
♡ Sticker de cita
✦ !circle / !redondo
♡ Sticker redondito
✦ !setmeta / !meta
♡ Cambia pack y autor
✦ !smeme / !meme
♡ Sticker meme
✦ !spack / !stickers
♡ Paquetito de stickers
✦ !sprem / !premium
♡ Sticker premium
✦ !take / !robar
♡ Cambia pack y autor de otro
✦ !toimg / !aimagen / !tovideo
♡ Sticker a imagen`;

const SECTION_UTILIDADES = `🍡 Mis ayuditas - Utilidades
✦ !chatgpt / !ia
♡ Pregúntame lo que sea
✦ !getpic / !pfp
♡ Ve la fotito de alguien
✦ !hd / !enhance / !remini
♡ Te pongo tu foto en HD
✦ !toimg / !toimage
♡ Sticker a imagen
✦ !say / !decir
♡ Digo lo que me digas
✦ !rizz / !comorespondo
♡ Te ayudo a ligar
✦ !opener / !abridor
♡ Te ayudo a empezar una charla
✦ !practicar / !practice
♡ Practica ligar conmigo
✦ !guardar / !guardarfrase
♡ Guardo tu frasecita
✦ !biblioteca / !misfrases / !library
♡ Tus frases guardadas
✦ !clima / !weather
♡ ¿Cómo está el clíma?
✦ !traducir / !tr
♡ Te traduzco
✦ !calc / !calcular
♡ Calculo por ti
✦ !encuesta / !poll
♡ Hago una encuestita`;

const SECTION_SUBBOT = `🍡 Si quieres tu propio Yuki - Sub-Bot
✦ !serbot / !jadibot / !subbot / !code
♡ ¡Llévame contigo!
✦ !misubbot / !mivinculo / !mibot
♡ ¿Cómo está tu sub-bot?
✦ !desvincular / !unlink / !delsub
♡ Desvincula tu sub-bot
✦ !subbots / !listarbots
♡ Todos los sub-bots
✦ !bots / !sockets
♡ ¿Cuántos bots activos hay?
✦ !numdebug / !jiddebug
♡ Debug de tu número
✦ !join / !unir
♡ Úneme a un grupo con link
✦ !leave / !salir
♡ Me salgo del grupo
✦ !logout
♡ Cierro mi sesión
✦ !reload
♡ Reinicio mi conexión
✦ !self
♡ Me hago privada o pública
✦ !setbanner / !setbotbanner
♡ Cambia mi banner
✦ !setcurrency / !setbotcurrency
♡ Cambia mi monedita
✦ !seticon / !setboticon
♡ Cambia mi iconito
✦ !setname / !setbotname
♡ Cambia mi nombrecito
✦ !setprefix / !setbotprefix
♡ Cambia mi prefijo
✦ !setusername
♡ Cambia mi usuario
✦ !setstatus
♡ Cambia mi estado`;

const SECTION_GENERAL = `🍡 General
✦ !afk / !ausente
♡ Me dices que te vas
✦ !ping / !p
♡ ¿Estoy lenta?
✦ !yukimenu / !yukihelp
♡ Mi cuadernito
✦ !baileys
♡ Mi librería
✦ !info / !about / !infobot / !botinfo
♡ Info de mí
✦ !status / !estado
♡ ¿Cómo estoy?
✦ !suggest / !sug / !report
♡ Mándale un mensajito a mis dueños
✦ !pruebacolor
♡ Prueba mis colorcitos`;

const SECTION_OTROS_SECRETITOS = `🍡 Otros secretitos
✦ !autolearn / !autoaprendizaje
♡ Mi aprendizaje automático
✦ !cmdtoggle / !togglecmd
♡ Prende o apaga un comando
✦ !gitpull / !gitsync
♡ Actualiza mi código
✦ !botones / !btn
♡ Ejemplito de botones
✦ !setprimary / !botprincipal
♡ ¿Qué bot responde?
✦ !delprimary / !quitarprimary
♡ Quita el bot principal
✦ !resetsession / !fixsession
♡ Arreglo mi sesión
✦ !yukirefresh / !ykopt / !purgar
♡ Limpio cachés y quito el lag
✦ !revoke / !restablecer
♡ Restablezco el link del grupo
✦ !apistatus / !apis
♡ ¿Mis APIs están bien?
✦ !dlp / !ytdlp / !apidl
♡ Prueba de descarga
✦ !minar / !mine / !mina
♡ ¡Vamos a la mina!
✦ !minerales / !mochila / !inventario
♡ Tus mineralitos
✦ !venderminerales / !vendermin
♡ Vende tus minerales
✦ !suerte / !luck / !gachaluck
♡ ¿Tienes suerte hoy?
✦ !mistralstatus / !mistral
♡ ¿Mistral está bien?
✦ !iastatus / !apisia
♡ ¿Mis IAs están bien?
✦ !setpic / !setavatar
♡ Pon tu fotito
✦ !delpic / !delavatar
♡ Borra tu fotito`;

const SECTION_REACCIONES = `🍡 Para abrazarnos - Reacciones
✦ !cookie / !galleta
♡ Te doy una galletita
✦ !cuddle / !acurrucar
♡ Nos acurrucamos
✦ !feed / !alimentar
♡ Te doy de comer
✦ !handhold / !tomar-mano
♡ Te tomo de la manito
✦ !highfive / !chocar
♡ ¡Chócalas!
✦ !hug / !abrazar
♡ ¡Ven, te abrazo fuerte!
✦ !kiss / !besar
♡ ¿Te doy un besito?
✦ !love / !amor
♡ ¡Te quiero!
✦ !pat / !acariciar
♡ Te acaricio tu cabecita
✦ !peck / !piquito
♡ Un piquito
✦ !tea / !te / !té
♡ ¿Tomamos un tecito?
✦ !celebrate / !celebrar
♡ ¡Celebremos!
✦ !clap / !aplaudir
♡ ¡Bravo!
✦ !dance / !bailar
♡ ¡Bailemos!
✦ !happy / !feliz
♡ ¡Estoy feliz contigo!
✦ !jump / !saltar
♡ ¡Salto de alegría!
✦ !laugh / !reir
♡ ¡Jajaja!
✦ !nod / !asentir
♡ Sí, sí, tienes razón
✦ !smile / !sonreir
♡ Te sonrío
✦ !thumbsup / !aprobar
♡ ¡Aprobado!
✦ !wave / !saludar
♡ ¡Holaaa!
✦ !wink / !guiñar
♡ Te guiño el ojito
✦ !angry / !enojado
♡ ¡Estoy enojada!
✦ !cringe / !grima
♡ ¡Qué cringe!
✦ !cry / !llorar
♡ ¡No llores, ven!
✦ !dramatic / !drama
♡ ¡Qué drama!
✦ !facepalm / !decepcion
♡ ¡Ay, qué decepción!
✦ !pout / !pucheros
♡ Hago pucheritos
✦ !sad / !triste
♡ ¿Estás triste? Yo te abrazo
✦ !scared / !asustado
♡ ¡Tengo miedito!
✦ !scream / !gritar
♡ ¡Ahhh!
✦ !sigh / !suspirar
♡ Ay, suspiro por ti
✦ !bleh / !lengua
♡ Te saco la lengüita
✦ !blush / !sonrojar
♡ ¡Me sonrojas!
✦ !lurk / !acechar
♡ Te espío en silencio
✦ !shy / !timido
♡ ¡Me da penita!
✦ !smug / !engreido
♡ Cara de superioridad
✦ !stare / !mirar
♡ Te miro fijamente
✦ !surprised / !sorprendido
♡ ¡Sorprendida!
✦ !baka / !tonto
♡ ¡Baka!
✦ !bite / !morder
♡ ¡Te muerdo!
✦ !bonk / !golpe
♡ ¡Bonk!
✦ !kill / !matar
♡ ¡Te mato de broma!
✦ !killall / !matartodos
♡ ¡A todos!
✦ !lick / !lamer
♡ ¡Te lamo!
✦ !patear / !patada
♡ ¡Te pateo! ¡Mentira!
✦ !poke / !picar
♡ Te pico con el dedito
✦ !psycho / !psicopata
♡ Me hago la psicópata
✦ !punch / !puñetazo
♡ ¡Te pego!
✦ !push / !empujar
♡ Te empujo
✦ !shoot / !disparar
♡ ¡Pew pew!
✦ !slap / !bofetada
♡ ¡Cachetada!
✦ !step / !pisar
♡ Te piso
✦ !tickle / !cosquillas
♡ ¡Cosquillitas!
✦ !bored / !aburrido
♡ Estoy aburrida, ¿jugamos?
✦ !drunk / !borracho
♡ ¡Estoy borrachita!
✦ !eat / !comida
♡ ¡Ñam ñam!
✦ !heat / !calor
♡ ¡Qué calor!
✦ !nom / !comer
♡ ¡Ñam!
✦ !nope / !negar
♡ ¡No!
✦ !run / !correr
♡ ¡Me voy corriendo!
✦ !shrug / !encogerse
♡ No sé
✦ !sleep / !dormir
♡ Me voy a dormir, ¡buenas noches!
✦ !think / !pensar
♡ Déjame pensar en ti
✦ !yawn / !bostezar
♡ Tengo sueñito`;

const MENU_SECTIONS = [
    {
        id: 'perfil',
        label: 'perfil',
        aliases: ['perfil', 'conocerme', 'cuenta', 'matrimonio', 'boda'],
        content: SECTION_PERFIL
    },
    {
        id: 'random',
        label: 'random',
        aliases: ['random', 'reirnos', 'bromas', 'chistes', 'suerte'],
        content: SECTION_RANDOM
    },
    {
        id: 'dinamicas',
        label: 'dinamicas',
        aliases: ['dinamicas', 'dinamica', 'retos', 'reto', 'chat', 'ambiente', 'mood'],
        content: SECTION_DINAMICAS
    },
    {
        id: 'juegos_rapidos',
        label: 'juegos rapidos',
        aliases: ['juegos rapidos', 'juegos', 'rapidos', 'voto', 'adivina', 'pista'],
        content: SECTION_JUEGOS_RAPIDOS
    },
    {
        id: 'grupo',
        label: 'grupo',
        aliases: ['grupo', 'grupito', 'admin', 'moderacion', 'bienvenida', 'despedida'],
        content: SECTION_GRUPO
    },
    {
        id: 'economia',
        label: 'economia',
        aliases: ['economia', 'moneditas', 'monedas', 'banco', 'trabajos', 'tienda', 'negocios'],
        content: SECTION_ECONOMIA
    },
    {
        id: 'gacha',
        label: 'gacha',
        aliases: ['gacha', 'coleccion', 'tesoro', 'waifus', 'harem', 'pokemon', 'brawlstars', 'dragon'],
        content: SECTION_GACHA
    },
    {
        id: 'descargas',
        label: 'descargas',
        aliases: ['descargas', 'descargar', 'bajar', 'dl', 'youtube', 'tiktok', 'instagram'],
        content: SECTION_DESCARGAS
    },
    {
        id: 'stickers',
        label: 'stickers',
        aliases: ['stickers', 'sticker', 's', 'brat', 'emojimix', 'qc'],
        content: SECTION_STICKERS
    },
    {
        id: 'utilidades',
        label: 'utilidades',
        aliases: ['utilidades', 'ayuditas', 'util', 'ia', 'chatgpt', 'clima', 'traducir', 'calc'],
        content: SECTION_UTILIDADES
    },
    {
        id: 'subbot',
        label: 'subbot',
        aliases: ['subbot', 'sub-bot', 'sub bot', 'jadibot', 'serbot', 'propio yuki'],
        content: SECTION_SUBBOT
    },
    {
        id: 'general',
        label: 'general',
        aliases: ['general', 'info', 'ping', 'estado'],
        content: SECTION_GENERAL
    },
    {
        id: 'otros_secretitos',
        label: 'secretitos',
        aliases: ['secretitos', 'secretos', 'secreto', 'otros secretitos', 'otros', 'otro', 'minar', 'minerales'],
        content: SECTION_OTROS_SECRETITOS
    },
    {
        id: 'reacciones',
        label: 'reacciones',
        aliases: ['reacciones', 'reaccion', 'abrazarnos', 'abrazo', 'beso'],
        content: SECTION_REACCIONES
    }
];

function normalizeText(value = '') {
    return String(value || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function findMenuSection(query = '') {
    const clean = normalizeText(query);
    if (!clean) return null;

    for (const sec of MENU_SECTIONS) {
        const candidates = [sec.id, sec.label, ...(sec.aliases || [])].map(normalizeText);
        if (candidates.includes(clean)) return sec;
    }

    for (const sec of MENU_SECTIONS) {
        const candidates = [sec.id, sec.label, ...(sec.aliases || [])].map(normalizeText);
        if (candidates.some(c => c.includes(clean) || clean.includes(c))) return sec;
    }

    return null;
}

async function resolveActivePrefix(jid) {
    if (!jid || !jid.endsWith('@g.us') || !db) return '!';
    try {
        if (typeof db.getSafeGroup === 'function') {
            const group = await new Promise((resolve) => {
                db.getSafeGroup(jid, (err, row) => resolve(err ? null : row));
            });
            const p = String(group?.prefix || '').trim();
            if (p) return p;
        }
    } catch {}
    return '!';
}

function applyPrefixToSection(text, prefix = '!') {
    if (!prefix || prefix === '!') return text;
    return text.replace(/(^|[\s✦])!/g, `$1${prefix}`);
}

function formatSectionsHelpText(activePrefix = '!', invalidQuery = '') {
    const header = invalidQuery
        ? `🤔 No encontré la sección *"${invalidQuery}"*.\nAquí tienes las secciones existentes y sus variantes:`
        : `🌸 *Secciones disponibles en mi cuadernito:*`;

    const list = MENU_SECTIONS.map((s) => {
        const variants = Array.from(new Set([s.label, ...(s.aliases || [])])).join(', ');
        return `• *${s.label}* → _variantes:_ ${variants}`;
    }).join('\n');

    return `${header}\n\n${list}\n\n💡 Ejemplo: *${activePrefix}yukimenu secretitos*`;
}

async function sendOptionalPtv(sock, jid, m) {
    const videoPath = path.join(process.cwd(), 'media', 'PTV_update01.mp4');
    if (!fs.existsSync(videoPath)) {
        console.warn('⚠️ No se encontró el archivo media/PTV_update01.mp4 para el PTV');
        return;
    }
    const videoBuffer = await fs.promises.readFile(videoPath);
    await sock.sendMessage(jid, {
        video: videoBuffer,
        ptv: true
    }, { quoted: m });
}

module.exports = {
    name: 'yukimenu',
    aliases: ['yukihelp', 'yukiayuda', 'yukicommands'],
    category: 'general',
    description: 'Envía primero el PTV y muestra el menú completo, una sección directa o la ayuda de secciones.',
    getSectionsListText: (prefix = '!') => formatSectionsHelpText(prefix, ''),

    async execute(sock, m, args) {
        if (m.isProcessed) return;
        m.isProcessed = true;

        const jid = m.key.remoteJid;
        const mentionJid = m.key.participant || m.key.remoteJid;
        const userTag = mentionJid.split('@')[0];
        const query = Array.isArray(args) ? args.join(' ').trim() : '';
        const activePrefix = await resolveActivePrefix(jid);

        try {
            if (query) {
                const section = findMenuSection(query);

                if (!section) {
                    await sock.sendMessage(
                        jid,
                        { text: formatSectionsHelpText(activePrefix, query) },
                        { quoted: m }
                    );
                    return;
                }

                await sendOptionalPtv(sock, jid, m);
                const sectionText = `${applyPrefixToSection(section.content, activePrefix)}\n${CHANNELS_FOOTER}`;
                await sock.sendMessage(
                    jid,
                    { text: sectionText },
                    { quoted: m }
                );
                return;
            }

            const systemPanel = getSystemPanel(sock);

            const menuHeader = `🌸 ˚୨୧⋆｡˚ ⋆ ORIHIME INOUE ⋆ ˚｡⋆୨୧˚ 🌸
¿Holaaa? ¿Eres tú, @${userTag}? ¡Qué alegría verte!

Soy Orihime, y este es mi cuadernito de
comandos. Si te pierdes, dime y yo te ayudo,
¿sí? No me dejes solita, ¿vale?

✿ Hecha con amor por: InKra Studios
✿ Mi casita: Orihime Inoue
✿ Comandos: 362
${systemPanel}
✿ Patrocinamos con amor a: Duvalin 🌸

🍡 Mi canal oficial:
https://whatsapp.com/channel/0029Vb9AOpk9WtC12RHEEj0Y
🍡 Canal que patrocinamos con amor:
https://whatsapp.com/channel/0029Vb92LdaCnA7rdqUbdw38

━━━━━━━━━━ 🌸 ━━━━━━━━━━\n`;

            const menuBody = [
                SECTION_PERFIL,
                SECTION_RANDOM,
                SECTION_DINAMICAS,
                SECTION_JUEGOS_RAPIDOS,
                SECTION_GRUPO,
                SECTION_ECONOMIA,
                SECTION_GACHA,
                SECTION_DESCARGAS,
                SECTION_STICKERS,
                SECTION_UTILIDADES,
                SECTION_SUBBOT,
                SECTION_GENERAL,
                SECTION_OTROS_SECRETITOS,
                SECTION_REACCIONES
            ].join('\n\n') + `\n\n━━━━━━━━━━ 🌸 ━━━━━━━━━━
Gracias por estar aquí conmigo...
No te vayas, ¿sí? Te quiero mucho, de verdad.
- Orihime 🌸

🍡 Mi canal oficial:
https://whatsapp.com/channel/0029Vb9AOpk9WtC12RHEEj0Y
🍡 Canal que Orihime patrocina - Duvalin:
https://whatsapp.com/channel/0029Vb92LdaCnA7rdqUbdw38`;

            const fullMenuText = menuHeader + menuBody;

            await sendOptionalPtv(sock, jid, m);

            const imagePath = path.join(process.cwd(), 'media', 'banner.png');
            if (fs.existsSync(imagePath)) {
                const imageBuffer = await fs.promises.readFile(imagePath);
                await sock.sendMessage(jid, {
                    image: imageBuffer,
                    caption: fullMenuText,
                    mentions: [mentionJid]
                }, { quoted: m });
            } else {
                await sock.sendMessage(jid, { text: fullMenuText }, { quoted: m });
            }
        } catch (error) {
            console.error('Error en el comando menu:', error.message);
        }
    }
};
