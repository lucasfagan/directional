// Expert Lecture (Directional edition). The page is static; the `lecture` Supabase Edge Function
// transcribes ~10 s audio pieces while you talk and grades the finished transcript.

const SUPABASE_URL = 'https://qnlzjddurxpfszhitreb.supabase.co';
const SUPABASE_KEY = 'sb_publishable_s0MLm4hC1PUsCwAK4HszUg_lLCQWmau';
const REFEREE = SUPABASE_URL + '/functions/v1/lecture/';
// Shared `scores` table; see CLAUDE.md for the other games' offsets. Percentile scores (from Dec 18,
// 2026) post at +1100000; the earlier 0-100 knowledge scores stay at +1000000.
const STATS_DAY_OFFSET = 1100000;
const OLD_STATS_DAY_OFFSET = 1000000;
const LAUNCH_UTC = Date.UTC(2026, 11, 17); // Dec 17, 2026 (Eastern) = lecture #1
const PUZZLE_TZ = 'America/New_York';
const ARCHIVE_DAYS = 7;
// Seconds on stage. The audience decides on a standing ovation from the first VERDICT_AT seconds,
// late enough to judge most of the lecture and early enough to have the verdict by 60.
const VERDICT_AT = 48, LENGTH = 60, ENCORE = 90;
const ANSWER = 15; // seconds to answer the audience question

const params = new URLSearchParams(location.search);
const TEST = params.has('test');
const TEST_AUDIO = TEST && params.get('audio'); // ?test&audio=URL plays a file instead of the mic (QA)

const HISTORY_KEY = 'expertlecture_v1';
const startedKey = (d) => 'expertlecture_started_' + d;
const postedKey = (d) => 'expertlecture_posted_' + d;

// The score is a percentile: where the lecture ranks among everyday adults given the same subject.
const TIERS = [
  { min: 1, emoji: '🤐', name: 'Tongue-tied', note: 'Little or nothing relevant.' },
  { min: 20, emoji: '🌱', name: 'Beginner', note: 'A loose idea, short of what most people would say.' },
  { min: 40, emoji: '🙂', name: 'Typical', note: 'About what the average person could say.' },
  { min: 60, emoji: '📓', name: 'Well-read', note: 'The basic idea plus some correct specifics.' },
  { min: 80, emoji: '🎓', name: 'Sharp', note: 'Explains how and why it works; most people couldn’t.' },
  { min: 90, emoji: '🔬', name: 'Specialist', note: 'Depth and precision few people have.' },
  { min: 97, emoji: '🏛️', name: 'Expert', note: 'The talk a genuine expert would give.' },
];
// Results graded before the switch were a 0-100 knowledge level.
const OLD_TIERS = [
  { min: 0, emoji: '🤐', name: 'Speechless' },
  { min: 10, emoji: '🖍️', name: 'Elementary schooler' },
  { min: 25, emoji: '🎒', name: 'Middle schooler' },
  { min: 40, emoji: '📓', name: 'High schooler' },
  { min: 55, emoji: '🎓', name: 'College student' },
  { min: 70, emoji: '🔬', name: 'Specialist' },
  { min: 85, emoji: '🏛️', name: 'Expert' },
];
const isPct = (entry) => entry.scale === 'pct';
const tiersFor = (entry) => (isPct(entry) ? TIERS : OLD_TIERS);
const tierIndex = (score, tiers = TIERS) => tiers.reduce((best, t, i) => (score >= t.min ? i : best), 0);
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
// "92nd percentile" for new results, "44/100" for old ones.
const scoreLabel = (entry) => (isPct(entry) ? `${ordinal(entry.score)} percentile` : `${entry.score}/100`);
// 0-100 on either scale, for the audience's mood: a percentile of 50 is an ordinary talk.
const strength = (entry) => (isPct(entry) ? entry.score : Math.min(99, entry.score + 20));

const byId = (id) => document.getElementById(id);
const statusLine = byId('status');

// ---------- Days and prompts ----------
function tzNow(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: PUZZLE_TZ, year: 'numeric', month: 'numeric', day: 'numeric',
  }).formatToParts(d);
  const get = (type) => +parts.find((p) => p.type === type).value;
  return { year: get('year'), month: get('month'), day: get('day') };
}
function currentDayIndex() {
  const t = tzNow();
  return Math.max(0, Math.floor((Date.UTC(t.year, t.month - 1, t.day) - LAUNCH_UTC) / 86400000));
}
const today = currentDayIndex();
const promptFor = (d) => PROMPTS[d % PROMPTS.length];
const dayLabel = (d) =>
  new Date(LAUNCH_UTC + d * 86400000).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
  });

