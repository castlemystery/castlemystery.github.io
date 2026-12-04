// Şato Gizemi – yerel oyun (botlara karşı). Online modlar ayrı modülde eklenecek.
import { SUSPECTS, WEAPONS, ROOMS, SUSPECT_COLOR, CARD_TYPE } from './data.js';
import {
  createGame, current, rollDice, moveTo, usePassage, suggest, refute, accuse, endTurn,
  canSuggest, canUsePassage, canAccuse, visibleLog,
} from './engine.js';
import { botStep } from './bots.js';
import { play, unlock, soundSettings, setSound } from './sound.js';
import * as online from './online.js';
import { initOnline, showHub, handleInviteLink } from './online-ui.js';
import { mergeView } from './view.js';
import { renderTable, envelopeHtml } from './table.js';
import { createBoard, createDie } from './board3d.js';
import { loadLang, savedLang, currentLang, t, name, num, raw } from './i18n.js';

const $ = (sel, root = document) => root.querySelector(sel);
const SAVE_KEY = 'cm_local_game';
const BOT_DELAY = 650;

let G = null;          // { state, me, notes }
let board = null, die = null;
let botTimer = null;
let view = '3d';
let lastSeenLog = 0;

// ---------- Başlangıç ----------
async function init() {
  await loadLang(savedLang());
  applyStaticTexts();
  bindLangSwitch();
  bindSoundRow($('#setup-sound'));
  document.addEventListener('pointerdown', unlock, { once: true });
  buildSetup();
  initOnline({ show, toast, enterGame: enterOnlineGame });
  handleInviteLink();
  const saved = load();
  if (saved && saved.state.phase !== 'over') {
    G = saved;
    startGameScreen();
  } else {
    show('setup');
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

function bindLangSwitch() {
  const box = $('#lang-switch');
  box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.lang === currentLang()));
  box.onclick = async e => {
    const b = e.target.closest('button[data-lang]');
    if (!b || b.dataset.lang === currentLang()) return;
    await loadLang(b.dataset.lang);   // seçimi kaydeder
    location.reload();
  };
}

// Ses açma/kapama düğmeleri (kurulum ekranında ve menüde)
function soundRowHtml() {
  const st = soundSettings();
  return ['sfx', 'music'].map(k =>
    `<button class="toggle${st[k] ? ' on' : ''}" data-sound="${k}">${st[k] ? '♪' : '✕'} ${t('settings.' + k)}</button>`).join('');
}
function bindSoundRow(el) {
  el.innerHTML = soundRowHtml();
  el.onclick = e => {
    const b = e.target.closest('[data-sound]'); if (!b) return;
    unlock();
    setSound(b.dataset.sound, !soundSettings()[b.dataset.sound]);
    el.innerHTML = soundRowHtml();
  };
}

// Günlükteki yeni olaylara göre ses çal
function playNewSounds() {
  const st = G.state;
  for (let i = lastSeenLog; i < st.log.length; i++) {
    const e = st.log[i];
    switch (e.t) {
      case 'roll': play('dice'); if (die) die.show(e.dice); break;
      case 'move': play(e.to.room ? 'door' : 'step'); break;
      case 'passage': play('passage'); break;
      case 'suggest': play('suggest'); break;
      case 'show': play('card'); break;
      case 'noshow': play('nobody'); break;
      case 'accuse': if (!e.correct) play('wrong'); break;
      case 'over': play(e.winner === G.me ? 'win' : 'lose'); break;
      case 'turn': if (e.p === G.me) play('turn'); break;
    }
  }
  lastSeenLog = st.log.length;
}

function applyStaticTexts() {
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
}

function show(screen) {
  document.querySelectorAll('.screen').forEach(s => s.hidden = s.id !== screen);
}

