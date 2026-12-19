// Mirrors the player's view over a lectern and into three stepped banks of seats.
const stageArt = (() => {
  const canvas = document.getElementById('audience');
  const ctx = canvas.getContext('2d');
  // The theatre animates even with Reduce Motion on: the curtain, applause and mic runner are the
  // game's feedback, and they're slow, small pixel steps.
  let currentMood = 'neutral',
    lit = false,
    celebrating = false;
  // Crowd reaction: -1 some frown, 1 scattered applause, 2 half the room, 3 most clap and some stand,
  // 4 everyone on their feet. A burst lasts a few seconds, then the crowd settles back to `base`.
  let base = 0,
    burst = 0,
    burstUntil = 0;
  // Q&A: a mic runner walks in from the side to one seat and hands over a microphone.
  let qa = null;
  const ROWS = { y: [67, 92, 125], s: [1, 1.45, 2], gap: [18, 26, 35] };
  // Q&A timeline (ms): walk over, the asker stands up, the mic is passed across, then the question.
  const WALK_MS = 3200, STAND_MS = 3800, PASS_MS = 4500, HAND_MS = 5300, DONE_MS = 5700;
  const qaTime = () => performance.now() - qa.start;
  // The host: the same staff member walks out with the mic to introduce the lecture, then leaves.
  let host = null;
  const HOST_WALK_MS = 2200, HOST_LEAVE_MS = 1600;
  const walkStep = () => Math.floor(performance.now() / 140) % 2;
  const crowdLevel = () => (performance.now() < burstUntil ? burst : base);
  const CLAP = [0, 0.25, 0.6, 0.9, 1];
  const seat = (id) => {
    const x = Math.sin(id * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };
  const skin = ['#c98973', '#f2be91', '#986953', '#e6ab93', '#ad7864'];
  const hair = ['#442a38', '#5b3641', '#b97654', '#e3be8d', '#362d42'];
  const shirts = ['#427b83', '#915673', '#b67a49', '#705a91', '#63845e', '#ad555d'];
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }
  const hearts = ['101', '111', '111', '010'],
    stars = ['010', '111', '010', '101'];
  function face(x, y, s, id, frame, level) {
    const expression = currentMood;
    const r = seat(id);
    const asking = qa?.id === id && qaTime() >= STAND_MS;
    const holdsMic = asking && qaTime() >= HAND_MS;
    const standing = asking || level >= 4 || (level === 3 && r < 0.35);
    const clapping = !asking && level > 0 && r < CLAP[level];
    let mood = asking ? 'smile' : expression;
    if (clapping && (mood === 'neutral' || mood === 'angry')) mood = 'smile';
    if (level < 0 && r < 0.35) mood = 'angry';
    const bob = celebrating || standing ? Math.floor(((frame + id) % 4) / 2) * 2 : 0;
    y -= bob + (standing ? 5 * s : 0);
    const box = (a, b, w, h, c) => rect(x + a * s, y + b * s, w * s, h * s, c);
    const complexion = skin[id % skin.length],
      jacket = shirts[(id * 7) % shirts.length];
    box(0, 8, 12, standing ? 10 : 5, jacket);
    box(3, 1, 7, 7, complexion);
    box(2, 2, 1, 4, complexion);
    const strands = hair[(id * 3) % 5];
    box(2, 0, 8, 2, strands);
    box(2, 1, 2, 3, strands);
    box(5, 8, 3, 1, complexion);
    if (id % 4 === 0) {
      box(1, 2, 2, 6, strands);
      box(9, 1, 2, 7, strands);
    }
    if (id % 4 === 1) {
      box(4, -1, 4, 2, strands);
      box(7, 1, 2, 2, strands);
    }
    if (id % 4 === 2) {
      box(2, -1, 3, 2, strands);
      box(8, -1, 2, 2, strands);
    }
    box(2, 10, 1, 3, '#50394c');
    box(9, 10, 1, 3, '#50394c');
    if (mood === 'hearts' || mood === 'stars') {
      const sprite = mood === 'hearts' ? hearts : stars;
      for (const eye of [4, 8])
        sprite.forEach((line, b) =>
          [...line].forEach((v, a) => {
            if (v === '1') box(eye + a - 1, b + 3, 1, 1, mood === 'hearts' ? '#ff5493' : '#ffe376');
          }),
        );
    } else {
      if (id % 6 === 0) {
        box(3, 3, 3, 2, '#a5b9af');
        box(7, 3, 3, 2, '#a5b9af');
        box(6, 3, 1, 1, '#493749');
      }
      const blink = (frame + id * 5) % 49 === 0;
      for (const eye of [4, 8]) box(eye, 4, blink ? 2 : 1, 1, '#34273d');
      if (mood === 'angry') {
        box(3, 2, 1, 1, '#492e3e');
        box(4, 3, 1, 1, '#492e3e');
        box(8, 3, 1, 1, '#492e3e');
      }
    }
    box(5, 7, 3, 1, '#753e4c');
    if (mood === 'angry') box(6, 6, 1, 1, '#753e4c');
    if (['smile', 'hearts', 'stars'].includes(mood)) {
      box(4, 6, 1, 1, '#753e4c');
      box(8, 6, 1, 1, '#753e4c');
    }
    if (holdsMic) {
      box(8, 8, 2, 2, complexion);
      box(8, 5, 1.5, 3, '#3b3045');
      box(7.5, 3.5, 2.5, 2, '#e8e0d0');
    } else if (asking) {
      // Standing up, reaching out for the mic.
      box(8, 8, 2, 2, complexion);
    } else if (clapping && !celebrating) {
      const shut = (frame + id) % 2 === 0;
      box(shut ? 4 : 2, 9, 2, 2, complexion);
      box(shut ? 6 : 8, 9, 2, 2, complexion);
    } else if (celebrating) {
      box(-1, 6, 2, 3, jacket);
      box(-1, 5, 2, 1, complexion);
      box(11, 5, 2, 3, jacket);
      box(11, 4, 2, 1, complexion);
    }
  }
  // The scene is 192 pixels tall. A phone's stage is tall and narrow, so rather than blow the scene
  // up, keep at least MIN_W pixels across and fill the extra height above with balcony rows: the
  // view zooms out and shows more of the audience, like a computer screen does.
  const MIN_W = 230;
  let yOff = 0; // how far the 192-pixel scene sits below the canvas top
  function seats(y, s, gap, shift, idBase, frame, level, w) {
    rect(0, y - 5, w, 5, '#825257');
    rect(0, y, w, 42, '#32253d');
    for (let i = -1; i < w / gap + 1; i++) {
      const x = i * gap + shift;
      rect(x + 1, y + 6, gap - 4, 3, '#a36067');
      rect(x, y + 9, gap - 2, 18, '#683249');
      face(x + 1, y - 2 + (i % 2), s, idBase + i, frame, level);
    }
  }
  function draw() {
    const cw = canvas.clientWidth || 384,
      ch = canvas.clientHeight || 192;
    let w = Math.max(1, Math.round((192 * cw) / ch)),
      h = 192;
    if (w < MIN_W) {
      w = MIN_W;
      h = Math.round((MIN_W * ch) / cw);
    }
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const extra = h - 192,
      balcony = Math.floor(extra / 25);
    yOff = extra;
    const frame = Math.floor(performance.now() / 240);
    const level = crowdLevel();
    rect(0, 0, w, h, lit ? '#59334a' : '#31283f');
    for (let i = 0; i < w / 31; i++) {
      rect(i * 31, 12, 4, 60 + extra - 25 * balcony, lit ? '#95546a' : '#4a384d');
      rect(i * 31 + 1, 15, 2, 35, lit ? '#ffca76' : '#a06d64');
    }
    // Warm house lights and stepped brass cornices frame the audience.
    for (let i = 0; i < w / 72; i++) {
      const x = i * 72 + 14;
      rect(x, 24, 8, 2, '#9c6551');
      rect(x + 1, 20, 6, 4, lit ? '#ffe19c' : '#d7a272');
      rect(x + 3, 26, 2, 6, '#9c6551');
    }
    ctx.save();
    ctx.translate(0, extra);
    for (let k = balcony; k >= 1; k--) seats(67 - 25 * k, 1, 18, (k % 2) * 9, (10 + k) * 31, frame, level, w);
    for (let row = 0; row < 3; row++)
      seats(ROWS.y[row], ROWS.s[row], ROWS.gap[row], (row % 2) * 11, (row + 1) * 31, frame, level, w);
    if (qa) runner();
    if (host) hostDraw();
    rect(0, 157, w, 35, '#985b48');
    rect(0, 159, w, 3, '#e2a468');
    for (let i = 0; i < w / 48; i++) {
      rect(i * 48, 163, 2, 29, '#684050');
      rect(i * 48 + 5, 177, 28, 1, '#bd7954');
    }
    const center = w / 2;
    rect(center - 55, 179, 110, 13, '#482e41');
    rect(center - 60, 175, 120, 6, '#d19863');
    rect(center - 56, 173, 112, 2, '#f5cd89');
    rect(center + 15, 159, 2, 15, '#241d30');
    rect(center + 12, 155, 5, 6, '#3b3045');
    rect(center + 12, 154, 4, 2, '#d8c2a3');
    ctx.restore();
  }
  // A staff member: full height, dark shirt and a lanyard. `arm` is the hand nearer `lead`:
  // "down", "reach" (passing the mic) or "mic" (held up to speak). Returns the mic hand's position.
  function staff(x, step, lead, arm) {
    const s = 2,
      ox = x - 6 * s,
      oy = 157 - 26 * s,
      box = (a, b, bw, bh, c) => rect(ox + a * s, oy + b * s, bw * s, bh * s, c);
    const legs = '#1c1626', shirt = '#2b2236', skinTone = '#c98973';
    box(step === 0 ? 2 : step === 1 ? 4 : 3, 17, 2, 9, legs);
    box(step === 0 ? 8 : step === 1 ? 6 : 7, 17, 2, 9, legs);
    box(1, 8, 10, 9, shirt);
    box(6, 9, 1, 5, '#fdce77');
    box(lead ? 0 : 11, 9, 1, 6, shirt);
    box(lead ? 0 : 11, 15, 1, 1, skinTone);
    let hand;
    if (arm === 'reach') {
      box(lead ? 11 : -2, 9, 3, 1, shirt);
      box(lead ? 14 : -3, 9, 1, 1, skinTone);
      hand = { x: ox + (lead ? 11 : 0) * s, y: oy + 11 * s };
    } else if (arm === 'mic') {
      box(lead, 9, 1, 3, shirt);
      box(lead ? 10 : 1, 7, 1, 3, shirt);
      box(lead ? 10 : 1, 6, 1, 1, skinTone);
      hand = { x: ox + (lead ? 10 : 1) * s, y: oy + 2 * s };
    } else {
      box(lead, 9, 1, 6, shirt);
      box(lead, 15, 1, 1, skinTone);
      hand = { x: ox + (lead ? 11 : 0) * s, y: oy + 11 * s };
    }
    box(3, 1, 7, 7, skinTone);
    box(2, 0, 8, 2, '#362d42');
    box(4, 4, 1, 1, '#34273d');
    box(8, 4, 1, 1, '#34273d');
    box(5, 6, 3, 1, '#753e4c');
    return hand;
  }
  const mic = (mx, my, s = 2) => {
    rect(mx, my + 2 * s, s, 3 * s, '#3b3045');
    rect(mx - s / 2, my, 2 * s, 2 * s, '#e8e0d0');
  };
  // The runner walks along the front row, waits for the asker to stand, then passes the mic across
  // in a little arc.
  function runner() {
    const e = qaTime(),
      t = Math.min(1, e / WALK_MS),
      eased = 1 - (1 - t) ** 2,
      x = qa.fromX + (qa.toX - qa.fromX) * eased,
      lead = qa.toX > qa.fromX ? 11 : 0; // the hand nearest the asker
    const from = staff(x, t < 1 ? walkStep() : 2, lead, e >= PASS_MS && e < HAND_MS ? 'reach' : 'down');
    // The mic: in the runner's hand, then flying over, then (drawn by face()) in the asker's.
    if (e < PASS_MS) mic(from.x, from.y - 2);
    else if (e < HAND_MS) {
      const p = (e - PASS_MS) / (HAND_MS - PASS_MS);
      mic(from.x + (qa.micX - from.x) * p, from.y - 2 + (qa.micY - from.y) * p - Math.sin(Math.PI * p) * 16);
    }
    if (e >= DONE_MS && !qa.handed) {
      qa.handed = true;
      qa.done();
    }
  }
  // The host walks in to a spot beside the lectern, speaks into the mic, then walks back out.
  function hostDraw() {
    const now = performance.now();
    let x, step;
    if (!host.leaving) {
      const t = Math.min(1, (now - host.start) / HOST_WALK_MS);
      x = host.fromX + (host.toX - host.fromX) * (1 - (1 - t) ** 2);
      step = t < 1 ? walkStep() : 2;
      if (t >= 1 && !host.arrived) {
        host.arrived = true;
        setTimeout(host.onArrive);
      }
    } else {
      const t = Math.min(1, (now - host.leaveStart) / HOST_LEAVE_MS);
      if (t >= 1) {
        const left = host.onLeave;
        host = null;
        setTimeout(left);
        return;
      }
      x = host.toX + (host.fromX - host.toX) * t * t;
      step = walkStep();
    }
    const hand = staff(x, step, host.fromX < host.toX ? 11 : 0, host.leaving ? 'down' : 'mic');
    mic(hand.x, hand.y - 3);
  }
  function animate() {
    draw();
    if ((qa && !qa.handed) || (host && (!host.arrived || host.leaving))) requestAnimationFrame(animate);
  }

  let timer;
  function refresh() {
    clearInterval(timer);
    draw();
    if (!document.hidden) timer = setInterval(draw, 240);
  }
  new ResizeObserver(draw).observe(canvas);
  document.addEventListener('visibilitychange', refresh);
  refresh();
  return {
    set(look, bright = false, cheer = false) {
      currentMood = look;
      lit = bright;
      celebrating = cheer;
      base = burst = burstUntil = 0;
      draw();
    },
    // Q&A: pick today's seat from `seed`, walk the mic over, and resolve with the point above the
    // asker's head (CSS pixels from the canvas's top left) once they have the mic.
    ask(seed) {
      const w = canvas.width,
        row = seed % 3 === 0 ? 1 : 2,
        gap = ROWS.gap[row],
        s = ROWS.s[row],
        // A seat in the middle fifth of the room, so the asker and runner stay on screen on a phone.
        target = w * (0.4 + 0.2 * seat(seed * 7 + 3)),
        i = Math.round((target - 6 * s - 1 - (row % 2) * 11) / gap),
        x = i * gap + (row % 2) * 11 + 1,
        top = ROWS.y[row] - 2 + (i % 2) - 5 * s,
        center = x + 6 * s,
        // The runner stops on the side nearer the middle, entering from that edge.
        side = center < w / 2 ? 1 : -1;
      return new Promise((done) => {
        qa = {
          id: (row + 1) * 31 + i,
          fromX: side > 0 ? w + 20 : -20,
          toX: center + side * (row === 2 ? 42 : 36),
          start: performance.now(),
          handed: false,
          micX: x + 8 * s,
          micY: top + 4 * s,
          done: () => {
            const scale = canvas.clientWidth / w;
            done({ x: center * scale, y: (top - 3 + yOff) * scale });
          },
        };
        animate();
      });
    },
    endAsk() {
      qa = null;
      host = null;
      draw();
    },
    // The host walks out and resolves with the point above their head (CSS pixels from the
    // canvas's top left) once in place; leave() walks them off and resolves when they're gone.
    introduce() {
      const w = canvas.width,
        toX = Math.round(w / 2 - 30),
        fromLeft = true;
      return new Promise((done) => {
        host = {
          fromX: fromLeft ? -20 : w + 20,
          toX,
          start: performance.now(),
          arrived: false,
          leaving: false,
          onArrive: () => {
            const scale = canvas.clientWidth / w;
            done({ x: toX * scale, y: (157 - 52 - 3 + yOff) * scale });
          },
        };
        animate();
      });
    },
    leave() {
      return new Promise((done) => {
        if (!host) return done();
        host.leaving = true;
        host.leaveStart = performance.now();
        host.onLeave = done;
        animate();
      });
    },
    // A reaction that lasts `ms`, then the crowd settles.
    react(level, ms = 3500) {
      burst = level;
      burstUntil = performance.now() + ms;
      draw();
      setTimeout(draw, ms + 20);
    },
  };
})();

