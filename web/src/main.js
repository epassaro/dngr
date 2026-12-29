// DNGR (Dados y Generales), TEG in the browser: home screen, P2P room and game UI.

import { TegClient, STATUS } from './engine/client.js';
import { TegHost } from './engine/host.js';
import { hostRoom, joinGame, newRoomId } from './net/room.js';
import { chance, conquestChance } from './engine/odds.js';
import { victory } from './engine/victory.js';
import { Attention, Banner, BoardFx, dieHTML, Sound, Toasts } from './ui/fx.js';
import { startEditor } from './ui/editor.js';
import { BoardView, loadTheme, PLAYER_COLORS } from './ui/map.js';
import { saveGame, loadGame, lastGame, deleteGame } from './engine/save.js';
import { startPwa } from './pwa.js';

const $ = (sel) => document.querySelector(sel);
// Built modules and artwork live in public/, next to index.html.
const wasm = (name) => import(/* @vite-ignore */ new URL(`wasm/${name}.js`, document.baseURI).href).then((m) => m.default);
const asset = (path) => new URL(`assets/${path}`, document.baseURI).href.replace(/\/$/, '');

// Messages from the game engine come from TEG's own translations (teg/po).
const LANG = 'es';

// ---------------------------------------------------------------- routing --

const params = new URLSearchParams(location.hash.slice(1));
const roomId = params.get('sala');
const isHost = roomId && sessionStorage.getItem(`teg-host:${roomId}`) === '1';

$('#name').value = localStorage.getItem('teg-name') ?? '';
if (roomId && !isHost) {
  $('#home-create').hidden = true;
  $('#home-join').hidden = false;
}

function homeError(message) {
  $('#home-error').textContent = message;
  $('#home-error').hidden = false;
  for (const b of document.querySelectorAll('#home button')) b.disabled = false;
}