// ---------- Storage ----------
function lsGet(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
function lsSet(key, value) {
  if (TEST) return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
const history = () => lsGet(HISTORY_KEY, {});

// ---------- Game state ----------
let state = 'lobby'; // lobby, setup, recording, grading, done
let operation = 0; // bumps to cancel stale async work
let playDay = today; // which day's prompt is on stage
let prompt = null;
let context, stream, source, capture, rate;
let raw, captured, limit, cutAt, chunks, openingCut, encoreResult, encoreAsked;
// Q&A: `phase` is 'lecture' or 'answer'; `stopAt` is the sample where the current phase ends.
let phase, stopAt, lectureEnd, lecturePieces, question;
let lastEntry = null;

const micTrack = () => stream?.getAudioTracks()[0];

function releaseMic() {
  if (capture) {
    capture.port.onmessage = null;
    capture.disconnect();
    capture = null;
  }
  if (source?.stop) try { source.stop(); } catch {}
  source = null;
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  if (context) {
    context.close().catch(() => {});
    context = null;
  }
  byId('mic-level').value = 0;
}
function indicate(label, recording) {
  byId('rec').textContent = (recording ? '● ' : '') + label;
  byId('rec').classList.toggle('recording', recording);
}
function toast(text) {
  const el = byId('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 2200);
}

// ---------- Audio pieces ----------
// Average native-rate samples down to 16 kHz mono 16-bit PCM in a WAV container.
function wav(start, end) {
  const step = rate / 16000;
  const count = Math.floor((end - start) / step);
  const buffer = new ArrayBuffer(44 + 2 * count);
  const view = new DataView(buffer);
  const tag = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, 36 + count * 2, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) {
    const a = start + Math.floor(i * step), b = Math.max(a + 1, start + Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = a; j < b; j++) sum += raw[j];
    view.setInt16(44 + 2 * i, Math.round(Math.max(-1, Math.min(1, sum / (b - a))) * 32767), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

// The quietest 100 ms between `from` and `to`, so pieces end between words.
function quietestCut(from, to) {
  const win = Math.round(rate * 0.1), hop = Math.round(rate * 0.05);
  let best = to, bestEnergy = Infinity;
  for (let s = from; s + win <= to; s += hop) {
    let e = 0;
    for (let j = s; j < s + win; j += 4) e += raw[j] * raw[j];
    if (e < bestEnergy) (bestEnergy = e), (best = s + (win >> 1));
  }
  return best;
}

async function transcribePiece(piece) {
  let peak = 0;
  for (let j = piece.start; j < piece.end; j += 8) peak = Math.max(peak, Math.abs(raw[j]));
  if (peak < 0.008 || piece.end - piece.start < rate * 0.3) return '';
  const before = chunks[piece.index - 1]?.text;
  const contextText = `Lecture: ${prompt.text}.` + (before ? ' ' + before.slice(-400) : '');
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const form = new FormData();
      form.append('file', piece.audio, 'piece.wav');
      form.append('context', contextText);
      const res = await fetch(REFEREE + 'transcribe', { method: 'POST', body: form });
      const data = await res.json().catch(() => null);
      if (res.ok && data) return data.text || '';
      lastError = new Error(data?.error || 'Transcription failed');
      if (res.status === 429 || res.status === 400) break;
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
  }
  throw lastError;
}
function startPiece(piece) {
  piece.promise = transcribePiece(piece).then((text) => {
    // Drop sound tags such as "(applause)" that the clapping sound effects can cause.
    piece.text = String(text || '').replace(/[\[(][^\])]*[\])]/g, ' ').replace(/\s+/g, ' ').trim();
    audienceReacts(piece);
    return text;
  });
  piece.promise.catch(() => {}); // awaited later; don't report as unhandled
}

// The audience reacts to each piece as soon as it is transcribed: frowns, scattered applause,
// half the room, or most of it with some people standing.
// Every audience reaction also plays its applause (or nothing, for a frown).
function cheer(level, ms) {
  sfx.applause(level, ms);
  stageArt.react(level, ms);
}
async function audienceReacts(piece) {
  const id = operation;
  if (state !== 'recording' || !piece.text) return;
  const earlier = chunks.slice(0, piece.index).map((p) => p.text || '').join(' ').trim();
  try {
    const { level } = await api('react', { prompt, earlier, latest: piece.text });
    if (id === operation && state === 'recording' && level) cheer(level, level > 0 ? 3500 : 2500);
  } catch {}
}
function sendPiece(end) {
  if (end <= cutAt) return;
  const piece = { index: chunks.length, start: cutAt, end, text: null };
  piece.audio = wav(piece.start, piece.end);
  chunks.push(piece);
  cutAt = end;
  startPiece(piece);
}
async function transcriptOf(pieces) {
  await Promise.all(pieces.map((p) => p.promise));
  return pieces.map((p) => p.text).filter(Boolean).join(' ').trim();
}

async function api(route, body) {
  const res = await fetch(REFEREE + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error || 'Could not reach the judges.');
  return data;
}

// ---------- Standing ovation at 60 seconds ----------
// The verdict on the first 48 seconds is held until the minute is up; receive() then either gives
// the ovation and 30 more seconds or ends the lecture.
async function askEncore() {
  const id = operation;
  try {
    const opening = chunks.filter((p) => p.end <= openingCut);
    const transcript = await transcriptOf(opening);
    if (id !== operation) return;
    const verdict = await api('encore', { prompt, transcript });
    if (id !== operation) return;
    encoreResult = verdict;
  } catch {
    if (id === operation) encoreResult = { encore: false, reason: '' };
  }
}
function standingOvation() {
  limit = ENCORE;
  stopAt = ENCORE * rate;
  byId('cheer').hidden = false;
  byId('cheer-reason').textContent = 'You’re cooking, keep it up!';
  stageArt.set('smile', true);
  cheer(4, 5000);
  statusLine.textContent = 'Standing ovation! The audience wants 30 more seconds.';
}

// End early takes two taps, so a stray tap doesn't end the lecture.
byId('end-early').onclick = () => {
  const button = byId('end-early');
  if (state !== 'recording') return;
  if (button.classList.contains('armed')) return finish();
  button.classList.add('armed');
  button.textContent = 'Tap again to end';
  clearTimeout(button.timer);
  button.timer = setTimeout(resetEndEarly, 3000);
};
function resetEndEarly() {
  const button = byId('end-early');
  clearTimeout(button.timer);
  button.classList.remove('armed');
  button.textContent = 'End early';
}

function receive(block) {
  if (state !== 'recording') return;
  const before = captured;
  const length = Math.min(block.length, stopAt - captured);
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(block[i]));
  byId('mic-level').value = Math.min(1, peak * 4);
  raw.set(block.subarray(0, length), captured);
  captured += length;
  const end = phase === 'lecture' ? Math.min(stopAt, limit * rate) : stopAt;
  const left = Math.max(0, Math.ceil((end - captured) / rate));
  byId('clock').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  byId('clock').classList.toggle('low', left <= 10);

  if (playDay === today && !TEST && before < 10 * rate && captured >= 10 * rate) lsSet(startedKey(today), true);

  if (phase === 'lecture' && !encoreAsked && captured >= VERDICT_AT * rate) {
    encoreAsked = true;
    openingCut = quietestCut(Math.max(cutAt + rate, (VERDICT_AT - 2) * rate), captured);
    sendPiece(openingCut);
    askEncore();
  } else if (captured - cutAt >= 8 * rate) {
    sendPiece(quietestCut(cutAt + 5 * rate, captured));
  }
  if (phase === 'lecture' && limit === LENGTH && captured >= LENGTH * rate) {
    if (encoreResult?.encore) return standingOvation();
    // Still deciding: keep the mic open up to 3 more seconds (the clock stays at 0:00).
    if (encoreAsked && !encoreResult && captured < (LENGTH + 3) * rate) {
      stopAt = (LENGTH + 3) * rate;
      return;
    }
    return finish();
  }
  if (captured >= stopAt) finish();
}

// ---------- Start ----------
byId('start').onclick = async () => {
  sfx.unlock();
  if (state !== 'lobby') return;
  if (playDay === today && !TEST && lockedToday()) return showLock();
  const id = ++operation;
  byId('theatre').classList.add('live-game');
  byId('start').disabled = true;
  state = 'setup';
  try {
    if (!window.AudioWorkletNode) throw new Error('Use a browser with microphone support.');
    context = new AudioContext();
    const resumed = context.resume();
    rate = context.sampleRate;
    await context.audioWorklet.addModule('capture.js');
    capture = new AudioWorkletNode(context, 'lecture-capture');
    const mute = context.createGain();
    mute.gain.value = 0;
    if (TEST_AUDIO) {
      statusLine.textContent = 'Loading test audio…';
      capture.connect(mute).connect(context.destination);
      await playTestAudio(TEST_AUDIO, false);
      await resumed;
    } else {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Use a browser with microphone support on HTTPS.');
      statusLine.textContent = 'Checking your microphone…';
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      await resumed;
      const track = micTrack();
      track.onended = () => backToLobby('The microphone disconnected. Reconnect it and start again.');
      const mic = context.createMediaStreamSource(stream);
      // Wait until the microphone delivers sound (any at all) before raising the curtain. Usually
      // room noise is enough at once; if not, ask for a word.
      const ask = setTimeout(() => (statusLine.textContent = 'Say “test” to open the curtain.'), 700);
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('No sound reached the microphone. Check your input and try again.')),
          15000,
        );
        capture.port.onmessage = (event) => {
          if (!track.muted && track.readyState === 'live' && event.data.some((s) => Math.abs(s) > 0.0015)) {
            clearTimeout(timeout);
            clearTimeout(ask);
            resolve();
          }
        };
        mic.connect(capture).connect(mute).connect(context.destination);
      });
    }
    if (id !== operation) return;
    prompt = TEST ? testPrompt() : promptFor(playDay);
    raw = new Float32Array(rate * (ENCORE + ANSWER + 2));
    captured = 0;
    cutAt = 0;
    chunks = [];
    limit = LENGTH;
    phase = 'lecture';
    stopAt = LENGTH * rate;
    question = null;
    openingCut = 0;
    encoreAsked = false;
    encoreResult = null;
    byId('clock').textContent = '1:00';
    byId('clock').classList.remove('low');
    showSubject(prompt);
    byId('cheer').hidden = true;
    byId('lobby').hidden = true;
    // The curtain opens on the host, who introduces the lecture. Nothing is recorded yet.
    state = 'intro';
    capture.port.onmessage = null;
    statusLine.textContent = '';
    byId('stage').classList.add('open');
    sfx.curtainOpen();
    await sleep(1000);
    if (id !== operation) return;
    const at = await stageArt.introduce();
    if (id !== operation) return;
    say(at, ['Welcome, everyone! Please put your hands together for today’s expert lecturer.']);
    await sleep(1800); // read the line, then the room applauds for a good few seconds
    if (id !== operation) return;
    cheer(3, 4600);
    await sleep(4200);
    if (id !== operation) return;
    say(at, [`Today’s subject, from the world of ${prompt.field || 'everything'}:`, ['b', prompt.text],
      'One minute, no notes. Take it away!']);
    await sleep(3600);
    if (id !== operation) return;
    byId('bubble').hidden = true;
    cheer(3, 2600);
    await stageArt.leave();
    if (id !== operation) return;
    byId('live').hidden = false;
    statusLine.textContent = 'Your clock starts in…';
    if (!(await countdown(id))) return;
    statusLine.textContent = 'You have the floor.';
    resetEndEarly();
    byId('end-early').hidden = false;
    indicate('Recording', true);
    state = 'recording';
    capture.port.onmessage = (event) => receive(event.data);
    if (source && !source.started) (source.started = true), source.start();
  } catch (error) {
    if (id === operation)
      backToLobby(
        error.name === 'NotAllowedError'
          ? 'Microphone access is required. Allow it in your browser, then press Start lecture.'
          : error.message || 'Check your microphone and try again.',
      );
  }
};

