// Eğik 3D tahta (CSS 3D). Oyun mantığından bağımsızdır: yalnızca durumu çizer.
import { ROWS, COLS, CELL, ROOM_RECTS, COURTYARD_RECT, DOORS, SECRET_PASSAGES, SUSPECT_COLOR, key } from './data.js';
import { name, t } from './i18n.js';

const pct = (v, total) => `${(v / total) * 100}%`;

export function createBoard(container, { onCell, onRoom }) {
  container.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'board-wrap tilt';
  const board = document.createElement('div');
  board.className = 'board';
  wrap.appendChild(board);
  container.appendChild(wrap);

  const cells = new Map();
  const roomEls = {};
  const doorCells = new Set(Object.values(DOORS).flat().map(([r, c]) => key(r, c)));

  // Koridor kareleri
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (CELL[r][c] !== null) continue;
      const el = document.createElement('div');
      el.className = 'cell' + (doorCells.has(key(r, c)) ? ' door' : '') + ((r + c) % 2 ? ' alt' : '');
      el.style.gridRow = r + 1;
      el.style.gridColumn = c + 1;
      el.dataset.k = key(r, c);
      board.appendChild(el);
      cells.set(key(r, c), el);
    }
  }

  // Odalar
  for (const [id, [r0, c0, r1, c1]] of Object.entries(ROOM_RECTS)) {
    const el = document.createElement('div');
    el.className = 'room' + (SECRET_PASSAGES[id] ? ' corner' : '');
    el.style.gridRow = `${r0 + 1} / ${r1 + 2}`;
    el.style.gridColumn = `${c0 + 1} / ${c1 + 2}`;
    el.dataset.room = id;
    // Tam adres: CSS değişkenindeki göreli adres stil dosyasının klasörüne göre çözülür
    el.style.setProperty('--room-img', `url("${new URL(`img/${id}.svg`, location.href).href}")`);
    el.innerHTML = `<span class="room-name">${name(id)}</span><span class="room-weapons"></span>` +
      (SECRET_PASSAGES[id] ? `<span class="passage" title="${name(SECRET_PASSAGES[id])}">⤡</span>` : '');
    board.appendChild(el);
    roomEls[id] = el;
  }
  const [cr0, cc0, cr1, cc1] = COURTYARD_RECT;
  const court = document.createElement('div');
  court.className = 'courtyard';
  court.style.gridRow = `${cr0 + 1} / ${cr1 + 2}`;
  court.style.gridColumn = `${cc0 + 1} / ${cc1 + 2}`;
  court.innerHTML = `<span>${name('courtyard')}</span>`;
  board.appendChild(court);

  // Piyon katmanı
  const layer = document.createElement('div');
  layer.className = 'pawn-layer';
  board.appendChild(layer);
  const pawnEls = {};

  let targets = null;
  board.addEventListener('click', (e) => {
    if (!targets) return;
    const roomEl = e.target.closest('.room');
    if (roomEl && targets.rooms.includes(roomEl.dataset.room)) return onRoom(roomEl.dataset.room);
    const cellEl = e.target.closest('.cell');
    if (!cellEl) return;
    const k = Number(cellEl.dataset.k);
    if (targets.cells.includes(k)) return onCell(Math.floor(k / COLS), k % COLS);
    // Küçük ekranlar için: en yakın hedef (2 kare içinde)
    const [r, c] = [Math.floor(k / COLS), k % COLS];
    let best = null, bd = 3;
    for (const tk of targets.cells) {
      const d = Math.abs(Math.floor(tk / COLS) - r) + Math.abs((tk % COLS) - c);
      if (d < bd) { bd = d; best = tk; }
    }
    if (best !== null) onCell(Math.floor(best / COLS), best % COLS);
  });

  function render(state, { activeSuspect } = {}) {
    // Hedefler
    targets = state.targets && state.phase === 'move' ? state.targets : null;
    for (const [k, el] of cells) el.classList.toggle('target', !!targets && targets.cells.includes(k));
    for (const [id, el] of Object.entries(roomEls)) {
      el.classList.toggle('target', !!targets && targets.rooms.includes(id));
      const ws = Object.entries(state.weapons).filter(([, room]) => room === id).map(([w]) => name(w));
      el.querySelector('.room-weapons').textContent = ws.join(' · ');
    }

    // Piyonlar: odadakiler sıra halinde dizilir
    const inRoom = {};
    for (const [s, pos] of Object.entries(state.pawns)) {
      if (pos.room) (inRoom[pos.room] ||= []).push(s);
    }
    for (const [s, pos] of Object.entries(state.pawns)) {
      let el = pawnEls[s];
      if (!el) {
        el = document.createElement('div');
        el.className = 'pawn';
        el.style.setProperty('--pc', SUSPECT_COLOR[s]);
        el.innerHTML = `<div class="stand"><img src="img/${s}.svg" alt="" onerror="this.remove()"><b>${t('initials.' + s)}</b></div>`;
        el.title = name(s);
        layer.appendChild(el);
        pawnEls[s] = el;
      }
      let r, c;
      if (pos.room) {
        const [r0, c0, r1, c1] = ROOM_RECTS[pos.room];
        const i = inRoom[pos.room].indexOf(s);
        const perRow = Math.max(1, c1 - c0 - 1);
        r = r0 + 2.4 + Math.floor(i / 3) * 1.6;
        c = c0 + 1 + (i % 3) * Math.min(1.8, perRow / 3);
        r = Math.min(r, r1 + 0.4);
      } else { r = pos.r + 0.5; c = pos.c + 0.5; }
      el.style.left = pct(c, COLS);
      el.style.top = pct(r, ROWS);
      el.classList.toggle('active', s === activeSuspect);
      el.style.zIndex = Math.round(r * 10);
    }
  }

  function setView(mode) {
    wrap.classList.toggle('tilt', mode === '3d');
  }

  return { render, setView };
}

// ---------- 3D zar ----------
const FACE_ROT = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
export function createDie(container) {
  container.innerHTML = `<div class="die"><div class="cube">${[1, 2, 3, 4, 5, 6].map(n =>
    `<div class="face f${n}">${'<i></i>'.repeat(n)}</div>`).join('')}</div></div>`;
  const cube = container.querySelector('.cube');
  let spins = 0;
  return {
    show(n) {
      spins += 2;
      const [x, y] = FACE_ROT[n];
      cube.style.transform = `rotateX(${x + 360 * spins}deg) rotateY(${y + 360 * spins}deg)`;
    },
  };
}

export { t };
