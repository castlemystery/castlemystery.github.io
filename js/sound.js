// Şato Gizemi – ses efektleri ve arka plan müziği (Web Audio ile üretilir, dosya gerekmez).
// Müzik için ileride CC0 lisanslı bir dosya seçilirse playMusicFile() ile değiştirilebilir.

let ctx = null, master = null, musicGain = null, musicTimer = null, droneOsc = [];
const settings = { sfx: true, music: true };
try { Object.assign(settings, JSON.parse(localStorage.getItem('cm_sound') || '{}')); } catch {}

export const soundSettings = () => ({ ...settings });
export function setSound(key, on) {
  settings[key] = on;
  try { localStorage.setItem('cm_sound', JSON.stringify(settings)); } catch {}
  if (key === 'music') on ? startMusic() : stopMusic();
}

/** Tarayıcılar sesi ancak bir dokunuştan sonra açar: ilk tıklamada çağrılır. */
export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
  musicGain = ctx.createGain(); musicGain.gain.value = 0; musicGain.connect(master);
  if (settings.music) startMusic();
}

function noise(dur) {
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  return src;
}
function env(node, t0, a, peak, d, out = master) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  node.connect(g); g.connect(out);
  return g;
}
function tone(freq, t0, dur, type = 'sine', peak = 0.25, out = master) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t0);
  env(o, t0, 0.01, peak, dur, out);
  o.start(t0); o.stop(t0 + dur + 0.05);
  return o;
}
function burst(t0, dur, freq, q, peak) {
  const n = noise(dur + 0.05);
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  n.connect(f); env(f, t0, 0.003, peak, dur);
  n.start(t0); n.stop(t0 + dur + 0.05);
  return f;
}

const SFX = {
  // zar: tahta masada birkaç sekme
  dice() {
    const t = ctx.currentTime;
    [0, .09, .17, .26, .37, .5].forEach((dt, i) => burst(t + dt, .05, 1800 - i * 150, 3, .5 - i * .06));
  },
  // adım / piyon taşıma
  step() { const t = ctx.currentTime; burst(t, .06, 600, 2, .35); burst(t + .08, .05, 500, 2, .25); },
  // kapı gıcırtısı: odaya giriş
  door() {
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, t); o.frequency.linearRampToValueAtTime(380, t + .35); o.frequency.linearRampToValueAtTime(260, t + .6);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 8;
    o.connect(f); env(f, t, .05, .12, .6); o.start(t); o.stop(t + .7);
    burst(t + .62, .12, 180, 1, .4);
  },
  // gizli geçit: taş sürtünmesi
  passage() {
    const t = ctx.currentTime;
    const n = noise(1.1); const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(200, t); f.frequency.linearRampToValueAtTime(900, t + .5); f.frequency.linearRampToValueAtTime(150, t + 1);
    n.connect(f); env(f, t, .2, .5, .9); n.start(t); n.stop(t + 1.1);
  },
  // kart çevirme
  card() { const t = ctx.currentTime; burst(t, .04, 3000, 1.5, .35); burst(t + .05, .05, 2200, 1.5, .2); },
  // tahmin: gizemli iki nota
  suggest() { const t = ctx.currentTime; tone(392, t, .4, 'triangle', .18); tone(466, t + .18, .6, 'triangle', .16); },
  // kimse kart gösteremedi
  nobody() { const t = ctx.currentTime; [523, 622, 740].forEach((f, i) => tone(f, t + i * .12, .5, 'sine', .15)); },
  // yanlış suçlama
  wrong() { const t = ctx.currentTime; tone(196, t, .5, 'sawtooth', .12); tone(185, t + .25, .8, 'sawtooth', .12); },
  // zarf açılışı / kazanma
  win() { const t = ctx.currentTime; [392, 494, 587, 784].forEach((f, i) => tone(f, t + i * .14, .9, 'triangle', .2)); },
  lose() { const t = ctx.currentTime; [392, 349, 311, 262].forEach((f, i) => tone(f, t + i * .18, .8, 'triangle', .16)); },
  // sıra sende
  turn() { const t = ctx.currentTime; tone(880, t, .25, 'sine', .12); tone(1175, t + .12, .35, 'sine', .1); },
};

export function play(name) {
  if (!settings.sfx || !ctx || !SFX[name]) return;
  try { SFX[name](); } catch {}
}

// ---------- Arka plan müziği: yavaş, gizemli bir minör döngü ----------
const SCALE = [146.83, 174.61, 196.0, 220.0, 233.08, 261.63, 293.66]; // Re minör
function startMusic() {
  if (!ctx || musicTimer) return;
  musicGain.gain.cancelScheduledValues(ctx.currentTime);
  musicGain.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 2);
  // Alçak dron
  droneOsc = [73.42, 110].map(f => {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const g = ctx.createGain(); g.gain.value = 0.18; o.connect(g); g.connect(musicGain); o.start();
    return o;
  });
  let i = 0;
  const pattern = [0, 2, 4, 3, 1, 4, 2, 6, 5, 4, 2, 0];
  musicTimer = setInterval(() => {
    if (!ctx) return;
    const t = ctx.currentTime;
    const f = SCALE[pattern[i % pattern.length]] * (i % 24 < 12 ? 2 : 1);
    tone(f, t, 2.2, 'triangle', 0.22, musicGain);
    if (i % 4 === 0) tone(f / 2, t, 3, 'sine', 0.18, musicGain);
    i++;
  }, 1400);
}
function stopMusic() {
  if (!musicTimer) return;
  clearInterval(musicTimer);
  musicGain.gain.linearRampToValueAtTime(0, ctx.currentTime + 1);
  const d = droneOsc; droneOsc = [];
  setTimeout(() => d.forEach(o => { try { o.stop(); } catch {} }), 1200);
  musicTimer = null;
}