// QA only: feed a file through the real pipeline instead of the mic (?test&audio=…&answer=…).
async function playTestAudio(url, start = true) {
  const decoded = await context.decodeAudioData(await (await fetch(url)).arrayBuffer());
  const padded = context.createBuffer(1, rate * (ENCORE + 3), rate);
  padded.copyToChannel(decoded.getChannelData(0).subarray(0, padded.length), 0);
  if (source) try { source.stop(); } catch {}
  source = context.createBufferSource();
  source.buffer = padded;
  source.connect(capture);
  if (start) (source.started = true), source.start();
}

function testPrompt() {
  const wanted = params.get('prompt');
  return PROMPTS.find((p) => p.id === wanted) || PROMPTS[Math.floor(Math.random() * PROMPTS.length)];
}

// ---------- Finish and grade ----------
async function finish() {
  if (state !== 'recording') return;
  const id = operation;
  resetEndEarly();
  sendPiece(captured);
  if (phase === 'lecture') {
    lectureEnd = captured;
    lecturePieces = chunks.length;
    return questionTime(id);
  }
  closeCurtain();
}

// A speech bubble over the point `at` (from stageArt), kept on the stage. Parts are text, or
// [tag, text] for an element such as ['b', 'Credit cards'].
function say(at, parts) {
  const canvas = byId('audience'), bubble = byId('bubble');
  byId('bubble-text').replaceChildren(...parts.flatMap((part, i) => {
    const node = Array.isArray(part) ? Object.assign(document.createElement(part[0]), { textContent: part[1] }) : part;
    return i ? [' ', node] : [node];
  }));
  bubble.hidden = false;
  bubble.style.animation = 'none';
  void bubble.offsetWidth; // replay the pop for each new line
  bubble.style.animation = '';
  const half = bubble.offsetWidth / 2, room = byId('stage').clientWidth;
  bubble.style.left = Math.max(half + 6, Math.min(room - half - 6, canvas.offsetLeft + at.x)) + 'px';
  bubble.style.top = canvas.offsetTop + at.y + 'px';
  bubble.style.setProperty('--tail', canvas.offsetLeft + at.x - parseFloat(bubble.style.left) + 'px');
}