// ---------- Kurulum ekranı ----------
let setup = { suspect: 's_red', opponents: 3, level: 'medium' };
function buildSetup() {
  $('#setup-opp').innerHTML = [2, 3, 4, 5].map(n => `<button data-n="${n}">${num(n)}</button>`).join('');
  $('#setup-opp').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    setup.opponents = Number(b.dataset.n); refreshSetup();
  });
  $('#setup-level').innerHTML = ['easy', 'medium', 'hard'].map(l => `<button data-l="${l}">${t('setup.' + l)}</button>`).join('');
  $('#setup-level').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    setup.level = b.dataset.l; refreshSetup();
  });
  $('#setup-start').addEventListener('click', () => newGame());
  $('#setup-tutorial').addEventListener('click', () => newGame({ tutorial: true }));
  $('#setup-rules').addEventListener('click', showRules);
  $('#rules-back').addEventListener('click', () => show(G && G.state.phase !== 'over' ? 'game' : 'setup'));
  refreshSetup();
}
function refreshSetup() {
  // Masa: seçilen sandalye "sen", diğerleri karakterin kısa tanıtımı
  renderTable($('#setup-table'), {
    seats: Object.fromEntries(SUSPECTS.map(s => [s, s === setup.suspect
      ? { state: 'me', sub: t('setup.you') }
      : { state: 'player', sub: t('roles.' + s) }])),
    center: envelopeHtml(t('setup.envelope')),
    onSeat: s => { setup.suspect = s; refreshSetup(); },
  });
  document.querySelectorAll('#setup-opp button').forEach(b => b.classList.toggle('on', Number(b.dataset.n) === setup.opponents));
  document.querySelectorAll('#setup-level button').forEach(b => b.classList.toggle('on', b.dataset.l === setup.level));
}

function newGame({ tutorial = false } = {}) {
  const others = SUSPECTS.filter(s => s !== setup.suspect);
  const opponents = tutorial ? 2 : setup.opponents;
  const level = tutorial ? 'easy' : setup.level;
  // Oturma düzeni: karakterler sabit sırada (kırmızıdan başlayarak)
  const chosen = [setup.suspect, ...others.sort(() => Math.random() - 0.5).slice(0, opponents)];
  const ordered = SUSPECTS.filter(s => chosen.includes(s));
  const players = ordered.map(s => s === setup.suspect
    ? { suspect: s, kind: 'human' }
    : { suspect: s, kind: 'bot', level });
  const state = createGame({ players, seed: Math.floor(Math.random() * 2 ** 31) });
  G = { state, me: state.players.findIndex(p => p.kind === 'human'), notes: {}, tutorial, tipsSeen: {} };
  lastSeenLog = 0;
  save();
  startGameScreen();
}

// ---------- Kurallar ----------
const RULE_ART = [['s_green', 'w_cup', 'r_library'], [], [], ['r_tower', 'r_cellar'], ['s_blue', 'w_axe'], [], [], ['s_purple']];
function showRules() {
  const sections = raw('rules.sections') || [];
  $('#rules-list').innerHTML = sections.map((sec, i) => `
    <article class="rule">
      <div><h2></h2><p></p></div>
      <div class="rule-art">${(RULE_ART[i] || []).map(id =>
        `<img src="img/${id}.svg" alt="" class="${id[0] === 's' ? '' : 'wide'}">`).join('')}</div>
    </article>`).join('');
  // Metinler textContent ile yerleştirilir
  $('#rules-list').querySelectorAll('.rule').forEach((el, i) => {
    el.querySelector('h2').textContent = sections[i].h;
    el.querySelector('p').textContent = sections[i].p;
  });
  show('rules');
}

// ---------- Öğretici ipuçları ----------
function tipKey() {
  const st = G.state;
  if (st.phase === 'over') return null;
  if (st.phase === 'refute' && st.pending.refuter === G.me) return 'refute';
  if (current(st).idx !== G.me) return null;
  const mySuggestions = st.log.filter(e => e.t === 'suggest' && e.p === G.me).length;
  if (st.phase === 'start') {
    if (mySuggestions >= 3) return 'accuse';
    if (mySuggestions >= 1) return 'notebook';
    return 'start';
  }
  if (st.phase === 'move') return 'move';
  if (st.phase === 'moved') return canSuggest(st) ? 'room' : 'corridor';
  if (st.phase === 'suggested' && st.pending?.by === G.me && st.pending.refuter !== null) return 'shown';
  return null;
}
function renderTip() {
  const box = $('#tip');
  if (!G.tutorial) { box.hidden = true; return; }
  const k = tipKey();
  if (!k) return;                       // son ipucu, yenisi gelene kadar kalır
  if (G.tipsSeen[k] && box.dataset.k !== k) return;
  G.tipsSeen[k] = true;
  box.dataset.k = k;
  $('#tip-text').textContent = t('tutorial.tips.' + k);
  box.hidden = false;
}

