// Şato Gizemi – online ekranlar: giriş/kayıt, online menü, lobi.
import * as online from './online.js';
import { ONLINE_READY } from './config.js';
import { SUSPECTS, SUSPECT_COLOR } from './data.js';
import { t, name, num, currentLang } from './i18n.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let ctx = null;                 // { show, enterGame, toast }
let lobbyId = null, unwatch = null;
let createOpts = { mode: 'live', time: 60 };
let botLevel = 'medium';
let pendingEmail = '';

const TIMES = { live: [30, 60, 90], async: [6 * 3600, 24 * 3600, 48 * 3600] };
const timeLabel = s => s < 3600 ? t('hub.sec', { n: num(s) }) : t('hub.hours', { n: num(s / 3600) });

export function initOnline(c) {
  ctx = c;
  $('#setup-online').onclick = openOnline;
  document.querySelectorAll('.paper-screen .back').forEach(b => b.onclick = () => ctx.show('setup'));
  bindAuth();
  bindHub();
  bindLobby();
}

export async function openOnline() {
  if (!ONLINE_READY()) { ctx.toast(t('online.notReady')); return; }
  try {
    const user = await online.currentUser();
    if (user) return showHub();
  } catch (err) { return ctx.toast(err.message); }
  ctx.show('auth');
}

// ---------- Giriş / kayıt ----------
function bindAuth() {
  const msg = m => { $('#auth-msg').textContent = m || ''; };
  $('#auth-form').onsubmit = async e => {
    e.preventDefault(); msg();
    try { await online.signIn($('#auth-email').value.trim(), $('#auth-pass').value); showHub(); }
    catch (err) { msg(err.message); }
  };
  $('#auth-register').onclick = async () => {
    msg();
    const email = $('#auth-email').value.trim(), pass = $('#auth-pass').value;
    if (!email || pass.length < 6) return msg(t('auth.needEmail'));
    try {
      await online.signUp(email, pass, currentLang());
      pendingEmail = email;
      $('#auth-form').hidden = true; $('#verify-form').hidden = false;
    } catch (err) { msg(err.message); }
  };
  $('#verify-form').onsubmit = async e => {
    e.preventDefault(); msg();
    try { await online.verifyCode(pendingEmail, $('#verify-code').value.trim()); showHub(); }
    catch (err) { msg(err.message); }
  };
  $('#auth-forgot').onclick = async () => {
    const email = $('#auth-email').value.trim();
    if (!email) return msg(t('auth.needEmail'));
    try { await online.resetPassword(email); msg(t('auth.resetSent')); } catch (err) { msg(err.message); }
  };
}

// ---------- Online menü ----------
function bindHub() {
  const msg = m => { $('#hub-msg').textContent = m || ''; };
  $('#hub-nick-save').onclick = async () => {
    try { await online.setNickname($('#hub-nick').value); msg(t('hub.saved')); } catch (err) { msg(err.message); }
  };
  $('#hub-mode').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    createOpts.mode = b.dataset.v; createOpts.time = TIMES[createOpts.mode][1]; renderCreate();
  };
  $('#hub-time').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    createOpts.time = Number(b.dataset.v); renderCreate();
  };
  $('#hub-create').onclick = async () => {
    try {
      if (!(await online.myProfile()).nickname) return msg(t('hub.needNick'));
      const g = await online.createGame(createOpts.mode, createOpts.time, 's_red');
      showLobby(g.id);
    } catch (err) { msg(err.message); }
  };
  $('#hub-join').onclick = async () => {
    try {
      if (!(await online.myProfile()).nickname) return msg(t('hub.needNick'));
      const g = await online.joinGame($('#hub-code').value, SUSPECTS[0]);
      g.status === 'lobby' ? showLobby(g.id) : ctx.enterGame(g.id);
    } catch (err) { msg(err.message); }
  };
  $('#hub-games').onclick = e => {
    const li = e.target.closest('li[data-id]'); if (!li) return;
    li.dataset.status === 'lobby' ? showLobby(li.dataset.id) : ctx.enterGame(li.dataset.id);
  };
  $('#hub-friend-add').onclick = async () => {
    try { await online.addFriend($('#hub-friend').value); msg(t('hub.friendAdded')); renderBoard(); } catch (err) { msg(err.message); }
  };
  $('#hub-push').onclick = async () => {
    try { msg((await online.enablePush()) ? t('hub.notifyOn') : t('hub.notifyFail')); } catch { msg(t('hub.notifyFail')); }
  };
  $('#hub-logout').onclick = async () => { await online.signOut(); ctx.show('setup'); };
}

function renderCreate() {
  $('#hub-mode').innerHTML = ['live', 'async'].map(m =>
    `<button data-v="${m}" class="${createOpts.mode === m ? 'on' : ''}">${t('hub.' + m)}</button>`).join('');
  $('#hub-time').innerHTML = TIMES[createOpts.mode].map(s =>
    `<button data-v="${s}" class="${createOpts.time === s ? 'on' : ''}">${timeLabel(s)}</button>`).join('');
}

async function renderBoard() {
  try {
    const rows = await online.leaderboard();
    $('#hub-board').innerHTML = `<tr><th></th><th class="num">${t('hub.points')}</th><th class="num">${t('hub.wins')}</th><th class="num">${t('hub.played')}</th></tr>` +
      rows.map(r => `<tr><td>${esc(r.nickname || '—')}</td><td class="num">${num(r.total_points)}</td><td class="num">${num(r.games_won)}</td><td class="num">${num(r.games_played)}</td></tr>`).join('');
  } catch {}
}

