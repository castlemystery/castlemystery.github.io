// Şato Gizemi – botlar (kolay / orta / zor)
// Botun bilgisi her seferinde yalnızca kendisine görünen günlükten yeniden hesaplanır,
// böylece bot asla görmemesi gereken bir karta erişemez (sunucuda da aynı şekilde çalışır).

import { SUSPECTS, WEAPONS, ROOMS, ALL_CARDS, DOORS, SECRET_PASSAGES, isCorridor, key, ROWS, COLS } from './data.js';
import {
  visibleLog, current, canSuggest, canUsePassage, canAccuse, rollDice, moveTo,
  usePassage, suggest, refute, accuse, endTurn, nextRandom,
} from './engine.js';

const CATS = [SUSPECTS, WEAPONS, ROOMS];

// ---------- Bilgi modeli ----------
export function buildKnowledge(state, me, level = 'hard') {
  const n = state.players.length;
  const counts = state.players.map(p => p.cards.length); // kart sayıları herkesçe bilinir
  // has[p][card]: true / false / undefined
  const has = Array.from({ length: n }, () => ({}));
  const constraints = []; // { p, cards }
  const setTrue = (p, c) => { has[p][c] = true; };
  const setFalse = (p, c) => { if (has[p][c] === undefined) has[p][c] = false; };

  for (const c of state.players[me].cards) setTrue(me, c);
  for (const c of ALL_CARDS) if (!state.players[me].cards.includes(c)) has[me][c] = false;

  // Ortadaki açık kartlar: "masa" adlı sahte bir oyuncunun kartları gibi işlenir
  const faceUp = state.faceUp || [];
  if (faceUp.length) {
    has.push(Object.fromEntries(ALL_CARDS.map(c => [c, faceUp.includes(c)])));
    counts.push(faceUp.length);
  }
  const holders = has.length;

  let trio = null;
  for (const e of visibleLog(state, me)) {
    if (e.t === 'suggest') trio = [e.s, e.w, e.r];
    else if (e.t === 'pass' && trio && level !== 'easy') trio.forEach(c => setFalse(e.p, c));
    else if (e.t === 'show') {
      if (e.card) setTrue(e.p, e.card);
      else if (trio && level === 'hard') constraints.push({ p: e.p, cards: [...trio] });
    }
  }

  // Çıkarım döngüsü
  let changed = true, guard = 0;
  while (changed && guard++ < 50) {
    changed = false;
    // Bir kartın sahibi biliniyorsa diğerleri sahip değildir
    for (const c of ALL_CARDS) {
      const owner = has.findIndex(h => h[c] === true);
      if (owner >= 0) for (let p = 0; p < holders; p++) if (p !== owner && has[p][c] === undefined) { has[p][c] = false; changed = true; }
    }
    if (level === 'easy') break;
    // Kart sayıları
    for (let p = 0; p < holders; p++) {
      const t = ALL_CARDS.filter(c => has[p][c] === true).length;
      const u = ALL_CARDS.filter(c => has[p][c] === undefined);
      if (!u.length) continue;
      if (t === counts[p]) { u.forEach(c => { has[p][c] = false; }); changed = true; }
      else if (t + u.length === counts[p]) { u.forEach(c => { has[p][c] = true; }); changed = true; }
    }
    // Kısıtlar: gösteren, üç karttan en az birine sahip
    for (const k of constraints) {
      if (k.cards.some(c => has[k.p][c] === true)) continue;
      const open = k.cards.filter(c => has[k.p][c] !== false);
      if (open.length === 1 && has[k.p][open[0]] === undefined) {
        has[k.p][open[0]] = true; changed = true;
      }
    }
    // Zarf: bir kategoride kalan tek aday sahipsiz olmalı
    for (const cat of CATS) {
      const owned = cat.filter(c => has.some(h => h[c] === true));
      if (owned.length === cat.length - 1) {
        const env = cat.find(c => !owned.includes(c));
        for (let p = 0; p < holders; p++) if (has[p][env] === undefined) { has[p][env] = false; changed = true; }
      }
    }
  }

  const envelope = CATS.map(cat => {
    const sure = cat.filter(c => has.every(h => h[c] === false));
    if (sure.length === 1) return sure[0];
    const candidates = cat.filter(c => !has.some(h => h[c] === true));
    return candidates.length === 1 ? candidates[0] : null;
  });
  const candidates = CATS.map(cat => cat.filter(c => !has.some(h => h[c] === true)));
  return { has, envelope, candidates, solved: envelope.every(Boolean) };
}