// ---------- Online oyun ----------
let unwatchGame = null, tickTimer = null, lastTimeoutCall = 0, gameSeq = 0;
async function enterOnlineGame(gameId) {
  try {
    clearTimeout(botTimer);
    if (unwatchGame) { unwatchGame(); unwatchGame = null; }
    const [game, priv, players, notes] = await Promise.all([
      online.getGame(gameId), online.getPrivate(gameId), online.lobbyPlayers(gameId), online.loadNotes(gameId)]);
    const mine = players.find(p => p.is_me);
    G = { online: true, gameId, me: mine.seat, notes, game, priv: priv?.view || {}, botControlled: mine.bot_controlled, tutorial: false };
    G.state = mergeView(game.public_state, G.priv, G.me);
    startGameScreen();
    unwatchGame = await online.watchGame(gameId, {
      onGame: async g => {
        // Açık durumla birlikte özel görünüm de yeniden alınır (Realtime olaylarının sırası garanti değil)
        const seq = ++gameSeq;
        let priv = null;
        try { priv = await online.getPrivate(gameId); } catch {}
        if (seq !== gameSeq || !G || !G.online) return;   // daha yeni bir güncelleme geldi
        G.game = g;
        if (priv) G.priv = priv.view;
        if (g.public_state) refreshOnline();
      },
      onPrivate: p => { if (p.seat === G.me) { G.priv = p.view; refreshOnline(); } },
      onPlayers: async () => {
        const ps = await online.lobbyPlayers(gameId);
        G.botControlled = ps.find(p => p.is_me)?.bot_controlled;
        render();
      },
    });
    clearInterval(tickTimer);
    tickTimer = setInterval(onlineTick, 1000);
  } catch (err) { toast(err.message); }
}
function refreshOnline() {
  G.state = mergeView(G.game.public_state, G.priv, G.me);
  render();
  afterAction();
}
// Süre göstergesi; süre dolunca herhangi bir oyuncu sunucuya bildirir (bot devralır)
function onlineTick() {
  if (!G || !G.online || !G.game || G.state.phase === 'over') return;
  const left = Math.ceil((new Date(G.game.turn_deadline) - Date.now()) / 1000);
  const el = $('#timer');
  if (el) el.textContent = left > 0 && left < 3600 ? t('game.timeLeft', { n: num(left) }) : '';
  if (left <= -2 && Date.now() - lastTimeoutCall > 5000) {
    lastTimeoutCall = Date.now();
    online.action(G.gameId, 'timeout').catch(() => {});
  }
}
function leaveOnlineView() {
  clearInterval(tickTimer);
  if (unwatchGame) { unwatchGame(); unwatchGame = null; }
  G = null;
  showHub();
}

// ---------- Oyun ekranı ----------
function startGameScreen() {
  show('game');
  board = createBoard($('#board'), {
    onCell: (r, c) => act('move', { r, c }),
    onRoom: room => act('move', { room }),
  });
  board.setView(view);
  die = createDie($('#die'));
  lastSeenLog = G.state.log.length;
  render();
  schedule();
}