// Hand-lettered five-pixel capitals keep the marquee titles sharp at arcade scale.
function pixelTitle(title, lines) {
  const glyphs = {
    E: [31, 16, 16, 30, 16, 16, 31],
    X: [17, 17, 10, 4, 10, 17, 17],
    P: [30, 17, 17, 30, 16, 16, 16],
    R: [30, 17, 17, 30, 20, 18, 17],
    T: [31, 4, 4, 4, 4, 4, 4],
    L: [16, 16, 16, 16, 16, 16, 31],
    C: [15, 16, 16, 16, 16, 16, 15],
    U: [17, 17, 17, 17, 17, 17, 14],
    Q: [14, 17, 17, 17, 21, 18, 13],
    A: [14, 17, 17, 31, 17, 17, 17],
    '&': [12, 18, 20, 8, 21, 18, 13],
    1: [4, 12, 4, 4, 4, 4, 14],
    2: [14, 17, 1, 2, 4, 8, 31],
    3: [30, 1, 1, 14, 1, 1, 30],
    G: [15, 16, 16, 23, 17, 17, 15],
    O: [14, 17, 17, 17, 17, 17, 14],
    '!': [4, 4, 4, 4, 4, 0, 4],
  };
  const longest = Math.max(...lines.map((w) => w.length)),
    art = document.createElement('canvas');
  art.width = longest * 6 + 1;
  art.height = lines.length * 9;
  art.setAttribute('aria-hidden', 'true');
  // Same pixel size as the seven-letter EXPERT LECTURE title.
  art.style.width = `min(82%, ${Math.round((art.width / 43) * 294)}px)`;
  const c = art.getContext('2d');
  lines.forEach((word, line) => {
    for (const [offset, color] of [
      [1, '#9f5060'],
      [0, '#ffd47a'],
    ]) {
      c.fillStyle = color;
      [...word].forEach((letter, i) =>
        glyphs[letter].forEach((bits, y) => {
          for (let x = 0; x < 5; x++)
            if (bits & (16 >> x))
              c.fillRect((longest - word.length) * 3 + i * 6 + x + offset, line * 9 + y + offset, 1, 1);
        }),
      );
    }
  });
  title.setAttribute('aria-label', lines.join(' '));
  title.replaceChildren(art);
}
pixelTitle(document.querySelector('#lobby h1'), ['EXPERT', 'LECTURE']);
pixelTitle(document.querySelector('#qa-card h1'), ['Q&A']);