// ---------- Q&A ----------
// The curtain drops, then reopens on a mic runner who brings the microphone to one seat. That
// person asks the question that would most complete the lecture, and the speaker has 15 seconds.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 3, 2, 1, GO! in pixel lettering under the clock, with a beep on each; the clock starts on GO.
async function countdown(id) {
  const el = byId('countdown');
  indicate('Get ready', false);
  el.hidden = false;
  for (const n of ['3', '2', '1']) {
    pixelTitle(el, [n]);
    sfx.tick();
    await sleep(800);
    if (id !== operation) return (el.hidden = true), false;
  }
  pixelTitle(el, ['GO!']);
  sfx.go();
  setTimeout(() => (el.hidden = true), 700);
  return true;
}

async function questionTime(id) {
  state = 'qa';
  indicate('Mic paused', false);
  stageArt.set('neutral');
  byId('stage').classList.remove('open');
  sfx.curtainClose();
  byId('live').hidden = true;
  byId('cheer').hidden = true;
  byId('qa-card').hidden = false;
  statusLine.textContent = '';
  const curtain = sleep(4000); // time to read the card
  try {
    const transcript = await transcriptOf(chunks.slice(0, lecturePieces));
    if (id !== operation) return;
    question = (await api('question', { prompt, transcript })).question;
  } catch {
    if (id === operation) closeCurtain(); // no question: go straight to the judges
    return;
  }
  await curtain;
  if (id !== operation) return;
  byId('qa-card').hidden = true;
  byId('live').hidden = false;
  byId('topic').parentElement.hidden = true;
  byId('clock').textContent = '0:' + ANSWER;
  byId('clock').classList.remove('low');
  byId('stage').classList.add('open');
  sfx.curtainOpen();
  await sleep(1100); // let the curtain open fully before the runner walks in
  const at = await stageArt.ask(TEST ? Math.floor(Math.random() * 1000) : playDay + 17);
  if (id !== operation) return;
  say(at, [question]);
  sfx.question();
  await sleep(800); // a moment to read the question, then a 3-2-1 before the clock starts
  if (id !== operation) return;
  statusLine.textContent = 'Your answer starts in…';
  if (!(await countdown(id))) return;
  statusLine.textContent = 'Answer now.';
  if (TEST_AUDIO && params.get('answer')) await playTestAudio(params.get('answer'));
  phase = 'answer';
  cutAt = captured;
  stopAt = captured + ANSWER * rate;
  indicate('Recording', true);
  state = 'recording';
}

