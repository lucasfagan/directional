// Game-show sounds, all synthesized: the answer bell, the strike buzzer, the face-off buzz-in,
// a drum roll while the judge decides, applause, and a short original banjo-and-brass tune.
const sfx = (() => {
  let ctx = null, out = null, muted = false;

  function build(c) {
    ctx = c;
    const squash = ctx.createDynamicsCompressor();
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.9;
    out.connect(squash).connect(ctx.destination);
  }
  // Call from a click or key press so browsers allow sound.
  function unlock() {
    try {
      if (!ctx) build(new (window.AudioContext || window.webkitAudioContext)());
      if (ctx.state === 'suspended') ctx.resume();
    } catch { ctx = null; }
  }
  const mute = (m) => { muted = m; if (out) out.gain.value = m ? 0 : 0.9; };
  const now = () => ctx.currentTime + 0.02;
  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

  function play(buf, at, vol, ...chain) {
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf; g.gain.value = vol;
    [s, ...chain, g, out].reduce((a, b) => (a.connect(b), b));
    s.start(at);
    return s;
  }
  function filter(type, freq, q = 0.7) {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    return f;
  }
  function osc(type, freq, at, len, vol, dest, decay) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.006);
    if (decay) g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    else { g.gain.setValueAtTime(vol, at + len - 0.03); g.gain.linearRampToValueAtTime(0, at + len); }
    o.connect(g).connect(dest);
    o.start(at); o.stop(at + len + 0.02);
  }

  // The bright bell when an answer flips over.
  function ding(at = now()) {
    [[1, 0.6, 1.8], [2, 0.36, 1.3], [3.01, 0.2, 0.8], [4.17, 0.13, 0.5], [5.43, 0.08, 0.25]]
      .forEach(([m, v, len]) => osc('sine', 1318.5 * m, at, len, v, out, true));
  }
  // The strike: a low, harsh, two-tone blare that stops dead.
  function buzz(len = 0.95) {
    const t = now(), lp = filter('lowpass', 2200), g = ctx.createGain();
    g.gain.value = 0.55;
    lp.connect(g).connect(out);
    [[92.5, 0.42], [98, 0.42], [185, 0.24], [196.5, 0.2]].forEach(([f, v]) => osc('sawtooth', f, t, len, v, lp));
    osc('square', 46.25, t, len, 0.3, lp);
  }
  // Someone hit the button at the face-off.
  function buzzIn() {
    const t = now(), lp = filter('lowpass', 3200);
    lp.connect(out);
    [[349.2, 0.16], [440, 0.12], [523.3, 0.1]].forEach(([f, v]) => osc('square', f, t, 0.5, v, lp));
  }
  // Already on the board.
  function again() {
    const t = now();
    osc('triangle', hz(67), t, 0.14, 0.3, out); osc('triangle', hz(62), t + 0.16, 0.24, 0.3, out);
  }

  // Snare roll that swells until it's stopped.
  function roll() {
    const sr = ctx.sampleRate, secs = 12, n = sr * secs, buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    const step = Math.floor(sr / 26);
    for (let h = 0; h < n; h += step) {
      const v = 0.75 + Math.random() * 0.25, from = h + Math.floor(Math.random() * sr * 0.004);
      for (let i = 0; i < step && from + i < n; i++) d[from + i] = (Math.random() * 2 - 1) * v * Math.exp(-i / (sr * 0.012));
    }
    const t = now(), swell = ctx.createGain();
    swell.gain.setValueAtTime(0.15, t);
    swell.gain.linearRampToValueAtTime(1, t + 1.4);
    const s = play(buf, t, 0.4, filter('bandpass', 1500, 0.6), swell);
    return () => { try { s.stop(); } catch { /* already over */ } };
  }

  // A room of people clapping, with a swell and a fade.
  function applause(ms = 2600) {
    const sr = ctx.sampleRate, n = Math.floor(sr * ms / 1000), buf = ctx.createBuffer(2, n, sr);
    const L = buf.getChannelData(0), R = buf.getChannelData(1), len = Math.floor(sr * 0.03);
    for (let p = 0; p < 40; p++) {
      const pan = Math.random(), gap = sr / (4 + Math.random() * 2), tone = 0.25 + Math.random() * 0.5;
      for (let at = Math.random() * sr * 0.35; at < n - len; at += gap * (0.9 + Math.random() * 0.2)) {
        const x = at / n, v = 0.28 * Math.min(1, x * 8) * Math.min(1, (1 - x) * 2.2), i0 = Math.floor(at);
        let low = 0;
        for (let i = 0; i < len; i++) {
          low += tone * ((Math.random() * 2 - 1) - low);
          const s = low * v * Math.exp(-i / (sr * 0.006));
          L[i0 + i] += s * (1 - pan * 0.7); R[i0 + i] += s * (0.3 + pan * 0.7);
        }
      }
    }
    play(buf, now(), 2.4, filter('highpass', 500));
  }

  // ---------- The tune ----------
  const strings = new Map();
  function pluck(midi, at, vol, bright = 0.5) { // Karplus-Strong string
    const key = midi + '/' + bright;
    if (!strings.has(key)) {
      const sr = ctx.sampleRate, n = Math.floor(sr * 0.7), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
      const period = Math.round(sr / hz(midi));
      for (let i = 0; i < period; i++) d[i] = Math.random() * 2 - 1;
      for (let i = period; i < n; i++) d[i] = 0.994 * (bright * d[i - period] + (1 - bright) * d[Math.max(0, i - period - 1)]);
      for (let i = n - 800; i < n; i++) d[i] *= (n - i) / 800;
      strings.set(key, buf);
    }
    play(strings.get(key), at, vol);
  }
  function brass(notes, at, len, vol) {
    const lp = filter('lowpass', 500, 1.2);
    lp.frequency.setValueAtTime(500, at);
    lp.frequency.linearRampToValueAtTime(2600, at + 0.05);
    lp.frequency.linearRampToValueAtTime(1300, at + len);
    lp.connect(out);
    notes.forEach((m) => { osc('sawtooth', hz(m), at, len, vol, lp); osc('sawtooth', hz(m) * 1.004, at, len, vol * 0.7, lp); });
  }
  const CHORDS = { G: [43, [67, 71, 74, 79]], C: [48, [67, 72, 76, 79]], D: [50, [66, 69, 74, 78]] };
  const ROLL = [0, 2, 3, 1, 2, 3, 0, 3]; // banjo picking pattern
  function tune(bars) {
    const beat = 60 / 152, t0 = now();
    bars.forEach((name, b) => {
      const [bass, ch] = CHORDS[name], t = t0 + b * beat * 2;
      ROLL.forEach((n, i) => pluck(ch[n], t + i * beat / 4, i % 3 ? 0.3 : 0.42));
      pluck(bass, t, 0.6, 0.7); pluck(bass + 7, t + beat, 0.5, 0.7);
      brass(ch.slice(0, 3).map((m) => m - 12), t + beat * 0.5, beat * 0.3, 0.06);
      brass(ch.slice(0, 3).map((m) => m - 12), t + beat * 1.25, beat * 0.5, 0.06);
    });
    const end = t0 + bars.length * beat * 2;
    brass([55, 62, 67, 71], end, 0.7, 0.07);
    pluck(43, end, 0.7, 0.7); pluck(79, end, 0.4);
  }
  const theme = () => tune(['G', 'G', 'C', 'G', 'D', 'C', 'G', 'D']);
  const sting = () => tune(['G', 'D']);
  function win() { tune(['C', 'D']); applause(3400); }

  // Every sound is a no-op until unlock() has run.
  const safe = (f) => (...a) => { if (ctx) try { return f(...a); } catch (e) { console.warn(e); } };
  return {
    unlock, mute, _build: build,
    ding: safe(() => ding()), buzz: safe(() => buzz()), buzzIn: safe(buzzIn), again: safe(again),
    roll: safe(roll), applause: safe(applause), theme: safe(theme), sting: safe(sting), win: safe(win),
  };
})();
