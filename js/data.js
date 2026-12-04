// Şato Gizemi – sabit oyun verisi (kimlikler; isimler dil dosyasından gelir)

export const SUSPECTS = ['s_red', 's_blue', 's_purple', 's_green', 's_orange', 's_white'];
export const WEAPONS = ['w_cup', 'w_sword', 'w_crossbow', 'w_axe', 'w_scarf', 'w_orb'];
export const ROOMS = ['r_tower', 'r_library', 'r_music', 'r_gallery', 'r_alchemy',
  'r_banquet', 'r_armory', 'r_throne', 'r_cellar'];
export const ALL_CARDS = [...SUSPECTS, ...WEAPONS, ...ROOMS];

export const CARD_TYPE = Object.fromEntries([
  ...SUSPECTS.map(c => [c, 'suspect']),
  ...WEAPONS.map(c => [c, 'weapon']),
  ...ROOMS.map(c => [c, 'room']),
]);

export const SUSPECT_COLOR = {
  s_red: '#b3362b', s_blue: '#2f5d8a', s_purple: '#6b3f8c',
  s_green: '#3d7a45', s_orange: '#c7722a', s_white: '#e9e2d0',
};

// Tahta: 25 satır (r 0..24) × 24 sütun (c 0..23)
export const ROWS = 25;
export const COLS = 24;

// Oda dikdörtgenleri: [r0, c0, r1, c1] (dahil)
export const ROOM_RECTS = {
  r_tower:   [0, 0, 5, 5],
  r_library: [0, 9, 5, 14],
  r_music:   [0, 18, 5, 23],
  r_gallery: [8, 0, 11, 5],
  r_alchemy: [13, 0, 16, 5],
  r_banquet: [8, 17, 16, 23],
  r_armory:  [19, 0, 24, 5],
  r_throne:  [18, 9, 24, 14],
  r_cellar:  [19, 18, 24, 23],
};
export const COURTYARD_RECT = [9, 9, 15, 14];

// Kapılar: odanın önündeki koridor karesi (bu kareden 1 adımda odaya girilir)
export const DOORS = {
  r_tower:   [[6, 2], [3, 6]],
  r_library: [[6, 11], [3, 8], [3, 15]],
  r_music:   [[6, 20], [2, 17]],
  r_gallery: [[9, 6], [7, 3]],
  r_alchemy: [[14, 6], [17, 2]],
  r_banquet: [[10, 16], [14, 16], [7, 20], [17, 20]],
  r_armory:  [[18, 3], [21, 6]],
  r_throne:  [[17, 11], [21, 8], [21, 15]],
  r_cellar:  [[18, 20], [21, 17]],
};

export const SECRET_PASSAGES = {
  r_tower: 'r_cellar', r_cellar: 'r_tower',
  r_music: 'r_armory', r_armory: 'r_music',
};

// Başlangıç kareleri (tahta kenarında koridor)
export const STARTS = {
  s_red: [0, 7], s_blue: [0, 16], s_purple: [7, 23],
  s_green: [24, 16], s_orange: [24, 7], s_white: [12, 0],
};

const inRect = (r, c, [r0, c0, r1, c1]) => r >= r0 && r <= r1 && c >= c0 && c <= c1;

// Her kare: null (koridor) | oda kimliği | 'courtyard'
export const CELL = Array.from({ length: ROWS }, (_, r) =>
  Array.from({ length: COLS }, (_, c) => {
    for (const [id, rect] of Object.entries(ROOM_RECTS)) if (inRect(r, c, rect)) return id;
    if (inRect(r, c, COURTYARD_RECT)) return 'courtyard';
    return null;
  }));

export const isCorridor = (r, c) =>
  r >= 0 && r < ROWS && c >= 0 && c < COLS && CELL[r][c] === null;

export const key = (r, c) => r * COLS + c;
export const unkey = k => [Math.floor(k / COLS), k % COLS];

// Koridor karesi → girilebilen odalar
export const DOOR_AT = {};
for (const [room, list] of Object.entries(DOORS)) {
  for (const [r, c] of list) {
    if (!isCorridor(r, c)) throw new Error(`Kapı koridorda değil: ${room} ${r},${c}`);
    (DOOR_AT[key(r, c)] ||= []).push(room);
  }
}
for (const [s, [r, c]] of Object.entries(STARTS)) {
  if (!isCorridor(r, c)) throw new Error(`Başlangıç koridorda değil: ${s}`);
}