function closeCurtain() {
  state = 'grading';
  byId('qa-card').hidden = true;
  byId('end-early').hidden = true;
  releaseMic();
  indicate('Mic off', false);
  stageArt.set('neutral');
  stageArt.endAsk();
  byId('bubble').hidden = true;
  byId('stage').classList.remove('open');
  sfx.curtainClose();
  grade(operation);
}

async function grade(id) {
  byId('retry').hidden = true;
  statusLine.textContent = 'The judges are conferring…';
  try {
    for (const piece of chunks) if (piece.text === null) await piece.promise.catch(() => startPiece(piece));
    const transcript = await transcriptOf(chunks.slice(0, lecturePieces));
    const answer = question ? await transcriptOf(chunks.slice(lecturePieces)) : '';
    if (id !== operation) return;
    const seconds = limit;
    const qa = question ? { question, answer } : undefined;
    const result = await api('grade', { prompt, seconds, transcript, qa });
    if (id !== operation) return;
    const entry = {
      dayIndex: playDay,
      puzzleNum: playDay + 1,
      promptId: prompt.id,
      text: prompt.text,
      seconds,
      spoke: Math.round(lectureEnd / rate),
      encore: seconds === ENCORE,
      encoreReason: encoreResult?.reason || '',
      transcript,
      question,
      answer,
      score: result.score,
      scale: result.scale,
      grade: result,
      archive: playDay !== today,
      test: TEST,
    };
    if (!TEST) {
      const past = history();
      past[playDay] = entry;
      lsSet(HISTORY_KEY, past);
    }
    showResult(entry, true);
  } catch {
    if (id !== operation) return;
    statusLine.textContent = 'The judges were interrupted. Your talk is saved in this tab.';
    byId('retry').hidden = false;
  }
}
byId('retry').onclick = () => {
  if (state !== 'grading') return;
  for (const piece of chunks) if (piece.text === null) startPiece(piece);
  grade(operation);
};

function backToLobby(message) {
  ++operation;
  state = 'lobby';
  byId('theatre').classList.remove('live-game');
  releaseMic();
  raw = null;
  byId('stage').classList.remove('open');
  byId('live').hidden = true;
  byId('cheer').hidden = true;
  byId('retry').hidden = true;
  byId('end-early').hidden = true;
  byId('bubble').hidden = true;
  byId('qa-card').hidden = true;
  stageArt.endAsk();
  byId('topic').parentElement.hidden = false;
  byId('lobby').hidden = false;
  byId('start').disabled = false;
  stageArt.set('neutral');
  statusLine.textContent = message;
  if (playDay === today && !TEST && lockedToday()) showLock();
}

// ---------- Results ----------
function fillList(list, items, render) {
  list.replaceChildren(
    ...items.map((item) => {
      const li = document.createElement('li');
      render(li, item);
      return li;
    }),
  );
}
function addText(parent, tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  parent.append(el);
  return el;
}