export async function showHub() {
  stopWatch();
  ctx.show('hub');
  renderCreate();
  try {
    const prof = await online.myProfile();
    $('#hub-nick').value = prof.nickname || '';
    $('#hub-friendcode').textContent = t('hub.friendCode', { code: prof.friend_code });
    if (prof.lang !== currentLang()) online.setLang(currentLang());
    const games = await online.myGames();
    $('#hub-games').innerHTML = games.length ? games.map(g => `
      <li data-id="${esc(g.id)}" data-status="${esc(g.status)}" class="${g.my_turn ? 'turn' : ''}">
        <span><b>${esc(g.code)}</b> · ${t('hub.' + g.mode)} · ${t('hub.players', { n: num(g.players) })}</span>
        <span>${g.my_turn ? t('hub.yourTurn') : t(g.status === 'lobby' ? 'hub.lobby' : 'hub.playing')}</span>
      </li>`).join('') : `<li>${t('hub.noGames')}</li>`;
    renderBoard();
  } catch (err) { $('#hub-msg').textContent = err.message; }
}

// ---------- Lobi ----------
function bindLobby() {
  const msg = m => { $('#lobby-msg').textContent = m || ''; };
  $('#lobby-copy').onclick = async () => {
    try { await navigator.clipboard.writeText($('#lobby-code').textContent); ctx.toast(t('lobby.copied')); } catch {}
  };
  $('#lobby-chars').onclick = async e => {
    const b = e.target.closest('[data-s]'); if (!b || b.disabled) return;
    try { await online.chooseSuspect(lobbyId, b.dataset.s); renderLobby(); } catch (err) { msg(err.message); }
  };
  $('#lobby-botlevel').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    botLevel = b.dataset.l; renderBotLevel();
  };
  $('#lobby-addbot').onclick = async () => {
    try {
      const players = await online.lobbyPlayers(lobbyId);
      const free = SUSPECTS.find(s => !players.some(p => p.suspect === s));
      if (!free) return;
      const bots = players.filter(p => p.is_bot).map(p => ({ suspect: p.suspect, level: p.bot_level }));
      await online.setBots(lobbyId, [...bots, { suspect: free, level: botLevel }]);
      renderLobby();
    } catch (err) { msg(err.message); }
  };
  $('#lobby-players').onclick = async e => {
    const b = e.target.closest('[data-remove]'); if (!b) return;
    const players = await online.lobbyPlayers(lobbyId);
    const bots = players.filter(p => p.is_bot && p.suspect !== b.dataset.remove).map(p => ({ suspect: p.suspect, level: p.bot_level }));
    try { await online.setBots(lobbyId, bots); renderLobby(); } catch (err) { msg(err.message); }
  };
  $('#lobby-start').onclick = async () => {
    msg();
    try { await online.action(lobbyId, 'start'); } catch (err) { msg(err.message); }
  };
  $('#lobby-leave').onclick = async () => {
    try { await online.leaveGame(lobbyId); } catch {}
    showHub();
  };
}

function renderBotLevel() {
  $('#lobby-botlevel').innerHTML = ['easy', 'medium', 'hard'].map(l =>
    `<button data-l="${l}" class="${botLevel === l ? 'on' : ''}">${t('setup.' + l)}</button>`).join('');
}

export async function showLobby(gameId) {
  stopWatch();
  lobbyId = gameId;
  ctx.show('lobby');
  renderBotLevel();
  await renderLobby();
  unwatch = await online.watchGame(gameId, {
    onGame: g => { if (g.status === 'playing') { stopWatch(); ctx.enterGame(gameId); } else renderLobby(); },
    onPlayers: () => renderLobby(),
  });
}

async function renderLobby() {
  try {
    const g = await online.getGame(lobbyId);
    if (g.status !== 'lobby') { stopWatch(); return ctx.enterGame(lobbyId); }
    const players = await online.lobbyPlayers(lobbyId);
    const me = await online.currentUser();
    const isHost = g.host === me.id;
    $('#lobby-code').textContent = g.code;
    $('#lobby-players').innerHTML = players.map(p => `
      <li><span><span class="dot" style="--pc:${SUSPECT_COLOR[p.suspect]}"></span>${name(p.suspect)}
        — ${p.is_bot ? `${t('lobby.bot')} (${t('setup.' + p.bot_level)})` : esc(p.nickname || '?')}${p.is_me ? ` (${t('lobby.you')})` : ''}</span>
        ${isHost && p.is_bot ? `<button data-remove="${p.suspect}">${t('lobby.remove')}</button>` : ''}</li>`).join('');
    const mine = players.find(p => p.is_me);
    $('#lobby-chars').innerHTML = SUSPECTS.map(s => {
      const taken = players.some(p => p.suspect === s);
      return `<button class="pick${mine && mine.suspect === s ? ' on' : ''}" data-s="${s}" style="--pc:${SUSPECT_COLOR[s]}" ${taken && !(mine && mine.suspect === s) ? 'disabled' : ''}>${name(s)}</button>`;
    }).join('');
    $('#lobby-host').hidden = !isHost;
    $('#lobby-wait').hidden = isHost;
    $('#lobby-start').disabled = players.length < 3;
    $('#lobby-msg').textContent = players.length < 3 ? t('lobby.need') : '';
  } catch (err) { $('#lobby-msg').textContent = err.message; }
}

function stopWatch() { if (unwatch) { unwatch(); unwatch = null; } }