// ---------- Yardımcılar ----------
// Her odanın kapılarına koridor mesafesi (engelleri yok sayan BFS), bir kez hesaplanır
const DIST = {};
for (const room of ROOMS) {
  const d = new Array(ROWS * COLS).fill(Infinity);
  const q = [];
  for (const [r, c] of DOORS[room]) { d[key(r, c)] = 1; q.push([r, c]); }
  while (q.length) {
    const [r, c] = q.shift();
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc;
      if (!isCorridor(nr, nc) || d[key(nr, nc)] !== Infinity) continue;
      d[key(nr, nc)] = d[key(r, c)] + 1;
      q.push([nr, nc]);
    }
  }
  DIST[room] = d;
}

const rnd = (state, arr) => arr[Math.floor(nextRandom(state) * arr.length)];

function wantedRooms(state, me, know, level) {
  const pos = state.pawns[state.players[me].suspect];
  let rooms = level === 'easy' ? ROOMS : know.candidates[2];
  if (know.envelope[2] && level === 'hard') {
    // Oda çözüldüyse herhangi bir oda iş görür (kendi kartı olan oda blöf için ideal)
    rooms = ROOMS;
  }
  return rooms.filter(r => r !== pos.room);
}

function chooseMove(state, me, know, level) {
  const { cells, rooms } = state.targets;
  const wanted = wantedRooms(state, me, know, level);
  const goodRooms = rooms.filter(r => wanted.includes(r));
  if (goodRooms.length) return { room: rnd(state, goodRooms) };
  if (rooms.length && level === 'easy' && nextRandom(state) < 0.5) return { room: rnd(state, rooms) };
  if (!cells.length) return { room: rnd(state, rooms) };
  // İstenen odalara en yakın kare
  const targetsFor = wanted.length ? wanted : ROOMS;
  let best = null, bestD = Infinity;
  for (const k of cells) {
    const d = Math.min(...targetsFor.map(r => DIST[r][k]));
    const jitter = level === 'easy' ? nextRandom(state) * 6 : nextRandom(state) * 0.5;
    if (d + jitter < bestD) { bestD = d + jitter; best = k; }
  }
  return { r: Math.floor(best / COLS), c: best % COLS };
}

function chooseSuggestion(state, me, know, level) {
  const mine = state.players[me].cards;
  const choose = (catIdx) => {
    const cat = CATS[catIdx];
    if (level === 'easy') return rnd(state, cat);
    const solved = know.envelope[catIdx];
    if (solved) {
      // Çözülmüş kategoride: zor bot kendi kartıyla blöf yapar, orta bot çözümü kullanır
      if (level === 'hard') {
        const own = cat.filter(c => mine.includes(c));
        if (own.length) return rnd(state, own);
      }
      return solved;
    }
    return rnd(state, know.candidates[catIdx]);
  };
  return { s: choose(0), w: choose(1) };
}

export function chooseRefuteCard(state, me) {
  const pend = state.pending;
  const p = state.players[me];
  if (p.level === 'easy' || p.kind !== 'bot') return rnd(state, pend.options);
  // Daha önce bu oyuncuya gösterilmiş kartı tekrar göster (yeni bilgi verme)
  const shownBefore = state.log
    .filter(e => e.t === 'show' && e.p === me && e.to === pend.by && pend.options.includes(e.card))
    .map(e => e.card);
  if (shownBefore.length) return shownBefore[0];
  return rnd(state, pend.options);
}

// ---------- Bot sırası ----------
/**
 * Sırası gelen bot için tek bir adım oynar. Adım yaptıysa true döner.
 * Arayüz her adım arasında kısa bekleme koyarak botları "izlenebilir" kılar.
 */
export function botStep(state) {
  if (state.phase === 'over') return false;
  if (state.phase === 'refute') {
    const refuter = state.players[state.pending.refuter];
    if (refuter.kind !== 'bot') return false;
    refute(state, chooseRefuteCard(state, refuter.idx));
    return true;
  }
  const p = current(state);
  if (p.kind !== 'bot') return false;
  const level = p.level || 'medium';
  const know = buildKnowledge(state, p.idx, level);

  if (know.solved && canAccuse(state)) {
    const [s, w, r] = know.envelope;
    accuse(state, s, w, r);
    return true;
  }
  switch (state.phase) {
    case 'start': {
      if (canSuggest(state)) {
        const { s, w } = chooseSuggestion(state, p.idx, know, level);
        suggest(state, s, w);
        return true;
      }
      if (canUsePassage(state) && level !== 'easy') {
        const to = SECRET_PASSAGES[state.pawns[p.suspect].room];
        if (wantedRooms(state, p.idx, know, level).includes(to)) { usePassage(state); return true; }
      }
      rollDice(state);
      return true;
    }
    case 'move':
      moveTo(state, chooseMove(state, p.idx, know, level));
      return true;
    case 'moved':
      if (canSuggest(state)) {
        const { s, w } = chooseSuggestion(state, p.idx, know, level);
        suggest(state, s, w);
        return true;
      }
      endTurn(state);
      return true;
    case 'suggested':
      endTurn(state);
      return true;
  }
  return false;
}