function showResult(entry, fresh = false) {
  lastEntry = entry;
  state = 'done';
  const g = entry.grade;
  const tiers = tiersFor(entry);
  const t = tierIndex(entry.score, tiers);
  const level = strength(entry);
  byId('theatre').classList.remove('live-game');
  byId('theatre').classList.add('finished');
  byId('stage').classList.add('open');
  byId('lobby').hidden = true;
  byId('live').hidden = false;
  byId('topic').parentElement.hidden = false;
  byId('bubble').hidden = true;
  byId('cheer').hidden = true;
  byId('retry').hidden = true;
  showSubject(PROMPTS.find((p) => p.id === entry.promptId) || { text: entry.text });
  byId('results').hidden = false;
  byId('back-today').hidden = entry.dayIndex === today || TEST;
  showTab('results');
  byId('again').hidden = !TEST;

  const mood = level >= 95 ? 'stars' : level >= 85 ? 'hearts' : level >= 65 ? 'smile'
    : level >= 30 ? 'neutral' : 'angry';
  stageArt.set(mood, level >= 65);
  // A fresh result gets a send-off: a standing ovation for the best, polite applause further down.
  const ovation = level >= 95 ? 4 : level >= 85 ? 3 : level >= 65 ? 2 : level >= 45 ? 1 : 0;
  if (fresh) sfx.curtainOpen();
  if (fresh && ovation) setTimeout(() => cheer(ovation, 6000), 300);

  if (isPct(entry)) {
    byId('score-num').replaceChildren(ordinal(entry.score));
    addText(byId('score-num'), 'small', ' percentile');
  } else {
    byId('score-num').replaceChildren(String(entry.score));
    addText(byId('score-num'), 'small', '/100');
  }
  byId('tier-name').textContent = `${tiers[t].emoji} ${tiers[t].name}`;
  byId('pct-note').hidden = !isPct(entry);
  byId('community').textContent = entry.encore ? '👏 Standing ovation: +30 seconds' : '';
  fillList(byId('ladder'), tiers, (li, tier) => {
    const i = tiers.indexOf(tier);
    addText(li, 'span', tier.emoji);
    li.append(tier.name);
    if (i < t) li.className = 'reached';
    if (i === t) li.className = 'current';
  });

  fillList(byId('missed-list'), g.missed || [], (li, m) => {
    if (m.gain) addText(li, 'b', `+${m.gain}`, 'gain');
    li.append(m.point);
  });
  showTranscript(entry, g.highlights || []);
  const card = PROMPTS.find((p) => p.id === entry.promptId);
  byId('card-box').hidden = !card;
  if (card) {
    byId('card-basics').textContent = card.basics;
    fillList(byId('card-wisdom'), card.wisdom, (li, w) => (li.textContent = w));
  }
  statusLine.textContent = `${entry.spoke ?? entry.seconds} seconds on stage` + (entry.archive ? ` · archive lecture #${entry.puzzleNum}` : '');
  renderArchive();
  if (!entry.archive && !entry.test) communityStats(entry);
  if (fresh) byId('score-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------- Learn tab ----------
// A lesson written for this player from their talk and the judge's verdict, fetched the first time
// the tab is opened and kept with the result.
function showTab(name) {
  byId('tab-results').setAttribute('aria-selected', String(name === 'results'));
  byId('tab-learn').setAttribute('aria-selected', String(name === 'learn'));
  byId('results-main').hidden = name !== 'results';
  byId('learn').hidden = name !== 'learn';
  if (name === 'learn') loadLesson(lastEntry);
}
byId('tab-results').onclick = () => showTab('results');
byId('tab-learn').onclick = () => showTab('learn');
byId('learn-retry').onclick = () => loadLesson(lastEntry);

let lessonFor = null;
async function loadLesson(entry) {
  if (!entry) return;
  byId('learn-retry').hidden = true;
  if (entry.lesson) return renderLesson(entry.lesson);
  byId('lesson').hidden = true;
  byId('learn-status').textContent = 'Your tutor is writing a lesson for you…';
  if (lessonFor === entry) return;
  lessonFor = entry;
  const prompt = PROMPTS.find((p) => p.id === entry.promptId) || { text: entry.text };
  const qa = entry.question ? { question: entry.question, answer: entry.answer || '' } : undefined;
  try {
    const g = entry.grade || {};
    entry.lesson = await api('learn', {
      prompt, transcript: entry.transcript || '', qa,
      grade: { highlights: g.highlights || [], missed: g.missed || [] },
    });
    if (!entry.test) {
      const past = history();
      if (past[entry.dayIndex]?.transcript === entry.transcript) {
        past[entry.dayIndex].lesson = entry.lesson;
        lsSet(HISTORY_KEY, past);
      }
    }
    if (lastEntry === entry && !byId('learn').hidden) renderLesson(entry.lesson);
  } catch {
    if (lastEntry === entry) {
      byId('learn-status').textContent = 'The tutor couldn’t be reached.';
      byId('learn-retry').hidden = false;
    }
  } finally {
    lessonFor = null;
  }
}
function renderLesson(l) {
  byId('learn-status').textContent = '';
  byId('learn-know').textContent = l.know;
  byId('learn-fix').textContent = l.fix;
  byId('learn-fix-box').hidden = !l.fix;
  byId('learn-core').textContent = l.core;
  fillList(byId('learn-steps'), l.steps || [], (li, s) => {
    addText(li, 'b', s.title);
    li.append(s.body);
  });
  byId('learn-recap').textContent = l.recap;
  byId('learn-check').replaceChildren(...(l.check || []).map((c) => {
    const d = document.createElement('details');
    addText(d, 'summary', c.q);
    addText(d, 'p', c.a);
    return d;
  }));
  byId('lesson').hidden = false;
}

// ---------- Annotated transcript ----------
// Words with their character offsets, compared without case or punctuation.
function words(text) {
  return [...text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)].map((m) => ({
    w: m[0].toLowerCase().replace(/’/g, "'"),
    start: m.index,
    end: m.index + m[0].length,
  }));
}
function findQuote(tokens, quote, from) {
  const q = words(quote).map((t) => t.w);
  if (!q.length) return null;
  const at = (i, k) => q.every((w, j) => j >= k || tokens[i + j]?.w === w);
  for (const start of [from, 0]) {
    for (let i = start; i + q.length <= tokens.length; i++) if (at(i, q.length)) return [i, i + q.length - 1];
  }
  // The judge sometimes trims a word: anchor on the first and last three words instead.
  const head = q.slice(0, 3), tail = q.slice(-3);
  if (q.length < 6) return null;
  for (let i = 0; i < tokens.length; i++) {
    if (!head.every((w, j) => tokens[i + j]?.w === w)) continue;
    for (let e = i + 3; e < Math.min(tokens.length, i + q.length + 8); e++)
      if (tail.every((w, j) => tokens[e - 2 + j]?.w === w)) return [i, e];
  }
  return null;
}
const signed = (n) => (n > 0 ? '+' + n : n < 0 ? '−' + -n : '0');

// The lecture, then the Q&A answer, each with the judge's highlights marked where the quote is found.
function showTranscript(entry, highlights) {
  const box = byId('transcript');
  const note = byId('note');
  note.hidden = true;
  byId('lecture').style.paddingBottom = '';
  box.replaceChildren();
  byId('unplaced').replaceChildren();
  byId('lecture').querySelector('.legend').hidden = !highlights.length;
  const parts = [{ text: entry.transcript || '' }];
  if (entry.question) parts.push({ text: entry.answer || '', question: entry.question });
  for (const part of parts) {
    part.tokens = words(part.text);
    part.spans = [];
    part.cursor = 0;
  }
  highlights.forEach((h) => {
    for (const part of parts) {
      const range = findQuote(part.tokens, h.quote, part.cursor);
      if (!range || part.spans.some((s) => range[0] <= s.last && range[1] >= s.first)) continue;
      part.spans.push({ first: range[0], last: range[1], h });
      part.cursor = range[1] + 1;
      return;
    }
    const li = addText(byId('unplaced'), 'li', '', 'hl ' + h.verdict);
    addText(li, 'b', signed(h.points) + ' ');
    li.append(`“${h.quote}” `, h.note);
  });
  const marks = [];
  for (const part of parts) {
    if (part.question) addText(box, 'p', '🙋 ' + part.question, 'qa-question');
    const p = addText(box, 'p', '');
    if (!part.text) {
      p.textContent = part.question ? 'No answer.' : 'The judges couldn’t hear any speech.';
      continue;
    }
    part.spans.sort((a, b) => a.first - b.first);
    let pos = 0;
    for (const s of part.spans) {
      const start = part.tokens[s.first].start, end = part.tokens[s.last].end;
      p.append(part.text.slice(pos, start));
      const mark = addText(p, 'mark', part.text.slice(start, end), 'hl ' + s.h.verdict);
      mark.tabIndex = 0;
      mark.setAttribute('role', 'button');
      mark.onclick = () => select(mark, s.h);
      mark.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), select(mark, s.h));
      marks.push([mark, s.h]);
      pos = end;
    }
    p.append(part.text.slice(pos));
  }

  function select(mark, h) {
    box.querySelectorAll('mark.selected').forEach((m) => m.classList.remove('selected'));
    mark.classList.add('selected');
    const points = byId('note-points');
    points.textContent = signed(h.points);
    points.className = h.verdict;
    byId('note-text').textContent = h.note;
    note.hidden = false;
    noteJustOpened = true; // the click that opened it (e.g. on an archive entry) mustn't close it
    setTimeout(() => (noteJustOpened = false));
    const panel = byId('lecture').getBoundingClientRect(), r = mark.getClientRects();
    const last = r[r.length - 1] || mark.getBoundingClientRect();
    note.style.top = last.bottom - panel.top + 6 + 'px';
    // Make room in the panel when the note hangs below the transcript.
    const below = last.bottom + 6 + note.offsetHeight - box.getBoundingClientRect().bottom;
    byId('lecture').style.paddingBottom = Math.max(12, below + 12) + 'px';
  }
  // Open the note for the biggest swing so people see that highlights are tappable.
  const biggest = marks.reduce((best, m) => (!best || Math.abs(m[1].points) > Math.abs(best[1].points) ? m : best), null);
  if (biggest) requestAnimationFrame(() => select(...biggest));
}

