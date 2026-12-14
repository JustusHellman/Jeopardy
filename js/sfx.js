// Tiny synthesized sound effects (no audio files needed).
let ctx = null;
export function audioCtx() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
export const audioReady = () => ctx && ctx.state === 'running';

function tone(freq, start, dur, { type = 'sine', vol = 0.2, slide } = {}) {
  const c = audioCtx(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, c.currentTime + start);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, c.currentTime + start + dur);
  g.gain.setValueAtTime(0, c.currentTime + start);
  g.gain.linearRampToValueAtTime(vol, c.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + start + dur);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + start); o.stop(c.currentTime + start + dur + 0.05);
}

export const sfx = {
  buzz() { tone(660, 0, 0.12, { type: 'square', vol: 0.12 }); tone(990, 0.1, 0.18, { type: 'square', vol: 0.1 }); },
  correct() { tone(523, 0, 0.12); tone(659, 0.1, 0.12); tone(784, 0.2, 0.25); },
  wrong() { tone(220, 0, 0.35, { type: 'sawtooth', vol: 0.1, slide: 140 }); },
  timesUp() { [0, 0.25, 0.5].forEach(t => tone(300, t, 0.18, { type: 'square', vol: 0.12 })); },
  dailyDouble() { tone(200, 0, 0.8, { type: 'triangle', vol: 0.25, slide: 1200 }); tone(1200, 0.8, 0.4, { vol: 0.15 }); },
  reveal() { tone(880, 0, 0.08, { vol: 0.1 }); },
  armed() { tone(1046, 0, 0.06, { vol: 0.08 }); },
  tick() { tone(1800, 0, 0.03, { type: 'square', vol: 0.05 }); },
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.14, 0.3, { type: 'triangle', vol: 0.2 })); },
};

// ---------------- personal buzzer sounds (synthesized, so no files needed)
function noise(start, dur, { vol = 0.2, freq = 1200, q = 1 } = {}) {
  const c = audioCtx(); if (!c) return;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(c.destination);
  src.start(c.currentTime + start);
}

export const BUZZ_SOUNDS = {
  ding:    { label: '🔔 Ding',     play() { tone(1318, 0, 0.5, { vol: 0.25 }); tone(2637, 0, 0.3, { vol: 0.06 }); } },
  classic: { label: '📟 Buzzer',   play() { tone(220, 0, 0.45, { type: 'square', vol: 0.12 }); tone(223, 0, 0.45, { type: 'sawtooth', vol: 0.08 }); } },
  horn:    { label: '📯 Horn',     play() { [0, 0.18].forEach(t => { tone(311, t, 0.16, { type: 'sawtooth', vol: 0.15 }); tone(392, t, 0.16, { type: 'sawtooth', vol: 0.1 }); }); } },
  laser:   { label: '🔫 Laser',    play() { tone(1800, 0, 0.35, { type: 'square', vol: 0.1, slide: 120 }); } },
  boing:   { label: '🦘 Boing',    play() { tone(150, 0, 0.5, { type: 'sine', vol: 0.3, slide: 600 }); tone(600, 0.15, 0.3, { vol: 0.1, slide: 300 }); } },
  coin:    { label: '🪙 Coin',     play() { tone(988, 0, 0.08, { type: 'square', vol: 0.1 }); tone(1319, 0.08, 0.35, { type: 'square', vol: 0.1 }); } },
  quack:   { label: '🦆 Quack',    play() { [0, 0.2].forEach(t => { tone(420, t, 0.15, { type: 'sawtooth', vol: 0.15, slide: 250 }); noise(t, 0.12, { freq: 900, q: 3, vol: 0.3 }); }); } },
  siren:   { label: '🚨 Siren',    play() { tone(600, 0, 0.3, { type: 'triangle', vol: 0.2, slide: 1200 }); tone(1200, 0.3, 0.3, { type: 'triangle', vol: 0.2, slide: 600 }); } },
  drum:    { label: '🥁 Ba-dum-tss', play() { tone(120, 0, 0.15, { vol: 0.4, slide: 60 }); tone(160, 0.15, 0.15, { vol: 0.35, slide: 80 }); noise(0.32, 0.4, { freq: 7000, q: 0.7, vol: 0.4 }); } },
  robot:   { label: '🤖 Robot',    play() { [523, 392, 659].forEach((f, i) => tone(f, i * 0.1, 0.09, { type: 'square', vol: 0.08 })); } },
  trumpet: { label: '🎺 Fanfare',  play() { [392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.09, i === 3 ? 0.35 : 0.1, { type: 'sawtooth', vol: 0.08 })); } },
  cat:     { label: '🐱 Meow',     play() { tone(700, 0, 0.45, { type: 'triangle', vol: 0.18, slide: 1100 }); tone(1100, 0.25, 0.25, { type: 'triangle', vol: 0.12, slide: 500 }); } },
  whistle: { label: '😗 Whistle',  play() { tone(1400, 0, 0.18, { vol: 0.2, slide: 2200 }); tone(2200, 0.2, 0.35, { vol: 0.2, slide: 1500 }); } },
  pop:     { label: '🫧 Pop',      play() { tone(400, 0, 0.08, { vol: 0.4, slide: 1400 }); noise(0, 0.05, { freq: 2500, q: 2, vol: 0.3 }); } },
  chime:   { label: '✨ Chime',    play() { [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, i * 0.07, 0.5, { vol: 0.12 })); } },
  cowbell: { label: '🐄 Cowbell',  play() { [0, 0.22].forEach(t => { tone(540, t, 0.25, { type: 'square', vol: 0.08 }); tone(800, t, 0.25, { type: 'square', vol: 0.06 }); }); } },
  gong:    { label: '🥢 Gong',     play() { [110, 165, 220, 277].forEach((f, i) => tone(f, 0, 1.4 - i * 0.2, { vol: 0.16 - i * 0.03 })); noise(0, 0.15, { freq: 400, q: 1, vol: 0.4 }); } },
  kazoo:   { label: '🎉 Kazoo',    play() { tone(330, 0, 0.18, { type: 'sawtooth', vol: 0.12 }); tone(440, 0.18, 0.32, { type: 'sawtooth', vol: 0.12, slide: 470 }); } },
  zap:     { label: '⚡ Zap',      play() { tone(3000, 0, 0.12, { type: 'sawtooth', vol: 0.08, slide: 200 }); noise(0, 0.12, { freq: 4000, q: 1, vol: 0.25 }); } },
  tada:    { label: '🎊 Ta-da!',   play() { tone(523, 0, 0.12, { type: 'triangle', vol: 0.2 }); [523, 659, 784].forEach(f => tone(f, 0.14, 0.5, { type: 'triangle', vol: 0.13 })); } },
};
export const SOUND_IDS = Object.keys(BUZZ_SOUNDS);
export function playBuzz(id) { audioCtx(); (BUZZ_SOUNDS[id] || BUZZ_SOUNDS.ding).play(); }