// Eylemler: yerel oyunda motor doğrudan çalışır, online oyunda sunucuya gönderilir.
const LOCAL = {
  roll: st => rollDice(st),
  move: (st, a) => moveTo(st, a.room ? { room: a.room } : { r: a.r, c: a.c }),
  passage: st => usePassage(st),
  suggest: (st, a) => suggest(st, a.s, a.w),
  refute: (st, a) => refute(st, a.card),
  accuse: (st, a) => accuse(st, a.s, a.w, a.r),
  end: st => endTurn(st),
};
let busy = false;
async function act(name, args = {}) {
  if (G.online) {
    if (busy) return;
    busy = true;
    try { await online.action(G.gameId, name, args); }   // sonuç Realtime ile gelir
    catch (err) { toast(err.message); }
    finally { busy = false; }
    return;
  }
  try { LOCAL[name](G.state, args); } catch (err) { console.warn(err); toast(err.message); }
  save();
  render();
  afterAction();
}

function afterAction() {
  const st = G.state;
  // Tahmin sonucu insana gösterilir
  const sid = st.log.filter(e => e.t === 'suggest').length;
  if (st.phase === 'suggested' && st.pending && st.pending.by === G.me && G.seenSuggest !== sid &&
      (st.pending.refuter === null || st.pending.shown)) {
    G.seenSuggest = sid;
    const p = st.pending;
    if (p.refuter === null) modal(`<p>${t('game.nobodyShowed')}</p>`, [[t('game.ok')]]);
    else modal(`<p>${t('game.shownToYou', { name: pname(p.refuter) })}</p>${cardHtml(p.shown, true)}`, [[t('game.ok')]]);
  }
  schedule();
}

function schedule() {
  clearTimeout(botTimer);
  const st = G.state;
  // Kart gösterme sırası bittiyse (ör. süre doldu, bot gösterdi) açık kalan pencereyi kapat
  if ($('#modal').dataset.kind === 'refute' && !(st.phase === 'refute' && st.pending.refuter === G.me)) {
    $('#modal').hidden = true; $('#modal').dataset.kind = '';
  }
  if (st.phase === 'over') { if (!G.resultShown) { G.resultShown = true; showResult(); } return; }
  if (st.phase === 'refute' && st.pending.refuter === G.me) return askRefute();
  if (G.online) return;                      // online: botlar sunucuda oynar
  const actor = st.phase === 'refute' ? st.players[st.pending.refuter] : current(st);
  if (actor.kind === 'bot') {
    botTimer = setTimeout(() => {
      try { botStep(st); } catch (err) { console.error(err); }
      save(); render(); afterAction();
    }, BOT_DELAY);
  }
}

function pname(idx) {
  return idx === G.me ? t('log.you') : name(G.state.players[idx].suspect);
}

function render() {
  const st = G.state;
  const me = st.players[G.me];
  const cur = current(st);
  const myTurn = cur.idx === G.me && st.phase !== 'over';
  board.render(st, { activeSuspect: cur.suspect });
  playNewSounds();

  // Durum satırı
  let status;
  if (st.phase === 'over') status = '';
  else if (me.eliminated && !myTurn) status = t('game.eliminated');
  else if (!myTurn) status = t('game.waiting', { name: name(cur.suspect) });
  else if (st.phase === 'move') status = t('game.rolled', { n: num(st.dice) });
  else {
    const pos = st.pawns[me.suspect];
    status = pos.room ? t('game.inRoom', { room: name(pos.room) }) : t('game.yourTurn');
  }
  $('#turn').innerHTML = `<span class="dot" style="--pc:${SUSPECT_COLOR[cur.suspect]}"></span>` +
    (myTurn ? t('game.yourTurn') : t('game.turnOf', { name: name(cur.suspect) }));
  $('#status').textContent = status;
  $('#botbar').hidden = !(G.online && G.botControlled);

  // Düğmeler
  const btn = (id, on) => { $(id).hidden = !on; };
  btn('#btn-roll', myTurn && st.phase === 'start');
  btn('#btn-passage', myTurn && canUsePassage(st));
  btn('#btn-suggest', myTurn && canSuggest(st));
  btn('#btn-accuse', myTurn && canAccuse(st));
  btn('#btn-end', myTurn && ['moved', 'suggested'].includes(st.phase));

  // Kartlarım
  $('#hand').innerHTML = me.cards.map(c => cardHtml(c)).join('');
  const faceUp = st.faceUp || [];
  $('#faceup-box').hidden = !faceUp.length;
  $('#faceup').innerHTML = faceUp.map(c => cardHtml(c)).join('');

  renderLog();
  renderNotebook();
  renderTip();
}