// ---------- Community stats (shared `scores` table) ----------
async function communityStats(entry) {
  const dayIndex = entry.dayIndex + (isPct(entry) ? STATS_DAY_OFFSET : OLD_STATS_DAY_OFFSET);
  const auth = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
  try {
    if (!lsGet(postedKey(entry.dayIndex), false)) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/scores`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ day_index: dayIndex, grade: String(entry.score) }),
      });
      if (res.ok) lsSet(postedKey(entry.dayIndex), true);
    }
    const res = await fetch(`${SUPABASE_URL}/rest/v1/scores?day_index=eq.${dayIndex}&select=grade`, { headers: auth });
    const scores = (await res.json()).map((r) => parseInt(r.grade, 10)).filter((n) => !isNaN(n));
    if (lastEntry !== entry) return;
    // Take your own row out of the pool (once, and only if it's there), then compare with the rest.
    // Matching a score counts as beating it, so the top score, ties included, is always 100%;
    // anyone not at the top is capped at 99% so rounding can't make them look first.
    const others = [...scores];
    const own = others.indexOf(entry.score);
    if (own >= 0) others.splice(own, 1);
    if (!others.length) return;
    const top = others.every((s) => s <= entry.score);
    const beaten = others.filter((s) => s <= entry.score).length;
    const pct = top ? 100 : Math.min(99, Math.round((beaten / others.length) * 100));
    byId('community').textContent =
      `${scores.length} lecturers today · you beat ${pct}% of them` + (entry.encore ? ' · 👏 standing ovation' : '');
    entry.beat = pct;
  } catch {}
}

// ---------- Share ----------
function shareText(entry) {
  const tiers = tiersFor(entry);
  const t = tierIndex(entry.score, tiers);
  const ladder = tiers.map((_, i) => (i <= t ? '🟨' : '⬛')).join('');
  return [
    `🎭 Expert Lecture #${entry.puzzleNum}${entry.archive ? ' (archive)' : ''}`,
    `${scoreLabel(entry)}${isPct(entry) ? ' lecture' : ''} · ${tiers[t].emoji} ${tiers[t].name}${entry.encore ? ' · 👏 standing ovation' : ''}`,
    ladder,
    'https://directional.global/expertlecture',
  ].join('\n');
}
function copyText(text) {
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Copied to clipboard!'), () => window.prompt('Copy your result:', text));
  else window.prompt('Copy your result:', text);
}
// The system share sheet (iPhone, iPad, Mac Safari, Android) where the browser has one, plus a plain copy.
byId('share').hidden = !navigator.share;
byId('share').onclick = () => {
  if (lastEntry) navigator.share({ text: shareText(lastEntry) }).catch(() => {});
};
byId('copy').onclick = () => lastEntry && copyText(shareText(lastEntry));
byId('again').onclick = () => {
  leaveResults();
  backToLobby('');
};