function playerName() {
  const name = $('#name').value.trim().replace(/[,;=:/\\"]/g, '');
  if (!name) {
    homeError('Elegí un nombre.');
    return null;
  }
  localStorage.setItem('teg-name', name);
  return name;
}

// Light / dark mode: the system's unless the player chooses (index.html
// applies the choice before the first paint).
const ICON_MOON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
const ICON_SUN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const isDark = () => (document.documentElement.dataset.theme
  ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
function showScheme() {
  const button = $('#scheme');
  // the icon shows what a click does
  button.innerHTML = isDark() ? ICON_SUN : ICON_MOON;
  button.title = isDark() ? 'Modo claro' : 'Modo oscuro';
  button.setAttribute('aria-label', button.title);
}
$('#scheme').onclick = () => {
  const next = isDark() ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('teg-color-scheme', next);
  showScheme();
};
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', showScheme);
showScheme();

// "Acerca de": from the home screen and from the top bar
const showAbout = () => {
  $('#about-version').textContent = __BUILD__;
  $('#about-dialog').showModal();
};
$('#about-home').onclick = showAbout;
$('#about').onclick = () => {
  $('#settings-menu').hidden = true;
  showAbout();
};

$('#create').onclick = async () => {
  const name = playerName();
  if (!name) return;
  $('#create').disabled = true;
  const id = roomId ?? newRoomId();
  sessionStorage.setItem(`teg-host:${id}`, '1');
  history.replaceState(null, '', `#sala=${id}`);
  try {
    await startAsHost(id, name);
  } catch (e) {
    console.error(e);
    homeError(`No se pudo crear la partida: ${e.message}`);
  }
};

$('#join').onclick = async () => {
  const name = playerName();
  if (!name) return;
  $('#join').disabled = true;
  $('#home-error').hidden = true;
  $('#join').textContent = 'Buscando al anfitrión…';
  try {
    await startAsGuest(roomId, name, $('#observer').checked);
  } catch (e) {
    console.error(e);
    $('#join').textContent = 'Unirme a la partida';
    homeError(e.message);
  }
};

// The host refreshing its page would end the game: keep it in the room.
if (isHost) {
  $('#create').textContent = 'Reabrir sala';
  $('#create-note').textContent = 'La partida anterior se perdió; con el mismo link tus invitados pueden volver a entrar para empezar otra.';
  loadGame(roomId).then((saved) => {
    if (!resumable(saved)) return;
    $('#create-note').textContent = 'La partida sigue desde el comienzo del turno en curso. Tus invitados vuelven a entrar con el mismo link.';
    $('#name').value = saved.hostName;
  });
}

/** A saved game this version can resume (it is the memory of the server module). */
const resumable = (saved) => Boolean(saved && saved.server === __SERVER__);

// The tab or the app was closed in the middle of a game this browser hosted
// (Android closes apps in the background): offer it on the home screen, also
// when the link of its room is opened. Not while another tab is hosting it.
async function offerSaved() {
  if (isHost) return; // reloaded: "Reabrir sala" does it
  const saved = await lastGame();
  if (!resumable(saved) || (roomId && saved.room !== roomId) || await isHosted(saved.room)) return;
  const minutes = Math.round((Date.now() - saved.savedAt) / 60000);
  const [n, unit] = minutes < 60 ? [minutes, 'minute'] : minutes < 1440 ? [Math.round(minutes / 60), 'hour'] : [Math.round(minutes / 1440), 'day'];
  const when = new Intl.RelativeTimeFormat(LANG, { numeric: 'auto' }).format(-n, unit);
  const rivals = new Intl.ListFormat(LANG).format(saved.rivals ?? []);
  $('#resume-note').textContent = `Ronda ${saved.round} · ${minutes < 1 ? 'recién' : when}${rivals && ` · con ${rivals}`}`;
  $('#resume').hidden = false;
  $('#resume-or').textContent = roomId ? 'o entrá como invitado' : 'o creá otra';
  $('#resume-or').hidden = false;
  $('#create-note').textContent = 'La partida guardada se pierde al empezar la nueva.';
  $('#resume').onclick = async () => {
    $('#resume').disabled = true;
    sessionStorage.setItem(`teg-host:${saved.room}`, '1');
    history.replaceState(null, '', `#sala=${saved.room}`);
    try {
      await startAsHost(saved.room, saved.hostName, { resume: true });
    } catch (e) {
      console.error(e);
      homeError(`No se pudo continuar la partida: ${e.message}`);
    }
  };
}
offerSaved();

// Without a connection: the robots run here, but nobody can be reached.
function showOffline() {
  $('#home-offline').hidden = navigator.onLine;
  $('#home-offline').textContent = roomId && !isHost
    ? '📴 Sin conexión: para unirte a esta partida necesitás internet.'
    : '📴 Sin conexión: podés jugar contra robots.';
}
addEventListener('online', showOffline);
addEventListener('offline', showOffline);
showOffline();

startPwa({
  installButtons: [$('#install'), $('#install-menu')],
  // only on the home screen, before creating or joining, and not over a saved
  // game: it could not be resumed with another version
  canUpdate: async () => {
    if (isHost && resumable(await loadGame(roomId))) return false;
    if ($('#home').hidden || $('#create').disabled || $('#join').disabled || $('#resume').disabled) return false;
    localStorage.setItem('teg-name', $('#name').value.trim()); // kept over the reload
    return true;
  },
});

// ------------------------------------------------------------- networking --

// One tab hosts a room: it holds a lock, which the browser frees when the tab
// goes away, however it does.
const hostLock = (id) => `teg-host:${id}`;
const isHosted = async (id) => Boolean((await navigator.locks?.query())?.held.some((l) => l.name === hostLock(id)));
let heldRoom = null;
async function holdRoom(id) {
  if (!navigator.locks || heldRoom === id) return;
  const got = await new Promise((resolve) => {
    navigator.locks.request(hostLock(id), { ifAvailable: true }, (lock) => {
      resolve(Boolean(lock));
      return lock ? new Promise(() => {}) : undefined; // held while the page lives
    });
  });
  if (!got) throw new Error('ya está abierta en otra pestaña.');
  heldRoom = id;
}

async function startAsHost(id, name, { resume: resuming = isHost } = {}) {
  await holdRoom(id);
  const [createTegServer, createTegRobot, createTegClient] = await Promise.all(
    ['teg-server', 'teg-robot', 'teg-client'].map(wasm),
  );
  // A reloaded host resumes its saved game, if there is one.
  const saved = resuming ? await loadGame(id) : null;
  const resume = resumable(saved) ? saved : null;
  if (resume) name = resume.hostName;
  let client = null;
  const options = {
    log: console.debug,
    lang: LANG,
    robotDelayMs: () => Number(localStorage.getItem('teg-robot-speed') ?? 1400),
    // at the start of every phase; null when the game is over
    onSave: (save) => {
      if (!save) {
        deleteGame();
        return;
      }
      const s = client?.snapshot();
      const me = s?.players.find((p) => p.numjug === s.numjug);
      saveGame(id, {
        ...save,
        server: __SERVER__,
        hostName: me?.name ?? name,
        odds: roomSettings.odds,
        // told when it is offered on the home screen
        round: save.round ?? Math.max(1, s?.roundNumber ?? 1),
        rivals: s?.players.filter((p) => p.numjug !== s.numjug).map((p) => p.name) ?? [],
      });
    },
  };
  const factories = { createTegServer, createTegRobot };
  const host = resume ? await TegHost.restore(factories, options, resume) : await TegHost.create(factories, options);
  client = await TegClient.create(createTegClient, { log: console.debug, lang: LANG });

  const net = hostRoom(id, {
    onPeer: (peerId, send) => host.connect({ send, close: () => net.drop(peerId) }),
  });
  hostNet = net;
  if (resume) setRoomSettings({ odds: Boolean(resume.odds) });

  // The host's own player talks to the server through an in-page pipe.
  const link = host.connect({ send: (t) => client.receive(t), close: () => client.hangup() });
  await showGame(client, { host: true });
  client.connect({ send: (t) => link.receive(t) }, name);
  if (resume) {
    host.resumeRobots();
    log('Partida retomada desde el comienzo del turno en curso. Tus invitados vuelven a entrar con el mismo link.', 'system');
  }

  addEventListener('beforeunload', confirmUnload);
  // the link right in the message, copied with a click, and in the lobby
  const url = `${location.origin}${location.pathname}#sala=${id}`;
  $('#invite-url').value = url;
  $('#invite-url').onfocus = (e) => e.target.select();
  $('#invite-copy').onclick = async () => {
    await navigator.clipboard.writeText(url);
    $('#invite-copy').textContent = '✓ Copiado';
    $('#step-invite').classList.add('done');
    setTimeout(() => { $('#invite-copy').textContent = '🔗 Copiar'; }, 2000);
  };
  const li = log('Partida creada. Compartí el link para que se unan: ', 'system');
  const a = document.createElement('a');
  a.href = url;
  a.textContent = url;
  a.className = 'invite';
  a.title = 'Clic para copiar';
  a.onclick = async (e) => {
    e.preventDefault();
    await navigator.clipboard.writeText(url);
    a.dataset.copied = '¡Copiado!';
    setTimeout(() => { delete a.dataset.copied; }, 2000);
  };
  li.append(a);
}

async function startAsGuest(id, name, observer) {
  const createTegClient = await wasm('teg-client');
  const client = await TegClient.create(createTegClient, { log: console.debug, lang: LANG });
  const link = await joinGame(id);
  link.onReceive((t) => client.receive(t));
  link.onSettings((settings) => setRoomSettings(settings));
  // Say goodbye right away when the tab closes: otherwise the host only
  // notices seconds later, and coming back with the same name would fail.
  addEventListener('pagehide', () => link.leave());
  link.onHostLost(() => {
    log('El anfitrión cerró la partida.', 'error');
    client.hangup();
    // a clear notice: the game is over for everyone
    const dialog = $('#host-lost-dialog');
    dialog.onclose = () => {
      if (dialog.returnValue === 'home') location.href = location.pathname;
    };
    dialog.returnValue = '';
    if (!dialog.open) dialog.showModal();
  });
  await showGame(client, { host: false });
  const send = { send: (t) => link.send(t) };
  client.connect(send, name, { observer });

  // Joined too late as a player: offer to watch instead, on the same link.
  client.addEventListener('gui', (e) => {
    if (e.name !== 'gameInProgress') return;
    const dialog = $('#started-dialog');
    dialog.onclose = () => {
      if (dialog.returnValue === 'observe') client.connect(send, name, { observer: true });
      else if (dialog.returnValue === 'retry') client.connect(send, name);
      else location.href = location.pathname;
    };
    dialog.returnValue = '';
    dialog.showModal();
  });
}

// ------------------------------------------------------------------- game --

/** The host's page asks before closing (the room would close). */
const confirmUnload = (e) => e.preventDefault();
let hosting = false;

// Dialogs with class on-map are centered on the map, not the window.
function trackMap() {
  const map = $('#map');
  const update = () => {
    const r = map.getBoundingClientRect();
    if (!r.width) return;
    const root = document.documentElement.style;
    root.setProperty('--map-top', `${r.top}px`);
    root.setProperty('--map-left', `${r.left}px`);
    root.setProperty('--map-right', `${innerWidth - r.right}px`);
    root.setProperty('--map-bottom', `${innerHeight - r.bottom}px`);
  };
  new ResizeObserver(update).observe(map);
  addEventListener('resize', update);
  update();
}
trackMap();

let client;
let board;
let snap;
let colorChoices = null;
let selectedCards = new Set();
let winnerNum = -1;
/** Room settings outside the TEG protocol, chosen by the host when the game starts. */
let roomSettings = { odds: false };
/** The host's room, to tell the guests its settings. */
let hostNet = null;
/** The big notice on the map, after the mission dialog if it is open. */
function showBanner(...args) {
  const dialog = $('#mission-dialog');
  if (dialog.open) dialog.addEventListener('close', () => banner.show(...args), { once: true });
  else banner.show(...args);
}
/** Players who surrendered in the game in course (a white flag by their name). */
const surrendered = new Set();
/** Players eliminated in the game in course (a skull by their name). */
const eliminated = new Set();
/** The mission dialog was shown in this game. */
let missionTold = false;
/** Countries conquered in my current turn (a card needs at least one). */
let conquestsThisTurn = 0;
/** The board as it was when the game ended; shown until the next game starts. */
let finalBoard = null;
let showMission = () => {};
let everConnected = false;
let sound;
let toasts;
let fx;
let banner;
const attention = new Attention(document.title);
/** Owner and armies of each country at the previous render, to animate changes. */
let previous = null;

const PHASES = {
  [STATUS.DISCONNECTED]: 'Desconectado',
  [STATUS.CONNECTED]: 'Elegí un color',
  [STATUS.ENABLED]: 'Esperando que empiece la partida',
  [STATUS.START]: 'Empezando…',
  [STATUS.PLACE1]: 'Colocá tus ejércitos iniciales',
  [STATUS.POSTPLACE1]: 'Esperando a los demás',
  [STATUS.PLACE2]: 'Colocá tus ejércitos iniciales',
  [STATUS.POSTPLACE2]: 'Esperando a los demás',
  [STATUS.IDLE]: 'Esperando tu turno',
  [STATUS.PLACE_CONTINENTS]: 'Colocá tus ejércitos',
  [STATUS.EXCHANGE]: 'Canje de tarjetas',
  [STATUS.POSTPLACE_CONTINENTS]: 'Esperando a los demás',
  [STATUS.TURN_START]: 'Tu turno',
  [STATUS.ATTACK]: 'Tu turno: atacá',
  [STATUS.MOVE]: 'Mové ejércitos al país conquistado',
  [STATUS.REGROUP]: 'Reagrupá tus ejércitos',
  [STATUS.CARD]: 'Ya pediste tarjeta',
  [STATUS.TURN_END]: 'Fin del turno',
  [STATUS.GAMEOVER]: 'Partida terminada',
};

const TOUCH = matchMedia('(pointer: coarse)').matches;

// Secret mission toggle: an eye, crossed out when the mission is hidden.
const EYE = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
const ICON_EYE = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${EYE}</svg>`;
const ICON_EYE_OFF = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g opacity=".5">${EYE}</g><path d="M3 21L21 3"/></svg>`;

// Sound toggle: plain sound waves, crossed out when muted (drawn in the text colour).
const WAVES = '<path d="M5 12h.01M9 8.5a5 5 0 0 1 0 7M13 5.5a9 9 0 0 1 0 13M17 2.5a13 13 0 0 1 0 19"/>';
const ICON_SOUND_ON = `<svg viewBox="0 0 22 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${WAVES}</svg>`;
const BELL = '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>';
const ICON_BELL_ON = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${BELL}</svg>`;
const ICON_BELL_OFF = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g opacity=".45">${BELL}</g><path d="M3 21L21 3"/></svg>`;
const ICON_SOUND_OFF = `<svg viewBox="0 0 22 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><g opacity=".45">${WAVES}</g><path d="M3 21L19 3"/></svg>`;
const placing = (s) => [STATUS.PLACE1, STATUS.PLACE2, STATUS.PLACE_CONTINENTS].includes(s);
const attacking = (s) => [STATUS.ATTACK, STATUS.TURN_START, STATUS.MOVE].includes(s);
/** In my turn after placing: the +2 of cards can be claimed. */
const claiming = (s) => [STATUS.ATTACK, STATUS.MOVE, STATUS.REGROUP, STATUS.CARD].includes(s);
/** Some cards chosen, all of them +2 (a country of mine, not used yet). */
const claimable = (mine) => selectedCards.size > 0
  && [...selectedCards].every((id) => mine.some((c) => c.id === id && c.owner === snap.numjug && !c.card.used));

async function showGame(c, { host }) {
  client = c;
  hosting = host;
  // the lobby steps that only the host does
  for (const el of document.querySelectorAll('.host-only')) el.hidden = !host;
  $('#lobby-wait').hidden = host;
  $('#home').hidden = true;
  $('#game').hidden = false;

  board = new BoardView($('#map'));
  sound = new Sound();
  toasts = new Toasts($('#map'));
  fx = new BoardFx(board);
  fx.withOdds = roomSettings.odds;
  banner = new Banner($('#map'));
  const mute = $('#mute');
  const showMute = () => {
    mute.innerHTML = sound.muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
    mute.title = sound.muted ? 'Activar sonido' : 'Silenciar';
    mute.setAttribute('aria-label', mute.title);
    mute.classList.toggle('off', sound.muted);
  };
  showMute();
  mute.onclick = () => { sound.setMuted(!sound.muted); showMute(); };
  board.setNames(client.snapshot().countries.map((c) => c.name));
  const stored = localStorage.getItem('teg-theme');
  const theme = ['ilustrado', 'm2', 'teg_classic'].includes(stored) ? stored : 'ilustrado';
  $('#theme').value = theme;
  await setTheme(theme);
  $('#theme').onchange = () => setTheme($('#theme').value);

  // a click outside every country lets go of the chosen one and the combat popup
  board.addEventListener('empty', clearSelection);
  $('#map').addEventListener('click', (e) => {
    if (board.dragged || board.stage.contains(e.target)) return; // a pan, or the board's own click
    if (e.target.closest('button, .combat, .toast, .lobby-overlay, .banner')) return;
    clearSelection();
  });
  // Placing armies changes the state without any event from the engine: redraw.
  board.addEventListener('country', (e) => {
    const now = client.snapshot();
    // after a conquest, first how many armies go there: the popup asks and
    // stays until answered
    if (fx.moving) {
      toasts.show('Primero elegí cuántos ejércitos movés.', { kind: 'bad', ms: 2500 });
      return;
    }
    // continent armies must go to their continent: do not let them be spent elsewhere
    if (e.primary && placing(now.status) && now.countries[e.country]?.owner === now.numjug) {
      const blocked = continentBlock(now, e.country);
      if (blocked) {
        toasts.show(blocked, { kind: 'bad', ms: 3000 });
        fx.shake?.(e.country);
        return;
      }
    }
    if (repeatPair) {
      // choosing another attack: the popup's offer is over
      repeatPair = null;
      fx.closeCombat();
    }
    // an attack is not made at once: the popup shows both sides and asks
    // (a mistaken tap on a phone costs nothing)
    if (pendingAttack) {
      pendingAttack = null;
      fx.closeCombat();
    }
    const src = now.attack.src;
    if (e.primary && src >= 0 && attacking(now.status) && now.whosTurn === now.numjug
      && now.countries[e.country]?.owner !== now.numjug && client.adjacency()[src]?.includes(e.country)) {
      offerAttack(src, e.country);
      scheduleRender();
      return;
    }
    // with an attack source chosen, another country of mine becomes the new source
    // (the engine would take it as the target and refuse it)
    if (e.primary && now.attack.src >= 0 && e.country !== now.attack.src
      && now.countries[e.country]?.owner === now.numjug) client.resetAttack();
    const before = now.placing.total;
    client.clickCountry(e.country, e.primary);
    const after = client.snapshot().placing.total;
    if (after > before) sound.place(after);
    else if (after < before) sound.unplace();
    scheduleRender();
  });
  board.addEventListener('enter', (e) => client.hoverCountry(e.country, true));
  board.addEventListener('leave', (e) => client.hoverCountry(e.country, false));

  client.addEventListener('gui', onGui);
  wireButtons();
  // Only the host runs the robots, so only the host chooses their pace;
  // it can be changed in the middle of a game too.
  $('#robot-speed-label').hidden = !host;
  $('#robot-speed').value = localStorage.getItem('teg-robot-speed') ?? '1400';
  if ($('#robot-speed').selectedIndex < 0) $('#robot-speed').value = '1400'; // stored value not offered
  $('#robot-speed').onchange = () => localStorage.setItem('teg-robot-speed', $('#robot-speed').value);
  // Handle for the end-to-end tests (web/test/e2e.mjs); only in development.
  if (import.meta.env.DEV) window.__teg = { client, board, host, fx };
  scheduleRender();
}

async function setTheme(name) {
  localStorage.setItem('teg-theme', name);
  board.themeAssets = await loadTheme(asset(`themes/${name}`));
  await board.setTheme(board.themeAssets);
  scheduleRender();
}

const countryName = (id) => board?.countryName(id) ?? `#${id}`;
const playerByNum = (n) => snap?.players.find((p) => p.numjug === n);
const nameOf = (n) => playerByNum(n)?.name ?? `jugador ${n}`;

// Events after which the player list (totals, robots) may be stale.
const STATUS_EVENTS = new Set(['enabled', 'country', 'start', 'turn', 'lost', 'surrender', 'winner', 'card', 'exchange', 'placeArmies']);
let statusTimer = null;
function refreshStatusSoon() {
  if (statusTimer) return;
  statusTimer = setTimeout(() => {
    statusTimer = null;
    client.requestStatus();
  }, 400);
}

// Engine message levels (common/common.h)
const M_ERR = 8;
let lastError = { text: '', at: 0 };

/** Engine messages go to the detailed log; only a few reach the main one. */
function engineText({ text, level }) {
  const s = client.snapshot().status;
  // in the lobby (who joins, colours) they are shown anyway: no hidden copy
  if (level === M_ERR || s >= STATUS.START) detail(text, level === M_ERR ? 'error' : 'info');
  if (level === M_ERR) {
    // the same refusal again and again (clicking on) is shown once
    const now = Date.now();
    if (text !== lastError.text || now - lastError.at > 3000) toasts.show(escape(text.trim()), { kind: 'bad', ms: 2500 });
    lastError = { text, at: now };
  } else if (s < STATUS.START) {
    // in the lobby: who joins, colours (player numbers start at 0: not shown)
    log(text.replace(/^Jugador \d+: /, ''), 'info');
  }
}

function onGui(e) {
  const a = e.args;
  if (STATUS_EVENTS.has(e.name)) refreshStatusSoon();
  switch (e.name) {
    case 'text':
      engineText(a);
      break;
    case 'chat': {
      // robot chatter is kept too, shown only if the player asks (options menu)
      const li = log(a.text, 'chat', a.name, playerByNum(a.numjug)?.color);
      if (playerByNum(a.numjug)?.human === false) li.classList.add('robot');
      break;
    }
    case 'connected':
      colorChoices = a.freeColors;
      break;
    case 'start':
      showMission(false);
      missionTold = false;
      surrendered.clear();
      eliminated.clear();
      colorChoices = null;
      winnerNum = -1;
      finalBoard = null;
      log('¡Empezó la partida!', 'system');
      // the rules come in the same server line, right after the start
      setTimeout(() => {
        if (client.snapshot().quickMode) log('Modo rápido: el defensor tira como máximo 2 dados.', 'system');
      });
      if (client.snapshot().withSecretMission) client.requestMission();
      break;
    case 'mission':
      $('#mission').textContent = client.missionText();
      $('#mission-panel').hidden = false;
      // told once when the game starts; then it stays hidden in the panel
      if (!missionTold) {
        missionTold = true;
        $('#mission-dialog-text').textContent = `${client.missionText()}.`;
        // the banner (place your armies) waits until the mission is read
        const pending = banner.hide();
        $('#mission-dialog').showModal();
        $('#mission-dialog').addEventListener('close', () => {
          if (pending) banner.show(...pending);
        }, { once: true });
      }
      break;
    case 'turn': {
      const mine = a.numjug === client.snapshot().numjug;
      if (mine) conquestsThisTurn = 0;
      if (mine) {
        showBanner('¡Tu turno!', 'Atacá, reagrupá o terminá el turno');
        sound.myTurn();
        attention.call('¡Tu turno!');
      } else {
        toasts.show(`Turno de ${who(a.numjug)}`, { ms: 2200 });
      }
      break;
    }
    case 'placeArmies': {
      // continent bonuses must go inside each continent: say so
      const conts = client.snapshot().placing.continents;
      const sub = conts.length
        ? `Al menos ${conts.map((c) => `${c.required} en ${escape(c.name)}`).join(', ')}`
        : 'Tocá tus países para sumar';
      showBanner(`Colocá ${a.count} ejércitos`, sub, 3200);
      sound.myTurn();
      attention.call(`Colocá ${a.count} ejércitos`);
      break;
    }
    case 'attack':
      fx.fighting(a.src, a.dst);
      break;
    case 'dice':
      showCombat();
      break;
    case 'serverError':
      if (a.token === 'tarjeta') {
        toasts.show(`🃏 ${cardRefusal() ?? 'No podés pedir tarjeta ahora.'}`, { kind: 'bad', ms: 5000 });
      }
      break;
    case 'moveAfterConquest':
      // the conquest already moved one army (a.max is how many more can
      // go): ask for the total, from 1, and send the rest
      if (a.max <= 0) break;
      {
        const move = (n) => { if (n > 1) client.moveAfterConquest(a.src, a.dst, n - 1); };
        // in the combat popup, right under the dice; a dialog if it is gone
        if (!fx.conquestMove({ min: 1, max: a.max + 1, onMove: move })) {
          askCount(`Conquistaste ${countryName(a.dst)}. ¿Cuántos ejércitos pasás desde ${countryName(a.src)}?`,
            1, a.max + 1, move, 1);
        }
      }
      break;
    case 'regroup':
      askCount(`¿Cuántos ejércitos pasás de ${countryName(a.src)} a ${countryName(a.dst)}?`,
        1, a.max, (n) => client.regroup(a.src, a.dst, n));
      break;
    case 'card':
      toasts.show(`🃏 Recibiste la tarjeta de <b>${escape(countryName(a.country))}</b>.`, { kind: 'me' });
      sound.chime();
      fx.blink(a.country);
      break;
    case 'exchange':
      toasts.show(`🃏 Canjeaste 3 tarjetas por <b>${a.armies} ejércitos</b>.`, { kind: 'me' });
      sound.chime();
      break;
    case 'lost':
      eliminated.add(a.numjug);
      log(`${nameOf(a.numjug)} perdió.`, 'system');
      toasts.show(`☠️ ${who(a.numjug)} quedó eliminado.`, { kind: 'bad', ms: 5000 });
      break;
    case 'surrender':
      surrendered.add(a.numjug);
      log(`${nameOf(a.numjug)} se rindió.`, 'system');
      break;
    case 'winner': {
      const s = client.snapshot();
      const mine = a.numjug === s.numjug;
      winnerNum = a.numjug;
      const how = victory(s, a.numjug, isOut);
      finalBoard = s;
      $('#winner-title').textContent = mine ? '¡Ganaste!' : `Ganó ${nameOf(a.numjug)}`;
      $('#winner-text').textContent = {
        world: mine ? 'Conquistaste el mundo.' : 'Conquistó el mundo.',
        last: mine ? 'No quedó nadie más en la partida.' : 'No quedó ningún rival en la partida.',
        mission: `Misión cumplida: ${client.missionText(a.mission)}.`,
      }[how];
      log(a.numjug === s.numjug ? '¡Ganaste la partida!' : `${nameOf(a.numjug)} ganó la partida.`, 'system');
      $('#winner-dialog').showModal();
      $('#winner-dialog').addEventListener('close', scheduleRender, { once: true });
      break;
    }
    case 'disconnect':
      log('Desconectado de la partida.', 'error');
      break;
    default:
      break;
  }
  scheduleRender();
}

const escape = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A player's name in their colour, for toasts. */
function who(numjug) {
  const p = playerByNum(numjug);
  const color = PLAYER_COLORS[p?.color]?.fill ?? '#888';
  return `<b class="pl" style="--c:${color}">${escape(p?.name ?? `jugador ${numjug}`)}</b>`;
}

function showCombat() {
  const s = client.snapshot();
  const d = s.dice;
  const side = (country) => {
    const owner = playerByNum(s.countries[country]?.owner);
    return { country: countryName(country), color: PLAYER_COLORS[owner?.color]?.fill ?? '#888' };
  };
  fx.fighting(d.src, d.dst);
  const mine = s.countries[d.src]?.owner === s.numjug && s.whosTurn === s.numjug;
  repeatPair = mine ? { src: d.src, dst: d.dst } : null;
  const result = fx.combat({
    src: d.src, dst: d.dst, srcDice: d.srcDice, dstDice: d.dstDice,
    attacker: side(d.src), defender: side(d.dst),
    onRepeat: mine ? repeatAttack : null,
  });
  sound.dice();
  if (!result) return;
  // from the listener's side: good if my side lost less
  const iAttack = s.countries[d.src]?.owner === s.numjug;
  const iDefend = s.countries[d.dst]?.owner === s.numjug;
  if (iAttack) sound.outcome(result.defLost >= result.attLost);
  else if (iDefend) sound.outcome(result.attLost > result.defLost);
}

/** Applies the room settings here and, on the host, sends them to the guests. */
function setRoomSettings(settings) {
  roomSettings = { odds: Boolean(settings.odds) };
  if (fx) fx.withOdds = roomSettings.odds;
  hostNet?.setSettings(roomSettings);
}

/** The attack the popup offers before it is made: { src, dst }, or null. */
let pendingAttack = null;

/**
 * The chance of conquering \p dst from \p src, attacking until one side cannot
 * go on; null without the odds option, or with fog of war hiding the armies.
 */
function attackOdds(s, src, dst) {
  const attackers = s.countries[src]?.armies;
  const defenders = s.countries[dst]?.armies;
  if (!roomSettings.odds || !(attackers > 0) || !(defenders > 0)) return null;
  const p = conquestChance(attackers, defenders, s.quickMode ? 2 : 3);
  return {
    attacker: { text: chance(p), title: `Chance de conquistar ${countryName(dst)} atacando hasta el final` },
    defender: { text: chance(1 - p), title: `Chance de que ${countryName(dst)} resista` },
  };
}

function offerAttack(src, dst) {
  const s = client.snapshot();
  const side = (country) => {
    const owner = playerByNum(s.countries[country]?.owner);
    return {
      country: countryName(country),
      color: PLAYER_COLORS[owner?.color]?.fill ?? '#888',
    };
  };
  // the dice each side will roll: the attacker up to 3 and leaving one behind,
  // the defender up to 3 (2 in quick mode)
  const armies = (c) => s.countries[c]?.armies ?? 1;
  const attacker = { ...side(src), dice: Math.max(1, Math.min(3, armies(src) - 1)) };
  const defender = { ...side(dst), dice: Math.max(1, Math.min(s.quickMode ? 2 : 3, armies(dst))) };
  pendingAttack = { src, dst };
  fx.preview({
    src, dst, attacker, defender, odds: attackOdds(s, src, dst),
    onAttack: () => {
      pendingAttack = null;
      client.clickCountry(dst); // the engine attacks: the result replaces the popup
      scheduleRender();
    },
  });
}

/** The attack the combat popup offers to repeat, while it still can be. */
let repeatPair = null;

/** Lets go of the country an attack or a regroup starts from, and of the combat popup. */
function clearSelection() {
  if (fx.moving) return; // the armies to move after a conquest are chosen first
  const s = client.snapshot();
  repeatPair = null;
  pendingAttack = null;
  fx.closeCombat();
  if (s.attack.src >= 0) client.resetAttack();
  // the engine lets go of a regroup source when it is clicked again
  else if (s.status === STATUS.REGROUP && s.regroup.src >= 0 && s.regroup.dst < 0) client.clickCountry(s.regroup.src);
  scheduleRender();
}

function canRepeat(s, pair = repeatPair) {
  if (!pair || s.status !== STATUS.ATTACK || s.whosTurn !== s.numjug) return false;
  const src = s.countries[pair.src];
  const dst = s.countries[pair.dst];
  return src?.owner === s.numjug && src.armies > 1 && dst && dst.owner !== s.numjug;
}

function repeatAttack() {
  if (canRepeat(client.snapshot())) client.repeatAttack();
  else fx.closeCombat();
}

/** Animate what changed on the board since the previous render. */
function animateChanges(s) {
  const now = s.countries.map((c) => ({ owner: c.owner, armies: c.armies }));
  const before = previous;
  previous = now;
  if (!before || s.status < STATUS.START) return;
  const changedOwners = now.filter((c, i) => c.owner !== before[i].owner && before[i].owner >= 0 && c.owner >= 0);
  // a whole new map (start, reconnection): no fireworks
  if (changedOwners.length > 6) return;
  now.forEach((c, i) => {
    const was = before[i];
    if (was.owner >= 0 && c.owner >= 0 && c.owner !== was.owner) {
      fx.flash(i);
      const name = escape(countryName(i));
      if (c.owner === s.numjug) {
        conquestsThisTurn++;
        toasts.show(`🚩 ¡Conquistaste <b>${name}</b>!`, { kind: 'good' });
      }
      else if (was.owner === s.numjug) toasts.show(`${who(c.owner)} te conquistó <b>${name}</b>.`, { kind: 'bad' });
      else toasts.show(`${who(c.owner)} conquistó <b>${name}</b>.`);
      sound.conquest(c.owner === s.numjug);
    } else if (c.armies !== was.armies && c.armies >= 0 && was.armies >= 0) {
      fx.bump(i, c.armies - was.armies);
    }
  });
}

// ------------------------------------------------------------- rendering --

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

function render() {
  if (!client) return;
  snap = client.snapshot();
  const s = snap.status;
  const myTurn = snap.whosTurn === snap.numjug;

  // after a game the server resets the map: keep showing how it ended
  const shown = finalBoard && s < STATUS.START ? finalBoard : snap;
  board.render(shown);
  if (repeatPair && !canRepeat(snap)) {
    // the dice stay a moment, with how it ended
    const won = snap.countries[repeatPair.dst]?.owner === snap.numjug;
    const lost = snap.countries[repeatPair.src]?.armies <= 1;
    fx.endRepeat(won ? 'won' : lost ? 'lost' : null);
    repeatPair = null;
  }
  // the chance of going on, once the losses of the last roll are on the board
  if (repeatPair) fx.setOdds(attackOdds(snap, repeatPair.src, repeatPair.dst));
  // the turn moved on without an answer: the armies stay as the conquest left
  // them (the popup would hold the next turn until answered)
  if (fx.moving && s !== STATUS.MOVE) fx.closeCombat();
  // the offered attack goes away with its source (deselected, turn over)
  if (pendingAttack && (snap.attack.src !== pendingAttack.src || !attacking(s) || !myTurn)) {
    pendingAttack = null;
    fx.closeCombat();
  }
  board.mark('target', (c) => pendingAttack && c.id === pendingAttack.dst, shown);
  // where the continent armies still have to go
  const owedIds = placing(s) ? new Set(owedContinents(snap).map((c) => c.id)) : new Set();
  board.mark('needs', (c) => c.owner === snap.numjug && owedIds.has(c.continent), shown);
  animateChanges(shown);

  // Phase line
  if (s !== STATUS.DISCONNECTED) everConnected = true;
  let phase = s === STATUS.DISCONNECTED && !everConnected ? 'Conectando…' : PHASES[s] ?? '';
  if (finalBoard && s < STATUS.START) phase = `Partida terminada · Ganó ${nameOf(winnerNum)}`;
  else if (snap.observer) phase = 'Observando';
  else if ((s === STATUS.IDLE || s === STATUS.START || s === STATUS.POSTPLACE1 || s === STATUS.POSTPLACE2
    || s === STATUS.POSTPLACE_CONTINENTS) && snap.whosTurn >= 0 && !myTurn) phase = `Turno de ${nameOf(snap.whosTurn)}`;
  if (snap.roundNumber > 0) phase = `Ronda ${snap.roundNumber} · ${phase}`;
  $('#phase').textContent = phase;

  renderPlayers(myTurn);

  // Lobby
  const inLobby = s === STATUS.CONNECTED || s === STATUS.ENABLED;
  // the options of the next game wait until the winner notice is closed
  $('#lobby').hidden = !inLobby || snap.observer || $('#winner-dialog').open;
  if (inLobby) renderLobby(s);

  // Actions
  $('#actions').hidden = inLobby || snap.observer || s === STATUS.DISCONNECTED;
  const show = (id, visible) => { $(id).hidden = !visible; };
  show('#send-armies', placing(s));
  $('#send-armies').disabled = !placementComplete();
  show('#regroup', s === STATUS.ATTACK || s === STATUS.MOVE);
  show('#get-card', s === STATUS.ATTACK || s === STATUS.REGROUP || s === STATUS.MOVE);
  // known in advance: nothing conquered this turn, or the hand is full
  const refusal = cardRefusal();
  const certain = refusal && !refusal.startsWith('Después');
  $('#get-card').disabled = Boolean(certain);
  $('#get-card').title = certain ? refusal : '';
  show('#end-turn', attacking(s) || s === STATUS.REGROUP || s === STATUS.CARD);
  const outOfGame = outReason(snap.players.find((p) => p.numjug === snap.numjug));
  const h = outOfGame === 'surrender' ? 'Te rendiste. Podés seguir mirando la partida.'
    : outOfGame === 'lost' ? 'Quedaste eliminado. Podés seguir mirando la partida.' : hint(s);
  if (typeof h === 'string') $('#hint').textContent = h;
  else $('#hint').replaceChildren(...h);
  show('#surrender', s >= STATUS.START && s !== STATUS.GAMEOVER && !outOfGame);
  // hide the row when neither button is there
  $('.end-row').hidden = $('#end-turn').hidden && $('#surrender').hidden;

  // the mission belongs to the game in course only
  if (s < STATUS.START || s === STATUS.GAMEOVER) $('#mission-panel').hidden = true;

  renderCards(s);
}

// The client throws away the whole placement if it is sent incomplete, so
// only allow sending a valid one.
function placementComplete() {
  const p = snap.placing;
  return p.total === p.wanted && p.continents.every((c) => c.placed >= c.required);
}

/** Why a card cannot be asked for now, as far as this client knows, or null. */
function cardRefusal() {
  const cards = snap.countries.filter((c) => c.card.owner === snap.numjug).length;
  if (cards >= 5) return 'Ya tenés 5 tarjetas, el máximo. Canjeá antes de pedir otra.';
  if (conquestsThisTurn === 0) return 'Para pedir tarjeta tenés que conquistar al menos un país en este turno.';
  if (conquestsThisTurn === 1) return 'Después del tercer canje hace falta conquistar 2 países por turno para pedir tarjeta.';
  return null;
}

/** Continent armies still owed: [{ id, name, missing }] for continents not yet covered. */
function owedContinents(s) {
  return s.placing.continents
    .filter((c) => c.placed < c.required)
    .map((c) => ({ id: c.id, name: c.name, missing: c.required - c.placed }));
}

/**
 * Why adding one army to \p country would leave the continent armies short,
 * or null if it is fine (the engine only checks this when sending).
 */
function continentBlock(s, country) {
  const owed = owedContinents(s);
  if (!owed.length) return null;
  const left = s.placing.wanted - s.placing.total;
  const continent = s.countries[country].continent;
  const stillOwed = owed.reduce((n, c) => n + (c.id === continent ? c.missing - 1 : c.missing), 0);
  if (left - 1 >= stillOwed) return null;
  const where = owed.map((c) => `${c.missing} en ${c.name}`).join(', ');
  return left === 1 ? `El que queda es para ${owed[0].name}.` : `Los ${left} que quedan son para tus continentes: ${where}.`;
}

/** An element with a class and text, for the placing hint. */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * The placing hint: how many armies are left and where they go (a line for
 * the free ones and one per continent owed, crossed out when done), then
 * how to place them. Returns nodes.
 */
function placingHint() {
  const { wanted, total, continents } = snap.placing;
  const left = wanted - total;
  const [add, remove] = TOUCH ? ['Tocá', 'mantené apretado'] : ['Clic', 'clic derecho'];
  const plural = (n) => (n === 1 ? 'ejército' : 'ejércitos');
  // a colon only when the list follows
  const nodes = [el('p', 'hint-title', `Te quedan ${left} ${plural(left)}${continents.length ? ':' : ''}`)];
  if (continents.length) {
    // armies beyond what each continent needs count as free ones
    const required = continents.reduce((n, c) => n + c.required, 0);
    const placedOnContinents = continents.reduce((n, c) => n + Math.min(c.placed, c.required), 0);
    const freeTotal = wanted - required;
    const freeLeft = freeTotal - (total - placedOnContinents);
    const ul = el('ul', 'hint-list');
    if (freeTotal > 0) {
      const li = el('li', freeLeft <= 0 ? 'done' : '', freeLeft > 0 ? `${freeLeft} donde quieras` : `${freeTotal} donde quieras`);
      ul.append(li);
    }
    for (const c of continents) {
      const missing = c.required - c.placed;
      const li = el('li', missing <= 0 ? 'done' : left <= 0 ? 'short' : '');
      li.append(`${missing > 0 ? missing : c.required} en `, el('span', 'continent', c.name));
      if (missing > 0 && left <= 0) li.append(': quitá de otro país y ponelos ahí');
      ul.append(li);
    }
    nodes.push(ul);
  }
  nodes.push(el('p', 'hint-how', `${add} en tus países para sumar · ${remove} para quitar`));
  return nodes;
}

function hint(s) {
  if (placing(s)) return placingHint();
  switch (s) {
    case STATUS.ATTACK:
    case STATUS.TURN_START:
      // no buttons for this: after each attack the selection clears by itself,
      // and a second click on the source country deselects it
      return snap.attack.src >= 0
        ? `Atacás desde ${countryName(snap.attack.src)}: clic en un país vecino enemigo.`
        : 'Clic en uno de tus países (con 2 o más ejércitos) y después en un país vecino enemigo.';
    case STATUS.MOVE:
      return 'Podés seguir atacando, reagrupar o terminar el turno.';
    case STATUS.REGROUP:
      return 'Clic en el país de origen y después en el de destino (deben ser vecinos y tuyos).';
    case STATUS.CARD:
      return 'Terminá el turno cuando quieras.';
    case STATUS.IDLE:
      return 'Esperá tu turno.';
    default:
      return '';
  }
}

/**
 * Players in turn order. The server plays them in the order of its list
 * (the order they reach us), cyclically, and each round starts with the
 * player after the one that opened the previous round.
 */
function turnOrder() {
  // those out of the game (surrendered, eliminated) play no more: at the end, without a number
  const out = snap.players.filter(isOut);
  const list = snap.players.filter((p) => !out.includes(p));
  const start = list.findIndex((p) => p.numjug === snap.whoStartedRound);
  if (!gameOn() || start < 0) return { order: [...list, ...out], played: new Set(), out };
  const order = [...list.slice(start), ...list.slice(0, start), ...out];
  // those before the current player already had their turn this round
  const current = order.findIndex((p) => p.numjug === snap.whosTurn);
  const played = new Set(current > 0 ? order.slice(0, current).map((p) => p.numjug) : []);
  return { order, played, out };
}

/**
 * A game is being played: someone is in it (my own status is game over once
 * I surrendered or was eliminated).
 */
const gameOn = () => snap.status >= STATUS.START || snap.players.some((p) => p.status >= STATUS.START);

/**
 * Why \p p left the game in course: 'surrender', 'lost' or null. Known from
 * the server's notices; after a reload, guessed from the board: whoever
 * surrendered keeps their countries, whoever was eliminated has none.
 */
function outReason(p) {
  if (!p || p.numjug === winnerNum) return null;
  if (surrendered.has(p.numjug)) return 'surrender';
  if (eliminated.has(p.numjug)) return 'lost';
  if (p.status === STATUS.GAMEOVER && gameOn() && !finalBoard) return p.countries === 0 ? 'lost' : 'surrender';
  return null;
}
const isOut = (p) => Boolean(outReason(p));

function renderPlayers(myTurn) {
  const ul = $('#players');
  const { order, played, out } = turnOrder();
  const inGame = gameOn() && snap.roundNumber > 0;
  ul.classList.toggle('in-game', inGame);
  ul.replaceChildren(...order.map((p, i) => {
    const li = document.createElement('li');
    const color = PLAYER_COLORS[p.color];
    const turn = p.numjug === snap.whosTurn;
    li.classList.toggle('turn', turn);
    const gone = out.includes(p);
    li.classList.toggle('played', inGame && played.has(p.numjug));
    if (inGame) {
      li.title = gone ? 'Fuera de la partida' : turn ? 'Está jugando'
        : played.has(p.numjug) ? 'Ya jugó en esta ronda' : 'Todavía no jugó en esta ronda';
    }
    li.classList.toggle('me', p.numjug === snap.numjug);
    li.classList.toggle('winner', p.numjug === winnerNum);
    li.classList.toggle('out', gone);
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = color?.fill ?? '#bbb';
    // position in the round, or ▶ for the one playing
    if (inGame && !gone) dot.textContent = turn ? '▶' : String(i + 1);
    const name = document.createElement('span');
    name.className = 'pname';
    name.textContent = `${p.numjug === winnerNum ? '🏆 ' : ''}${p.name}${p.human ? '' : ' 🤖'}${p.numjug === snap.numjug ? ' (vos)' : ''}`;
    // why a player is out of the game, at the end of the name
    const why = outReason(p);
    if (why === 'surrender') name.append(' ', Object.assign(document.createElement('span'), { className: 'why-out', textContent: '🏳️', title: 'Se rindió' }));
    else if (why === 'lost') name.append(' ', Object.assign(document.createElement('span'), { className: 'why-out', textContent: '☠️', title: 'Quedó eliminado' }));
    const stats = document.createElement('span');
    stats.className = 'stats';
    if (p.countries >= 0) stats.textContent = `${p.countries} países · ${p.armies} ej. · ${p.cards} tarj.`;
    li.append(dot, name, stats);
    return li;
  }));
}

/** The lobby card: each step is marked done as the player goes. */
function renderLobby(s) {
  const me = playerByNum(snap.numjug);
  const colorChosen = s === STATUS.ENABLED && me;
  $('#step-color').classList.toggle('done', Boolean(colorChosen));
  $('#my-color').hidden = !colorChosen;
  if (colorChosen) {
    const c = PLAYER_COLORS[me.color];
    $('#my-color').innerHTML = `<span class="dot" style="background:${c?.fill}"></span> ${c?.name ?? ''}`;
  }
  renderColors();

  // the next steps need a colour first
  for (const id of ['#step-robots', '#step-options', '#step-start']) $(id).classList.toggle('locked', !colorChosen);
  const robots = snap.players.filter((p) => !p.human).length;
  $('#robot-count').textContent = robots ? `${robots} robot${robots > 1 ? 's' : ''} en la sala` : '';
  $('#step-robots').classList.toggle('done', robots > 0);
  $('#add-robot').disabled = !colorChosen || snap.players.length >= 6;
  const ready = snap.players.filter((p) => p.status >= STATUS.ENABLED).length;
  $('#start').disabled = !colorChosen || ready < 2;
  $('#start-note').textContent = ready < 2 ? 'Hacen falta al menos 2 jugadores (pueden ser robots).' : `${ready} jugadores listos.`;

  // With 2 or 3 players each starts with 17 to 25 countries, too close to the
  // 30 of the common mission: off (and greyed) until there are 4. The host's
  // choice comes back when the fourth player joins.
  const common = $('#opt-common');
  const fewForCommon = ready < 4;
  if (fewForCommon && !common.disabled) {
    common.dataset.wanted = String(common.checked);
    common.checked = false;
    common.disabled = true;
  } else if (!fewForCommon && common.disabled) {
    common.disabled = false;
    common.checked = common.dataset.wanted !== 'false';
  }
  $('#common-few').hidden = !fewForCommon;

  $('#lobby-players').replaceChildren(...snap.players.map((p) => {
    const li = document.createElement('li');
    const c = PLAYER_COLORS[p.color];
    li.innerHTML = `<span class="dot" style="background:${c?.fill ?? 'transparent'}; border-style:${c ? 'solid' : 'dashed'}"></span>`;
    li.append(document.createTextNode(`${p.name}${p.human ? '' : ' 🤖'}${p.numjug === snap.numjug ? ' (vos)' : ''}`));
    if (!c) li.append(Object.assign(document.createElement('span'), { className: 'step-note choosing', textContent: '— eligiendo color…' }));
    return li;
  }));
}

function renderColors() {
  const box = $('#colors');
  if (!colorChoices || snap.status !== STATUS.CONNECTED) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.replaceChildren(...PLAYER_COLORS.map((c, i) => {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.style.background = c.fill;
    b.title = c.name;
    b.disabled = !colorChoices[i];
    b.onclick = () => client.chooseColor(i);
    return b;
  }));
}

// Card kinds of the engine (common/tarjeta.h) and how they are shown.
const CARD_KINDS = {
  1: { icon: '⛵', name: 'galeón' },
  4: { icon: '💥', name: 'cañón' },
  8: { icon: '🪂', name: 'globo' },
  16: { icon: '⭐', name: 'comodín' },
};

const CARD_RULE = $('#card-rule').textContent;

/** Three cards can be exchanged when all equal or all different; jokers match anything. */
function tradeable(kinds) {
  if (kinds.length !== 3) return false;
  const plain = kinds.filter((k) => k !== 16);
  if (plain.length < 3) return true;
  const distinct = new Set(plain).size;
  return distinct === 1 || distinct === 3;
}

// Card buttons are kept between renders (keyed by country), otherwise a
// double click would land on a different element than its first click.
const cardButtons = new Map();

function renderCards(s) {
  // only during a game (after a disconnection numjug is -1, like unowned cards)
  const playing = snap.numjug >= 0 && s >= STATUS.START && s !== STATUS.GAMEOVER;
  const mine = playing ? snap.countries.filter((c) => c.card.owner === snap.numjug) : [];
  $('#cards-panel').hidden = mine.length === 0;
  for (const id of [...selectedCards]) if (!mine.some((c) => c.id === id)) selectedCards.delete(id);

  const wanted = new Set(mine.map((c) => c.id));
  for (const [id, b] of cardButtons) {
    if (!wanted.has(id)) {
      b.remove();
      cardButtons.delete(id);
    }
  }
  for (const c of mine) {
    let b = cardButtons.get(c.id);
    if (!b) {
      b = document.createElement('button');
      b.className = 'tcard';
      b.dataset.country = String(c.id);
      b.innerHTML = '<span class="icon"></span><span class="cname"></span><span class="bonus">+2</span>';
      b.onclick = () => {
        fx.blink(c.id);
        if (selectedCards.has(c.id)) selectedCards.delete(c.id);
        else if (selectedCards.size < 3) selectedCards.add(c.id);
        scheduleRender();
      };
      cardButtons.set(c.id, b);
      $('#cards').append(b);
    }
    const kind = CARD_KINDS[c.card.kind] ?? { icon: '?', name: '' };
    b.dataset.kind = String(c.card.kind);
    b.querySelector('.icon').textContent = kind.icon;
    b.querySelector('.cname').textContent = countryName(c.id);
    // a card of a country of mine gives 2 armies there, once
    const bonus = c.owner === snap.numjug && !c.card.used;
    b.querySelector('.bonus').hidden = !bonus;
    b.classList.toggle('picked', selectedCards.has(c.id));
    b.classList.toggle('used', c.card.used);
    b.title = `${countryName(c.id)}: ${kind.name}.`
      + (bonus ? ' Da 2 ejércitos en este país, una vez.' : '')
      + ' Clic para elegirla.';
  }
  const picked = mine.filter((c) => selectedCards.has(c.id)).map((c) => c.card.kind);
  // The button only shows when the chosen cards can be exchanged. After
  // placing: the +2 of the chosen cards, which ends the turn (the rules give
  // them "at the end of the turn"), without a word.
  const ready = claiming(s) ? claimable(mine) : placing(s) && tradeable(picked);
  $('#exchange').textContent = claiming(s) ? `🪖 Reclamar +${2 * selectedCards.size}` : '🪙 Canjear';
  $('#exchange').hidden = !ready;
  $('#exchange').disabled = !ready;
  // three chosen and no button: the line below the cards says why
  const why = ready || picked.length !== 3 ? ''
    : !tradeable(picked) ? 'Esas no se pueden canjear: tienen que ser 3 iguales o 3 distintas.'
      : 'Se canjea al colocar ejércitos, al principio de tu turno.';
  $('#card-rule').textContent = why || CARD_RULE;
  $('#card-rule').classList.toggle('why', Boolean(why));
}

// --------------------------------------------------------------- controls --

function wireButtons() {
  $('#add-robot').onclick = () => client.addRobot();
  $('#start').onclick = () => {
    client.setGameOptions({
      secretMission: $('#opt-mission').checked,
      commonMission: $('#opt-common').checked && !$('#opt-common').disabled,
      fogOfWar: $('#opt-fog').checked,
      quickMode: $('#opt-quick').checked,
    });
    // only now, never during the game
    setRoomSettings({ odds: $('#opt-odds').checked });
    client.start();
  };
  $('#send-armies').onclick = () => client.sendArmies();
  $('#regroup').onclick = () => client.startRegroup();
  $('#get-card').onclick = () => client.getCard();
  $('#end-turn').onclick = () => client.endTurn();
  // the secret mission starts hidden in every game (someone looking, a
  // shared screen); one click shows it
  showMission = (visible) => {
    $('#mission').hidden = !visible;
    $('#mission-toggle').title = visible ? 'Ocultar la misión' : 'Mostrar la misión';
    $('#mission-toggle').innerHTML = visible ? ICON_EYE : ICON_EYE_OFF;
  };
  showMission(false);
  $('#mission-toggle').onclick = () => showMission($('#mission').hidden);
  // the room link, to invite someone at any time (the address has it)
  $('#copy-link').onclick = async () => {
    await navigator.clipboard.writeText(location.href);
    $('#step-invite').classList.add('done');
    toasts.show('🔗 Link de la sala copiado', { ms: 2000 });
  };
  $('#leave').onclick = async () => {
    const playing = snap && snap.status >= STATUS.START && snap.status !== STATUS.GAMEOVER && snap.numjug >= 0;
    const question = hosting
      ? {
        title: '¿Cerrar la sala?',
        text: `Si salís, la sala se cierra para todos.${playing ? ' Podés retomar la partida con "Reabrir sala" desde el mismo link.' : ''}`,
      }
      : playing ? {
        title: '¿Salir de la partida?',
        text: 'Podés volver a entrar con el mismo link y el mismo nombre.',
      } : null;
    if (question && !await ask({ ...question, yes: 'Salir', no: 'Quedarme' })) return;
    removeEventListener('beforeunload', confirmUnload);
    location.href = location.pathname;
  };
  $('#surrender').onclick = async () => {
    if (await ask({
      title: '¿Rendirte?',
      yes: 'Rendirse',
      no: 'Seguir jugando',
      danger: true,
    })) client.surrender();
  };
  $('#exchange').onclick = () => {
    if (claiming(snap.status)) {
      const mine = snap.countries.filter((c) => c.card.owner === snap.numjug);
      if (!claimable(mine)) return;
      for (const id of selectedCards) client.cardArmies(id);
      selectedCards.clear();
      client.endTurn();
      return;
    }
    const [a, b, c] = selectedCards;
    if (client.exchange(a, b, c)) selectedCards.clear();
  };
  // options menu (gear): things that can change during a game
  const menu = $('#settings-menu');
  const toggleMenu = (open = menu.hidden) => {
    menu.hidden = !open;
    $('#settings').setAttribute('aria-expanded', String(open));
  };
  $('#settings').onclick = (e) => {
    e.stopPropagation();
    toggleMenu();
  };
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target)) toggleMenu(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) toggleMenu(false);
  });

  // optional browser notification when it is my turn and the tab is hidden
  const notify = $('#notify');
  const showNotify = () => {
    const on = attention.enabled;
    notify.innerHTML = on ? ICON_BELL_ON : ICON_BELL_OFF;
    notify.title = on ? 'No avisarme cuando me toque' : 'Avisarme cuando me toque, si estoy en otra pestaña';
    notify.setAttribute('aria-label', notify.title);
    notify.classList.toggle('off', !on);
  };
  if (!('Notification' in window)) notify.hidden = true;
  showNotify();
  notify.onclick = async () => {
    const on = await attention.enable(!attention.enabled);
    showNotify();
    if (!on && Notification.permission === 'denied') {
      toasts.show('El navegador tiene bloqueadas las notificaciones de esta página.', { kind: 'bad' });
    }
  };
  // what the chat shows besides people: robot chatter, game messages
  for (const [box, key, cls] of [['#robot-chat', 'teg-robot-chat', 'show-robots'], ['#engine-chat', 'teg-engine-chat', 'show-engine']]) {
    const apply = () => {
      $('#log').classList.toggle(cls, $(box).checked);
      $('#log').scrollTop = $('#log').scrollHeight;
    };
    $(box).checked = localStorage.getItem(key) === '1';
    $(box).onchange = () => {
      localStorage.setItem(key, $(box).checked ? '1' : '0');
      apply();
    };
    apply();
  }
  $('#chat-form').onsubmit = (e) => {
    e.preventDefault();
    const text = $('#chat').value.trim();
    if (text) client.chat(text);
    $('#chat').value = '';
  };
  for (const b of document.querySelectorAll('#game button')) {
    b.addEventListener('click', scheduleRender);
  }
}