function cardHtml(card, big = false) {
  const type = CARD_TYPE[card];
  const color = type === 'suspect' ? SUSPECT_COLOR[card] : 'var(--ink-soft)';
  return `<div class="card ${type}${big ? ' big' : ''}" style="--pc:${color}">
    <div class="card-art"><img src="img/${card}.svg" alt="" onerror="this.remove()"></div>
    <div class="card-type">${t('cat.' + type)}</div>
    <div class="card-name">${name(card)}</div></div>`;
}

// ---------- Olay günlüğü ----------
function logLine(e) {
  const P = i => pname(i);
  switch (e.t) {
    case 'roll': return t('log.roll', { name: P(e.p), n: num(e.dice) });
    case 'move': return t('log.move', { name: P(e.p), where: e.to.room ? name(e.to.room) : t('log.toCorridor') });
    case 'passage': return t('log.passage', { name: P(e.p), room: name(e.to) });
    case 'blocked': return t('log.blocked', { name: P(e.p) });
    case 'suggest': return t('log.suggest', { name: P(e.p), s: name(e.s), w: name(e.w), r: name(e.r) });
    case 'pass': return t('log.pass', { name: P(e.p) });
    case 'show': return e.card
      ? t('log.showCard', { name: P(e.p), to: P(e.to), card: name(e.card) })
      : t('log.show', { name: P(e.p), to: P(e.to) });
    case 'noshow': return t('log.noshow');
    case 'accuse': return t(e.correct ? 'log.accuseOk' : 'log.accuseBad', { name: P(e.p), s: name(e.s), w: name(e.w), r: name(e.r) });
    default: return null;
  }
}
function renderLog() {
  const lines = visibleLog(G.state, G.me)
    .filter(e => !['turn', 'roll', 'move'].includes(e.t) || e.p !== undefined)
    .map(e => ({ e, text: logLine(e) })).filter(x => x.text).slice(-40).reverse();
  $('#log').innerHTML = lines.map(({ e, text }) =>
    `<li class="ev-${e.t}"><span class="dot" style="--pc:${e.p !== undefined ? SUSPECT_COLOR[G.state.players[e.p].suspect] : 'transparent'}"></span>${text}</li>`).join('');
  // Son önemli olay altta şerit olarak
  const important = lines.find(x => ['suggest', 'show', 'pass', 'noshow', 'accuse', 'passage'].includes(x.e.t));
  $('#ticker').textContent = important ? important.text : '';
}

// ---------- Defter ----------
const MARKS = ['', '✗', '✓', '?'];
function autoMarks() {
  const st = G.state;
  const auto = {}; // `${card}|${p}` → '✓' | '✗'
  for (const c of st.players[G.me].cards) auto[`${c}|${G.me}`] = '✓';
  for (const c of st.faceUp || []) auto[`${c}|t`] = '✓';
  for (const e of visibleLog(st, G.me)) {
    if (e.t === 'show' && e.card && e.to === G.me) auto[`${e.card}|${e.p}`] = '✓';
  }
  return auto;
}
function renderNotebook() {
  const st = G.state;
  const auto = autoMarks();
  const cols = st.players.map(p => p.idx);
  if ((st.faceUp || []).length) cols.push('t');   // ortadaki açık kartlar sütunu
  const head = `<tr><th></th>${cols.map(i => i === 't'
    ? `<th class="tcol" title="${t('game.faceUp')}">${t('notebook.table')}</th>`
    : `<th><span class="dot" style="--pc:${SUSPECT_COLOR[st.players[i].suspect]}" title="${name(st.players[i].suspect)}"></span></th>`).join('')}</tr>`;
  const section = (title, cards) => `<tr class="sec"><th colspan="${cols.length + 1}">${title}</th></tr>` +
    cards.map(c => {
      const owned = cols.some(i => auto[`${c}|${i}`] === '✓');
      return `<tr class="${owned ? 'known' : ''}"><th>${name(c)}</th>${cols.map(i => {
        const a = auto[`${c}|${i}`];
        const v = a || G.notes[`${c}|${i}`] || '';
        return `<td data-k="${c}|${i}" class="${a ? 'auto' : ''}">${v}</td>`;
      }).join('')}</tr>`;
    }).join('');
  $('#notebook-table').innerHTML = head + section(t('cat.suspects'), SUSPECTS) + section(t('cat.weapons'), WEAPONS) + section(t('cat.rooms'), ROOMS);
}
function onNotebookClick(e) {
  const td = e.target.closest('td[data-k]');
  if (!td || td.classList.contains('auto')) return;
  const k = td.dataset.k;
  const next = MARKS[(MARKS.indexOf(G.notes[k] || '') + 1) % MARKS.length];
  if (next) G.notes[k] = next; else delete G.notes[k];
  save(); renderNotebook();
}