// ---------- Archive, lock and navigation ----------
function lockedToday() {
  return !!history()[today] || lsGet(startedKey(today), false);
}
function showLock() {
  byId('start').disabled = true;
  statusLine.textContent = history()[today]
    ? 'You’ve given today’s lecture. Come back tomorrow, or play one from the archive.'
    : 'You left today’s lecture partway through, so it’s over. Come back tomorrow, or play one from the archive.';
}
// The subject and its instruction line ("Explain how it works", "Teach us everything you know", …).
function showSubject(card) {
  byId('topic').textContent = card.text;
  byId('ask').textContent = card.ask || 'Explain how it works';
}
function leaveResults() {
  byId('theatre').classList.remove('finished');
  byId('results').hidden = true;
  byId('topic').textContent = '';
}
function play(day) {
  if (state !== 'done' && state !== 'lobby') return;
  playDay = day;
  leaveResults();
  backToLobby('');
  window.scrollTo(0, 0);
  byId('start').click();
}
byId('back-today').onclick = () => {
  if (state !== 'done' && state !== 'lobby') return;
  playDay = today;
  const saved = history()[today];
  if (saved) return showResult(saved);
  leaveResults();
  backToLobby('');
};
function renderArchive() {
  const past = history();
  const days = [];
  for (let d = today - 1; d >= Math.max(0, today - ARCHIVE_DAYS); d--) days.push(d);
  byId('archive').hidden = TEST || !days.length;
  fillList(byId('archive-list'), days, (li, d) => {
    const r = past[d];
    const button = addText(li, 'button', `#${d + 1} · ${dayLabel(d)}${r ? '' : ' ▸'}`, 'play');
    button.onclick = () => play(d);
    addText(li, 'span', r ? `${r.text} · ${tiersFor(r)[tierIndex(r.score, tiersFor(r))].emoji} ${scoreLabel(r)}` : '', 'past');
  });
}

window.addEventListener('pagehide', () => {
  ++operation;
  releaseMic();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted && state !== 'done') location.reload();
});

fillList(byId('tier-guide'), TIERS, (li, t) => {
  const max = TIERS[TIERS.indexOf(t) + 1]?.min - 1 || 99;
  li.textContent = `${t.emoji} ${t.name} (${ordinal(t.min)}–${ordinal(max)}): ${t.note}`;
});
byId('puzzle-label').textContent = TEST ? 'Test mode' : `#${today + 1} · ${dayLabel(today)}`;
renderArchive();
if (!TEST && history()[today]) showResult(history()[today]);
else if (!TEST && lockedToday()) showLock();
// Any click outside a highlight closes the open note.
let noteJustOpened = false;
function closeNote() {
  if (noteJustOpened) return;
  if (byId('note').hidden) return;
  byId('note').hidden = true;
  byId('lecture').style.paddingBottom = '';
  byId('transcript').querySelectorAll('mark.selected').forEach((m) => m.classList.remove('selected'));
}
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('#transcript mark.hl')) closeNote();
});