function askCount(text, min, max, done, initial = max) {
  const dialog = $('#count-dialog');
  let value = initial;
  const show = () => {
    $('#count-value').textContent = String(value);
    $('#count-minus').disabled = value <= min;
    $('#count-plus').disabled = value >= max;
  };
  const step = (d) => { value = Math.min(max, Math.max(min, value + d)); show(); };
  $('#count-text').textContent = text;
  $('#count-minus').onclick = () => step(-1);
  $('#count-plus').onclick = () => step(1);
  dialog.onkeydown = (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === '-') { step(-1); e.preventDefault(); }
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === '+') { step(1); e.preventDefault(); }
  };
  show();
  dialog.onclose = () => {
    if (dialog.returnValue === 'ok') done(value);
    scheduleRender();
  };
  dialog.returnValue = '';
  dialog.showModal();
}

/** A message of the game engine: kept in the chat, shown only if the player asks (options menu). */
function detail(text, kind = 'info') {
  const li = log(text, kind);
  li.classList.add('engine');
}

function log(text, kind = 'info', who = null, color = null) {
  const ol = $('#log');
  const li = document.createElement('li');
  li.className = kind;
  if (who) {
    const b = document.createElement('b');
    b.textContent = `${who}: `;
    if (color != null && PLAYER_COLORS[color]) b.style.color = PLAYER_COLORS[color].fill;
    li.append(b);
  }
  li.append(document.createTextNode(text.trim() + (text.endsWith(' ') ? ' ' : '')));
  ol.append(li);
  while (ol.children.length > 2000) ol.firstChild.remove();
  ol.scrollTop = ol.scrollHeight;
  return li;
}

// ------------------------------------------------------------ map editor --

// ?editar: only the map, to place army counters and names by hand (see
// ui/editor.js); no game is started.
if (new URLSearchParams(location.search).has('editar')) {
  const createTegClient = await wasm('teg-client');
  const c = await TegClient.create(createTegClient, { lang: LANG }); // for the country names
  await showGame(c, { host: false });
  $('#game').classList.add('editor-mode');
  startEditor(board, (text) => toasts.show(text, { kind: 'good' }));
}

/**
 * Asks a yes/no question in a dialog of the game (not the browser's
 * confirm(): it looks like the game and cannot be turned off by the browser).
 * Resolves true only for the yes button; Escape or the no button give false.
 */
function ask({ title, text = '', yes, no, danger = false }) {
  const dialog = $('#ask-dialog');
  $('#ask-title').textContent = title;
  $('#ask-text').textContent = text;
  $('#ask-text').hidden = !text;
  $('#ask-yes').textContent = yes;
  $('#ask-no').textContent = no;
  $('#ask-yes').classList.toggle('danger-fill', danger);
  $('#ask-yes').classList.toggle('primary', !danger);
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true });
  });
}
