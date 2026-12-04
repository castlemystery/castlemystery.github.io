// Şato Gizemi – oyun motoru (saf mantık; arayüzden ve sunucudan bağımsız)
// Aynı kod ileride Supabase Edge Function içinde de çalışabilsin diye DOM kullanmaz.

import {
  SUSPECTS, WEAPONS, ROOMS, CELL, DOORS, DOOR_AT, SECRET_PASSAGES, STARTS,
  isCorridor, key, unkey,
} from './data.js';

// ---------- Rastgelelik (tohumlu, tekrarlanabilir) ----------
export function nextRandom(state) {
  let t = (state.rng = (state.rng + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (state, arr) => arr[Math.floor(nextRandom(state) * arr.length)];
function shuffle(state, arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(state) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- Oyun kurulumu ----------
/**
 * players: [{ suspect, kind: 'human'|'bot', level?: 'easy'|'medium'|'hard', name? }]
 * Oturma sırası verilen sıradır.
 */
export function createGame({ players, seed = Date.now() }) {
  if (players.length < 3 || players.length > 6) throw new Error('3-6 oyuncu gerekir');
  const state = {
    rng: seed >>> 0,
    players: players.map((p, i) => ({
      idx: i, suspect: p.suspect, kind: p.kind, level: p.level || null,
      name: p.name || null, cards: [], eliminated: false,
    })),
    // Tüm 6 şüphelinin piyonu tahtada (oyuncusu olmayanlar da tahmine çekilebilir)
    pawns: Object.fromEntries(SUSPECTS.map(s => [s, { room: null, r: STARTS[s][0], c: STARTS[s][1] }])),
    weapons: {},
    movedBySuggestion: {},   // şüpheli → true (tahminle odaya taşındı, henüz hareket etmedi)
    envelope: null,
    faceUp: [],              // ortaya açık konan kartlar (herkes görür)
    turn: 0,
    turnNo: 0,               // toplam tur sayacı
    playerTurns: players.map(() => 0),
    phase: 'start',          // start | move | moved | refute | suggested | over
    dice: null,
    targets: null,           // { cells: [key], rooms: [roomId] }
    enteredRoomThisTurn: false,
    suggestedThisTurn: false,
    pending: null,           // aktif tahmin
    log: [],
    winner: null,
  };

  const env = {
    suspect: pick(state, SUSPECTS),
    weapon: pick(state, WEAPONS),
    room: pick(state, ROOMS),
  };
  state.envelope = env;

  const rest = shuffle(state, [...SUSPECTS, ...WEAPONS, ...ROOMS]
    .filter(c => c !== env.suspect && c !== env.weapon && c !== env.room));
  // Herkese eşit sayıda kart; bölünmeyen kartlar herkesin görebileceği şekilde ortaya açılır
  const per = Math.floor(rest.length / state.players.length);
  rest.slice(0, per * state.players.length).forEach((card, i) => state.players[i % state.players.length].cards.push(card));
  state.faceUp = rest.slice(per * state.players.length);

  // Silahlar rastgele odalara (görsel; her odada en fazla bir)
  shuffle(state, ROOMS).slice(0, WEAPONS.length).forEach((room, i) => { state.weapons[WEAPONS[i]] = room; });

  // İlk oyuncu: gerçek oyundaki gibi kırmızı başlar; yoksa ilk oturan
  const redIdx = state.players.findIndex(p => p.suspect === 's_red');
  state.turn = redIdx >= 0 ? redIdx : 0;
  state.playerTurns[state.turn] = 1;
  pushLog(state, { t: 'turn', p: state.turn });
  return state;
}

function pushLog(state, entry) {
  state.log.push({ i: state.log.length, turnNo: state.turnNo, ...entry });
}

export const current = state => state.players[state.turn];
const pawnOf = (state, p) => state.pawns[p.suspect];

// ---------- Hareket ----------
function occupiedCells(state) {
  const occ = new Set();
  for (const pos of Object.values(state.pawns)) if (!pos.room) occ.add(key(pos.r, pos.c));
  return occ;
}

/** Zar sonucu `steps` ile gidilebilecek kareler (tam adım) ve odalar (≤ adım). */
export function computeTargets(state, playerIdx, steps) {
  const p = state.players[playerIdx];
  const pos = pawnOf(state, p);
  const occ = occupiedCells(state);
  if (!pos.room) occ.delete(key(pos.r, pos.c));
  const cells = new Set();
  const rooms = new Set();
  const visited = new Set();

  const dfs = (r, c, used) => {
    const k = key(r, c);
    // Bu kareden bir kapı varsa ve bir adım kaldıysa odaya girilebilir
    if (used < steps && DOOR_AT[k]) {
      for (const room of DOOR_AT[k]) if (room !== pos.room) rooms.add(room);
    }
    if (used === steps) { cells.add(k); return; }
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc;
      if (!isCorridor(nr, nc)) continue;
      const nk = key(nr, nc);
      if (visited.has(nk) || occ.has(nk)) continue;
      visited.add(nk);
      dfs(nr, nc, used + 1);
      visited.delete(nk);
    }
  };

  if (pos.room) {
    // Odadan çıkış: her kapı karesine 1 adım
    for (const [r, c] of DOORS[pos.room]) {
      const k = key(r, c);
      if (occ.has(k)) continue;
      visited.add(k);
      dfs(r, c, 1);
      visited.delete(k);
    }
  } else {
    visited.add(key(pos.r, pos.c));
    dfs(pos.r, pos.c, 0);
  }
  return { cells: [...cells], rooms: [...rooms] };
}

function assertPhase(state, ...phases) {
  if (!phases.includes(state.phase)) throw new Error(`Geçersiz aşama: ${state.phase}`);
}

export function canUsePassage(state) {
  if (state.phase !== 'start') return false;
  const pos = pawnOf(state, current(state));
  return !!(pos.room && SECRET_PASSAGES[pos.room]);
}

export function canSuggest(state) {
  if (state.suggestedThisTurn) return false;
  const p = current(state);
  const pos = pawnOf(state, p);
  if (!pos.room) return false;
  if (state.phase === 'moved' && state.enteredRoomThisTurn) return true;
  if (state.phase === 'start' && state.movedBySuggestion[p.suspect]) return true;
  return false;
}

export function canAccuse(state) {
  return ['start', 'moved', 'suggested'].includes(state.phase) && !current(state).eliminated;
}

export function rollDice(state) {
  assertPhase(state, 'start');
  state.dice = 1 + Math.floor(nextRandom(state) * 6);
  state.targets = computeTargets(state, state.turn, state.dice);
  state.phase = 'move';
  pushLog(state, { t: 'roll', p: state.turn, dice: state.dice });
  if (!state.targets.cells.length && !state.targets.rooms.length) {
    // Hiçbir yere gidemiyor: yerinde kalır
    state.phase = 'moved';
    pushLog(state, { t: 'blocked', p: state.turn });
  }
  return state.dice;
}

/** target: { room } veya { r, c } */
export function moveTo(state, target) {
  assertPhase(state, 'move');
  const p = current(state);
  if (target.room) {
    if (!state.targets.rooms.includes(target.room)) throw new Error('Bu odaya gidilemez');
    state.pawns[p.suspect] = { room: target.room };
    state.enteredRoomThisTurn = true;
  } else {
    if (!state.targets.cells.includes(key(target.r, target.c))) throw new Error('Bu kareye gidilemez');
    state.pawns[p.suspect] = { room: null, r: target.r, c: target.c };
  }
  delete state.movedBySuggestion[p.suspect];
  state.targets = null;
  state.phase = 'moved';
  pushLog(state, { t: 'move', p: state.turn, to: target });
}

export function usePassage(state) {
  if (!canUsePassage(state)) throw new Error('Gizli geçit kullanılamaz');
  const p = current(state);
  const to = SECRET_PASSAGES[pawnOf(state, p).room];
  state.pawns[p.suspect] = { room: to };
  delete state.movedBySuggestion[p.suspect];
  state.enteredRoomThisTurn = true;
  state.phase = 'moved';
  pushLog(state, { t: 'passage', p: state.turn, to });
}

// ---------- Tahmin ve kart gösterme ----------
export function suggest(state, suspect, weapon) {
  if (!canSuggest(state)) throw new Error('Şu an tahmin yapılamaz');
  const p = current(state);
  const room = pawnOf(state, p).room;
  // Şüpheli ve silah odaya taşınır
  if (suspect !== p.suspect) {
    state.pawns[suspect] = { room };
    state.movedBySuggestion[suspect] = true;
  }
  state.weapons[weapon] = room;
  delete state.movedBySuggestion[p.suspect];
  state.suggestedThisTurn = true;
  pushLog(state, { t: 'suggest', p: state.turn, s: suspect, w: weapon, r: room });

  const trio = [suspect, weapon, room];
  const n = state.players.length;
  for (let k = 1; k < n; k++) {
    const idx = (state.turn + k) % n;
    const matches = state.players[idx].cards.filter(c => trio.includes(c));
    if (matches.length) {
      state.pending = { by: state.turn, s: suspect, w: weapon, r: room, refuter: idx, options: matches, shown: null };
      state.phase = 'refute';
      return state.pending;
    }
    pushLog(state, { t: 'pass', p: idx });
  }
  state.pending = { by: state.turn, s: suspect, w: weapon, r: room, refuter: null, options: [], shown: null };
  pushLog(state, { t: 'noshow', p: state.turn });
  state.phase = 'suggested';
  return state.pending;
}

/** Kart gösteren oyuncu seçimini yapar. */
export function refute(state, card) {
  assertPhase(state, 'refute');
  const pend = state.pending;
  if (!pend.options.includes(card)) throw new Error('Bu kart gösterilemez');
  pend.shown = card;
  // `card` alanı yalnızca pend.by ve refuter tarafından görülebilir (bkz. visibleLog)
  pushLog(state, { t: 'show', p: pend.refuter, to: pend.by, card, private: [pend.by, pend.refuter] });
  state.phase = 'suggested';
}

// ---------- Suçlama ----------
export function accuse(state, suspect, weapon, room) {
  if (!canAccuse(state)) throw new Error('Şu an suçlama yapılamaz');
  const env = state.envelope;
  const correct = env.suspect === suspect && env.weapon === weapon && env.room === room;
  pushLog(state, { t: 'accuse', p: state.turn, s: suspect, w: weapon, r: room, correct });
  if (correct) {
    finish(state, state.turn);
    return true;
  }
  current(state).eliminated = true;
  const active = state.players.filter(p => !p.eliminated);
  if (active.length === 1) finish(state, active[0].idx, 'lastStanding');
  else if (active.length === 0) finish(state, null);
  else endTurn(state);
  return false;
}

function finish(state, winnerIdx, reason = 'accusation') {
  state.phase = 'over';
  state.winner = winnerIdx;
  pushLog(state, { t: 'over', winner: winnerIdx, reason, envelope: state.envelope });
}

// ---------- Sıra ----------
export function endTurn(state) {
  if (state.phase === 'over') return;
  if (state.phase === 'refute') throw new Error('Kart gösterilmesi bekleniyor');
  if (state.phase === 'move') throw new Error('Önce hareket et');
  const n = state.players.length;
  let next = state.turn;
  for (let k = 1; k <= n; k++) {
    const idx = (state.turn + k) % n;
    if (!state.players[idx].eliminated) { next = idx; break; }
  }
  state.turn = next;
  state.turnNo++;
  state.playerTurns[next]++;
  state.phase = 'start';
  state.dice = null;
  state.targets = null;
  state.pending = null;
  state.enteredRoomThisTurn = false;
  state.suggestedThisTurn = false;
  pushLog(state, { t: 'turn', p: next });
}

// ---------- Görünürlük ----------
/** Bir oyuncunun görmesine izin verilen günlük (gizli kartlar maskelenir). */
export function visibleLog(state, viewerIdx) {
  return state.log.map(e => {
    if (e.private && !e.private.includes(viewerIdx)) {
      const { card, ...rest } = e;
      return rest;
    }
    return e;
  });
}

export { key, unkey, CELL };