// ---------- Pencereler ----------
function modal(html, buttons) {
  const m = $('#modal');
  $('#modal-body').innerHTML = html;
  const bar = $('#modal-buttons');
  bar.innerHTML = '';
  buttons.forEach(([label, fn, cls]) => {
    const b = document.createElement('button');
    b.textContent = label;
    if (cls) b.className = cls;
    b.onclick = () => {
      m.hidden = true;
      if (fn && fn() === false) m.hidden = false; // seçim eksik: pencere açık kalır
    };
    bar.appendChild(b);
  });
  m.hidden = false;
}

function pickerHtml(cards, group, selected) {
  return `<div class="picker" data-group="${group}">${cards.map(c =>
    `<button class="pick${c === selected ? ' on' : ''}" data-c="${c}" ${CARD_TYPE[c] === 'suspect' ? `style="--pc:${SUSPECT_COLOR[c]}"` : ''}>${name(c)}</button>`).join('')}</div>`;
}
function bindPickers(sel) {
  $('#modal-body').querySelectorAll('.picker').forEach(pk => {
    pk.addEventListener('click', e => {
      const b = e.target.closest('.pick'); if (!b) return;
      sel[pk.dataset.group] = b.dataset.c;
      pk.querySelectorAll('.pick').forEach(x => x.classList.toggle('on', x === b));
    });
  });
}

function openSuggest() {
  const st = G.state;
  const room = st.pawns[st.players[G.me].suspect].room;
  const sel = { s: null, w: null };
  modal(`<h3>${t('game.suggestTitle', { room: name(room) })}</h3>
    <h4>${t('cat.suspect')}</h4>${pickerHtml(SUSPECTS, 's')}
    <h4>${t('cat.weapon')}</h4>${pickerHtml(WEAPONS, 'w')}`, [
    [t('game.cancel')],
    [t('game.confirm'), () => {
      if (!sel.s || !sel.w) return false;
      act('suggest', { s: sel.s, w: sel.w });
    }, 'primary'],
  ]);
  bindPickers(sel);
}

function openAccuse() {
  const st = G.state;
  const sel = { s: null, w: null, r: null };
  modal(`<h3>${t('game.accuseTitle')}</h3><p class="warn">${t('game.accuseWarn')}</p>
    <h4>${t('cat.suspect')}</h4>${pickerHtml(SUSPECTS, 's')}
    <h4>${t('cat.weapon')}</h4>${pickerHtml(WEAPONS, 'w')}
    <h4>${t('cat.room')}</h4>${pickerHtml(ROOMS, 'r')}`, [
    [t('game.cancel')],
    [t('game.confirm'), () => {
      if (!sel.s || !sel.w || !sel.r) return false;
      act('accuse', { s: sel.s, w: sel.w, r: sel.r });
    }, 'danger'],
  ]);
  bindPickers(sel);
}

