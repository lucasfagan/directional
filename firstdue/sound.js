// First Due: every sound is synthesized with Web Audio. Sound.wake() must run inside a tap or key press.

const Sound = (() => {
  'use strict';
  let ax = null, out = null, on = true, noise = null, L = null, lastBell = 0, lastTrain = -1, lastDrip = 0;

  function wake() {
    try {
      if (!ax) {
        ax = new (window.AudioContext || window.webkitAudioContext)();
        out = ax.createDynamicsCompressor(); out.threshold.value = -16; out.ratio.value = 5;
        const master = ax.createGain(); master.gain.value = 0.9; out.connect(master).connect(ax.destination);
        const n = ax.sampleRate * 2, b = ax.createBuffer(1, n, ax.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; noise = b;
      }
      if (ax.state !== 'running') ax.resume();
    } catch {}
  }
  const ok = () => ax && on && ax.state === 'running';
  function env(g, t, peak, a, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  function tone(f, at, dur, type = 'triangle', vol = 0.2, to = f) {
    if (!ok()) return; const t = ax.currentTime + at, o = ax.createOscillator(), g = ax.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (to !== f) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    env(g, t, vol, 0.008, dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  function hiss(at, dur, freq, q, vol, type = 'bandpass', to = freq) {
    if (!ok()) return; const t = ax.currentTime + at, s = ax.createBufferSource(), f = ax.createBiquadFilter(), g = ax.createGain();
    s.buffer = noise; s.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); if (to !== freq) f.frequency.exponentialRampToValueAtTime(to, t + dur); f.Q.value = q;
    env(g, t, vol, 0.006, dur); s.connect(f).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  // Loops that run for the whole drive; update() steers them.
  function start() {
    stop(); if (!ax) return;
    const mk = (type, f) => { const o = ax.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; }, gain = v => { const g = ax.createGain(); g.gain.value = v; return g; }, filt = (type, f, q = 0.7) => { const b = ax.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }, loop = () => { const s = ax.createBufferSource(); s.buffer = noise; s.loop = true; s.start(); return s; };
    L = { nodes: [] };
    const keep = (...n) => { L.nodes.push(...n); return n[0]; };
    L.siren = keep(mk('sawtooth', 700)); L.sf = filt('bandpass', 1300, 0.6); L.sg = gain(0); L.siren.connect(L.sf).connect(L.sg).connect(out);
    L.e1 = keep(mk('sawtooth', 42)); L.e2 = keep(mk('square', 21)); L.ef = filt('lowpass', 240); L.eg = gain(0); L.e1.connect(L.ef); L.e2.connect(L.ef); L.ef.connect(L.eg).connect(out);
    L.h1 = keep(mk('sawtooth', 311)); L.h2 = keep(mk('sawtooth', 370)); L.h3 = keep(mk('square', 155)); L.hf = filt('lowpass', 1900); L.hg = gain(0); for (const h of [L.h1, L.h2, L.h3]) h.connect(L.hf); L.hf.connect(L.hg).connect(out);
    const n1 = keep(loop()); L.kf = filt('bandpass', 1050, 5); L.kg = gain(0); n1.connect(L.kf).connect(L.kg).connect(out);
    const n2 = keep(loop()); L.rf = filt('lowpass', 1600); L.rg = gain(0); n2.connect(L.rf).connect(L.rg).connect(out);
    const n3 = keep(loop()); L.ff = filt('lowpass', 420); L.fg = gain(0); n3.connect(L.ff).connect(L.fg).connect(out);
    L.t0 = ax.currentTime;
  }
  function stop() { if (!L) return; for (const n of L.nodes) try { n.stop(); } catch {} L = null; }
  const to = (p, v, k = 0.06) => p.setTargetAtTime(v, ax.currentTime, k);

  // s: { siren, speed 0-1, gas, slip, horn, rain, fire 0-1, water 0-1, bell 0-1, train: {n, near} | null }
  function update(s) {
    if (!L || !ax) return;
    const m = on ? 1 : 0, t = ax.currentTime - L.t0;
    const wail = 0.5 - 0.5 * Math.cos(t * Math.PI * 2 / 3.6), yelp = (t * 3.1) % 1;
    to(L.siren.frequency, s.siren ? (s.yelp ? 720 + 760 * yelp : 560 + 780 * wail) : 160, s.siren ? 0.03 : 0.9);
    to(L.sg.gain, m * (s.siren ? (s.horn ? 0.022 : 0.05) : 0), s.siren ? 0.08 : 0.5);
    to(L.e1.frequency, 38 + 74 * s.speed + (s.gas ? 9 : 0), 0.12); to(L.e2.frequency, 19 + 37 * s.speed, 0.12); to(L.ef.frequency, 170 + 420 * s.speed + (s.gas ? 130 : 0), 0.1); to(L.eg.gain, m * (0.05 + 0.055 * s.speed + (s.gas ? 0.02 : 0)));
    to(L.hg.gain, m * (s.horn ? 0.27 : 0), 0.018);
    to(L.kg.gain, m * Math.min(0.16, Math.max(0, s.slip - 26) * 0.0024), 0.04); to(L.kf.frequency, 900 + 300 * s.speed, 0.1);
    to(L.rg.gain, m * (s.rain ? 0.035 : 0) + m * (s.water || 0) * 0.085 + m * (s.hiss || 0) * 0.07, 0.08); to(L.rf.frequency, s.water ? 2400 + 3600 * (s.hiss || 0) : 1500, 0.08);
    to(L.fg.gain, m * (s.fire || 0) * 0.16, 0.2);
    if (s.fire > 0.15 && Math.random() < 0.10) hiss(0, 0.03, 1800 + Math.random() * 1800, 2, 0.10 * s.fire);
    if (s.bell > 0 && ax.currentTime - lastBell > 0.42) { lastBell = ax.currentTime; tone(1180, 0, 0.3, 'triangle', 0.09 * s.bell); tone(1770, 0, 0.2, 'sine', 0.05 * s.bell); }
    if (s.train && s.train.n !== lastTrain) { lastTrain = s.train.n; for (const [at, d] of [[0, 0.7], [0.95, 1.3]]) for (const f of [311, 370, 415, 494]) tone(f, at, d, 'sawtooth', 0.035); }
  }

  const sfx = {
    tones() { tone(620, 0, 0.42, 'sine', 0.16); tone(930, 0.46, 0.5, 'sine', 0.16); },
    tick() { tone(520, 0, 0.09, 'square', 0.07); }, go() { tone(1040, 0, 0.3, 'square', 0.08); },
    crash() { hiss(0, 0.5, 2400, 0.4, 0.6, 'lowpass', 300); tone(130, 0, 0.35, 'sine', 0.55, 38); for (let i = 0; i < 6; i++) hiss(0.08 + i * 0.07 + Math.random() * 0.05, 0.08, 2600 + Math.random() * 3000, 6, 0.16); },
    scrape() { hiss(0, 0.14, 2900 + Math.random() * 900, 3, 0.10); },
    prop(kind) { if (['lamp', 'signal', 'sign', 'meter'].includes(kind)) { tone(740, 0, 0.35, 'triangle', 0.12); tone(1130, 0, 0.25, 'sine', 0.08); } else if (kind === 'cone') tone(300, 0, 0.07, 'triangle', 0.12, 160); else tone(190, 0, 0.14, 'square', 0.1, 90); hiss(0, 0.12, 1500, 1, 0.16); if (kind === 'hydrant') hiss(0.05, 2.2, 3200, 0.5, 0.13); },
    gate() { hiss(0, 0.16, 1200, 1, 0.3); tone(240, 0, 0.12, 'square', 0.1, 120); },
    arrive() { tone(660, 0.05, 0.16, 'triangle', 0.16); tone(880, 0.2, 0.3, 'triangle', 0.16); },
    out() { tone(220, 0, 0.5, 'sawtooth', 0.09, 150); tone(165, 0.45, 0.8, 'sawtooth', 0.09, 90); },
    win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.26, 'triangle', 0.14)); },
    paper() { hiss(0, 0.12, 2600, 0.7, 0.22, 'bandpass', 900); hiss(0.1, 0.09, 1400, 0.8, 0.3); tone(120, 0.1, 0.1, 'sine', 0.2, 70); },
    pen() { hiss(0, 0.07, 4200, 3, 0.12); tone(1250, 0.03, 0.08, 'triangle', 0.09); }, nope() { tone(210, 0, 0.14, 'square', 0.07, 170); },
    stamp() { tone(95, 0, 0.16, 'sine', 0.5, 48); hiss(0, 0.08, 700, 0.8, 0.4, 'lowpass'); hiss(0.2, 0.2, 1800, 0.7, 0.16, 'bandpass', 4200); },
    lost() { tone(520, 0, 0.12, 'square', 0.07, 470); tone(390, 0.14, 0.24, 'square', 0.07, 300); }, skid() { hiss(0, 0.45, 1500, 5, 0.3, 'bandpass', 900); },
    lane() { hiss(0, 0.1, 700, 0.8, 0.09, 'bandpass', 420); }, turn() { tone(880, 0, 0.05, 'square', 0.05); tone(880, 0.13, 0.05, 'square', 0.05); }, dry() { hiss(0, 0.25, 900, 0.7, 0.12, 'bandpass', 300); },
    douse() { hiss(0, 0.7, 5200, 0.6, 0.26, 'highpass', 2200); tone(700, 0, 0.1, 'triangle', 0.08, 900); },
    // The firehouse
    ding(v) { tone(1318, 0, 0.12, 'triangle', 0.17 * v); tone(2637, 0, 0.07, 'sine', 0.09 * v); }, phone() { for (let i = 0; i < 10; i++) tone(i % 2 ? 480 : 440, i * 0.05, 0.06, 'square', 0.045); for (let i = 0; i < 10; i++) tone(i % 2 ? 480 : 440, 0.75 + i * 0.05, 0.06, 'square', 0.045); },
    slide() { hiss(0, 0.75, 2600, 1.4, 0.16, 'bandpass', 900); }, land() { tone(150, 0, 0.12, 'sine', 0.32, 80); hiss(0, 0.07, 900, 0.8, 0.2); }, ouch() { tone(110, 0, 0.26, 'sine', 0.5, 45); hiss(0, 0.2, 1200, 0.6, 0.35, 'lowpass', 300); tone(620, 0.1, 0.35, 'triangle', 0.1, 240); },
    grab(n) { tone([0, 523, 659, 784][n] || 523, 0, 0.12, 'square', 0.08); hiss(0, 0.08, 1700, 1, 0.18); }, squeak() { tone(700, 0, 0.09, 'square', 0.08, 1250); tone(1250, 0.1, 0.12, 'square', 0.08, 640); },
    // The street
    near() { hiss(0, 0.22, 1500, 1.1, 0.2, 'bandpass', 420); }, quack() { for (const a of [0, 0.16, 0.3]) { tone(430, a, 0.1, 'sawtooth', 0.11, 270); hiss(a, 0.08, 900, 3, 0.08); } }, glass() { for (let i = 0; i < 12; i++) tone(1900 + Math.random() * 3400, i * 0.035 + Math.random() * 0.03, 0.16, 'triangle', 0.09); hiss(0, 0.45, 6500, 0.6, 0.32, 'highpass'); }, splat() { for (let i = 0; i < 5; i++) { hiss(i * 0.05, 0.1, 700, 0.8, 0.26, 'lowpass', 220); tone(170, i * 0.05, 0.08, 'sine', 0.16, 80); } },
    burn() { tone(330, 0, 0.12, 'square', 0.05, 220); },
  };
  return { wake, start, stop, update, sfx, get on() { return on; }, set on(v) { on = v; }, pause() { if (ax && ax.state === 'running') ax.suspend(); }, resume() { if (ax && ax.state !== 'running') ax.resume(); } };
})();