function askRefute() {
  const st = G.state;
  const p = st.pending;
  if (!p.options.length) return;                // gösterilecek kartlar henüz gelmedi: bekle
  const key = `${st.log.filter(e => e.t === 'suggest').length}|${p.options.join()}`;
  if ($('#modal').hidden === false && $('#modal').dataset.kind === 'refute' && $('#modal').dataset.key === key) return;
  $('#modal').dataset.key = key;
  let chosen = p.options.length === 1 ? p.options[0] : null;
  $('#modal').dataset.kind = 'refute';
  modal(`<h3>${t('game.refuteTitle')}</h3>
    <p>${t('game.refuteText', { name: pname(p.by), s: name(p.s), w: name(p.w), r: name(p.r) })}</p>
    <div class="hand choose">${p.options.map(c => `<div class="choice${c === chosen ? ' on' : ''}" data-c="${c}">${cardHtml(c)}</div>`).join('')}</div>`, [
    [t('game.confirm'), () => {
      if (!chosen) return false;
      $('#modal').dataset.kind = '';
      act('refute', { card: chosen });
    }, 'primary'],
  ]);
  $('#modal-body').querySelectorAll('.choice').forEach(el => el.addEventListener('click', () => {
    chosen = el.dataset.c;
    $('#modal-body').querySelectorAll('.choice').forEach(x => x.classList.toggle('on', x === el));
  }));
}

function showResult() {
  const st = G.state;
  const env = st.envelope;
  const title = st.winner === null ? t('result.noWinner')
    : st.winner === G.me ? t('result.youWin') : t('result.winner', { name: name(st.players[st.winner].suspect) });
  modal(`<h3>${t('result.title')}</h3><h2 class="win">${title}</h2>
    <div class="hand envelope">${cardHtml(env.suspect, true)}${cardHtml(env.weapon, true)}${cardHtml(env.room, true)}</div>
    <p>${t('result.turns', { n: num(st.playerTurns[st.winner ?? 0] || 0) })}</p>`, [
    [t('result.newGame'), () => {
      if (G.online) return leaveOnlineView();
      try { localStorage.removeItem(SAVE_KEY); } catch {}
      show('setup');
    }, 'primary'],
  ]);
}

let toastTimer;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2500);
}

// ---------- Kayıt ----------
function save() {
  if (G.online) { online.saveNotes(G.gameId, G.notes); return; }
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(G)); } catch {}
}
function load() { try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; } }

// ---------- Olaylar ----------
document.addEventListener('DOMContentLoaded', () => {
  $('#btn-roll').onclick = () => act('roll');
  $('#btn-passage').onclick = () => act('passage');
  $('#btn-suggest').onclick = openSuggest;
  $('#btn-accuse').onclick = openAccuse;
  $('#btn-end').onclick = () => act('end');
  $('#btn-view').onclick = () => {
    view = view === '3d' ? 'flat' : '3d';
    board.setView(view);
    $('#btn-view').textContent = t(view === '3d' ? 'game.viewFlat' : 'game.view3d');
  };
  $('#tip-skip').onclick = () => { G.tutorial = false; $('#tip').hidden = true; save(); };
  $('#btn-notebook').onclick = () => $('#notebook').classList.toggle('open');
  $('#btn-log').onclick = () => $('#log-panel').classList.toggle('open');
  document.querySelectorAll('.drawer .close').forEach(b => b.onclick = () => b.closest('.drawer').classList.remove('open'));
  $('#notebook-table').addEventListener('click', onNotebookClick);
  $('#btn-menu').onclick = () => {
    if (G && G.online) {
      modal(`<div class="sound-row" id="menu-sound"></div>`, [
        [t('tutorial.rulesBtn'), showRules],
        [t('game.hub'), leaveOnlineView],
        [t('game.cancel')],
      ]);
    } else {
      modal(`<div class="sound-row" id="menu-sound"></div><p>${t('game.leaveConfirm')}</p>`, [
        [t('tutorial.rulesBtn'), showRules],
        [t('game.cancel')],
        [t('game.confirm'), () => {
          try { localStorage.removeItem(SAVE_KEY); } catch {}
          clearTimeout(botTimer); show('setup');
        }, 'danger'],
      ]);
    }
    bindSoundRow($('#menu-sound'));
  };
  $('#btn-resume').onclick = () => online.action(G.gameId, 'resume').catch(err => toast(err.message));
  init();
});
