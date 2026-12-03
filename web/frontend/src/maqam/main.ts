import "@fontsource-variable/bricolage-grotesque/standard.css";
import "../arabic-font.css";
import "../app.css";
import "../tajweed/tajweed.css";
import "./maqam.css";

// Shown inside the app's Learn sheet: no app bar of its own.
if (new URLSearchParams(location.search).has("embed")) document.body.classList.add("embedded");
import { cents, detectPitch, fromCents, noteName } from "../lib/pitch";
import { MAQAM, MAQAMS, guessMaqam, intervals, nearestStep, toneLabel, type Maqam, type MaqamId } from "../lib/maqam";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string)[]) => {
  const e = document.createElement(tag);
  const { class: cls, ...rest } = props;
  if (cls) e.className = cls;
  Object.assign(e, rest);
  e.append(...kids);
  return e;
};
const button = (label: string, cls: string, on: () => void) => { const b = el("button", { class: cls, type: "button" }, label); b.addEventListener("click", on); return b; };

const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(`tilawa:maqam:${k}`); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`tilawa:maqam:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};

let current: Maqam = MAQAM.get(store.get<MaqamId>("maqam", "bayati")) ?? MAQAMS[0];
let baseHz = store.get<number>("base", 146.83); // D3, a comfortable male qarar; "Find it" sets the user's own
const best = store.get<Partial<Record<MaqamId, number>>>("best", {});

// ------------------------------------------------------------------------------------------------ Sound out

let audio: AudioContext | null = null;
function ac(): AudioContext {
  audio ??= new AudioContext();
  if (audio.state === "suspended") void audio.resume();
  return audio;
}

/** A soft, voice-like tone: two slightly detuned saws through a low-pass, with a little vibrato. */
function voice(hz: number, start: number, dur: number, level = 0.13): () => void {
  const a = ac();
  const out = a.createGain();
  const lp = a.createBiquadFilter();
  lp.type = "lowpass"; lp.frequency.value = Math.min(2400, hz * 6); lp.Q.value = 0.7;
  lp.connect(out); out.connect(a.destination);
  const lfo = a.createOscillator(); const depth = a.createGain();
  lfo.frequency.value = 5.2; depth.gain.value = 7; lfo.connect(depth);
  const oscs = [-4, 4].map((det) => {
    const o = a.createOscillator(); o.type = "sawtooth"; o.frequency.value = hz; o.detune.value = det;
    depth.connect(o.detune); o.connect(lp); return o;
  });
  const end = start + dur;
  out.gain.setValueAtTime(0, start);
  out.gain.linearRampToValueAtTime(level, start + 0.06);
  if (Number.isFinite(dur)) { out.gain.setValueAtTime(level, end - 0.12); out.gain.linearRampToValueAtTime(0, end); }
  for (const o of [...oscs, lfo]) { o.start(start); if (Number.isFinite(dur)) o.stop(end + 0.05); }
  return () => {
    const t = a.currentTime;
    out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(0, t + 0.1);
    for (const o of [...oscs, lfo]) try { o.stop(t + 0.15); } catch { /* already stopped */ }
  };
}

let stopPlaying: (() => void) | null = null;
function silence() { stopPlaying?.(); stopPlaying = null; }
function playNote(c: number, dur = 0.9) {
  silence();
  const a = ac();
  stopPlaying = voice(fromCents(c, baseHz), a.currentTime + 0.02, dur);
}
function playSequence(cs: number[], each = 0.5, onDone?: () => void) {
  silence();
  const a = ac();
  const t0 = a.currentTime + 0.05;
  const stops = cs.map((c, i) => voice(fromCents(c, baseHz), t0 + i * each, i === cs.length - 1 ? each * 2 : each + 0.04));
  const timer = setTimeout(() => { stopPlaying = null; onDone?.(); }, (cs.length + 1) * each * 1000);
  stopPlaying = () => { clearTimeout(timer); stops.forEach((s) => s()); onDone?.(); };
}
let droneStop: (() => void) | null = null;
function drone(on: boolean) {
  droneStop?.(); droneStop = null;
  if (on) droneStop = voice(baseHz, ac().currentTime + 0.02, Infinity, 0.06);
  for (const b of document.querySelectorAll<HTMLElement>("[data-drone]")) b.setAttribute("aria-pressed", String(on));
  ($("f-drone") as HTMLInputElement).checked = on;
}

// ------------------------------------------------------------------------------------------------ Sound in

type PitchHandler = (t: number, hz: number | null) => void;
let mic: { stream: MediaStream; source: MediaStreamAudioSourceNode; raf: number } | null = null;

async function listen(onPitch: PitchHandler): Promise<void> {
  stopListening();
  const a = ac();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const source = a.createMediaStreamSource(stream);
  const analyser = a.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const recent: number[] = [];
  const tick = (t: number) => {
    analyser.getFloatTimeDomainData(buf);
    const p = detectPitch(buf, a.sampleRate, { minHz: 60, maxHz: 900 });
    let hz: number | null = null;
    if (p && p.clarity > 0.8) {
      recent.push(p.hz);
      if (recent.length > 5) recent.shift();
      hz = [...recent].sort((x, y) => x - y)[recent.length >> 1];
    } else recent.length = 0;
    onPitch(t, hz);
    if (mic) mic.raf = requestAnimationFrame(tick);
  };
  mic = { stream, source, raf: requestAnimationFrame(tick) };
}
function stopListening() {
  if (!mic) return;
  cancelAnimationFrame(mic.raf);
  mic.source.disconnect();
  mic.stream.getTracks().forEach((t) => t.stop());
  mic = null;
}
const micError = (e: unknown) =>
  e instanceof DOMException && e.name === "NotAllowedError" ? "Microphone access was blocked. Allow it in your browser's address bar and try again." : `Couldn't open the microphone (${e instanceof Error ? e.message : e}).`;

// ------------------------------------------------------------------------------------------------ Pitch chart

/** Your pitch over the last few seconds, against the notes of the maqam. Y is cents above the base note. */
class Chart {
  private points: { t: number; c: number | null; ok: boolean }[] = [];
  private ctx: CanvasRenderingContext2D;
  private w = 0; private h = 0;
  target: number | null = null;
  tol = 25;
  readonly span = 8000;
  lo = -500; hi = 1700;

  private canvas: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    new ResizeObserver(() => this.resize()).observe(canvas);
  }
  private resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw(performance.now());
  }
  clear() { this.points = []; this.draw(performance.now()); }
  push(t: number, c: number | null) {
    // Coloured when it's pushed, against the target of that moment, so old notes keep their colour.
    const ok = c !== null && Math.abs(nearestStep(c, this.target !== null ? [this.target] : current.steps.slice(0, 7)).off) <= this.tol;
    this.points.push({ t, c, ok });
    while (this.points.length && this.points[0].t < t - this.span) this.points.shift();
  }
  private y(c: number) { return this.h - ((c - this.lo) / (this.hi - this.lo)) * this.h; }
  draw(now: number) {
    const { ctx, w, h } = this;
    if (!w) return;
    ctx.clearRect(0, 0, w, h);
    const steps = current.steps.slice(0, 7);
    const left = 34;
    // Note lines, in the octave below and above too.
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    for (let oct = -1; oct <= 1; oct++) {
      steps.forEach((s, i) => {
        const c = s + oct * 1200;
        if (c < this.lo || c > this.hi) return;
        const y = this.y(c);
        const quarter = s % 100 !== 0;
        ctx.strokeStyle = i === 0 ? "rgb(27 41 224 / 0.45)" : quarter ? "rgb(184 110 0 / 0.45)" : "rgb(23 24 29 / 0.14)";
        ctx.lineWidth = i === 0 ? 1.5 : 1;
        ctx.setLineDash(quarter ? [5, 4] : []);
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(w, y); ctx.stroke();
        ctx.fillStyle = i === 0 ? "#1b29e0" : quarter ? "#9a5c00" : "#5d5e66";
        ctx.fillText(String(i + 1), 10, y);
      });
    }
    ctx.setLineDash([]);
    if (this.target !== null) {
      for (let oct = -1; oct <= 1; oct++) {
        const c = this.target + oct * 1200;
        if (c < this.lo - this.tol || c > this.hi + this.tol) continue;
        ctx.fillStyle = "rgb(29 154 85 / 0.16)";
        ctx.fillRect(left, this.y(c + this.tol), w - left, this.y(c - this.tol) - this.y(c + this.tol));
      }
    }
    // The voice.
    const x = (t: number) => left + ((t - (now - this.span)) / this.span) * (w - left - 14);
    ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.lineJoin = "round";
    let prev: { t: number; c: number | null; ok: boolean } | null = null;
    for (const p of this.points) {
      if (p.c !== null && prev?.c != null && p.t - prev.t < 120) {
        ctx.strokeStyle = p.ok ? "#1d9a55" : "#1b29e0";
        ctx.beginPath(); ctx.moveTo(x(prev.t), this.y(prev.c)); ctx.lineTo(x(p.t), this.y(p.c)); ctx.stroke();
      }
      prev = p;
    }
    const last = this.points.at(-1);
    if (last?.c != null && now - last.t < 200) {
      ctx.fillStyle = "#1b29e0";
      ctx.beginPath(); ctx.arc(x(last.t), Math.max(4, Math.min(h - 4, this.y(last.c))), 6, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// ------------------------------------------------------------------------------------------------ Base note

function showBase() {
  const n = noteName(baseHz);
  $("base-name").textContent = `${n.name}${n.off ? ` ${n.off > 0 ? "+" : ""}${n.off}¢` : ""} · ${Math.round(baseHz)} Hz`;
}
function setBase(hz: number) {
  baseHz = Math.max(55, Math.min(700, hz));
  store.set("base", baseHz);
  showBase();
  if (droneStop) drone(true);
}
$("base-down").addEventListener("click", () => { setBase(baseHz / 2 ** (1 / 12)); playNote(0, 0.6); });
$("base-up").addEventListener("click", () => { setBase(baseHz * 2 ** (1 / 12)); playNote(0, 0.6); });
let finding = false;
$("base-find").addEventListener("click", async () => {
  if (finding) return;
  stopAll();
  finding = true;
  const help = $("base-help"), btn = $("base-find") as HTMLButtonElement;
  btn.disabled = true;
  help.textContent = "Sing a low, relaxed “aa” and hold it…";
  const heard: number[] = [];
  let first = 0;
  try {
    await listen((t, hz) => {
      if (hz === null) return;
      if (!first) first = t;
      heard.push(hz);
      help.textContent = `Hold it… ${noteName(hz).name}`;
      if (t - first > 2200 && heard.length > 40) {
        stopListening();
        const sorted = heard.slice(Math.floor(heard.length * 0.2)).sort((a, b) => a - b);
        setBase(sorted[sorted.length >> 1]);
        help.textContent = "Got it. This is your base note; the maqamat build up from here.";
        finding = false; btn.disabled = false;
        playNote(0, 0.8);
      }
    });
  } catch (e) {
    help.textContent = micError(e);
    finding = false; btn.disabled = false;
  }
});

// ------------------------------------------------------------------------------------------------ Maqam list and Learn

function renderList() {
  $("maqam-list").replaceChildren(...MAQAMS.map((m) => {
    const a = el("a", { class: "lesson-link", href: `#${m.id}` }, el("span", {}, m.name), el("span", { class: "ar muted" }, m.ar));
    if (m.id === current.id) a.setAttribute("aria-current", "true");
    const b = best[m.id];
    if (b !== undefined) a.append(el("span", { class: "tick", title: "Best practice score" }, `${b}%`));
    return a;
  }));
}

function pick(id: MaqamId) {
  const m = MAQAM.get(id);
  if (!m) return;
  current = m;
  store.set("maqam", id);
  renderList();
  renderLearn();
  resetPractice();
  pChart.draw(performance.now()); fChart.draw(performance.now());
}

function renderLearn() {
  const m = current;
  const ivs = intervals(m);
  const ladder = el("div", { class: "ladder" });
  m.steps.forEach((c, i) => {
    const quarter = c % 100 !== 0;
    const note = button("", `rung${quarter ? " quarter" : ""}${i === 0 || i === 7 ? " home" : ""}`, () => playNote(c));
    note.append(el("span", { class: "deg" }, String(i + 1)), el("span", { class: "nm" }, m.notes[i]));
    note.title = `Play note ${i + 1}`;
    ladder.append(note);
    if (i < ivs.length) ladder.append(el("span", { class: `gap${ivs[i] % 0.5 ? " quarter" : ""}${ivs[i] >= 1.5 ? " wide" : ""}` }, toneLabel(ivs[i])));
  });
  const up = button("Play scale up", "btn primary", () => playSequence(m.steps));
  const down = button("Play scale down", "btn", () => playSequence([...m.steps].reverse()));
  const droneBtn = button("Hold base note", "btn", () => drone(!droneStop));
  droneBtn.dataset.drone = ""; droneBtn.setAttribute("aria-pressed", String(!!droneStop));
  const practise = button("Practise it →", "btn", () => selectTab("practice"));
  const near = MAQAM.get(m.near)!;
  const cmpBtn = button(`Compare with ${near.name}`, "link", () => playSequence([...m.steps.slice(0, 5), ...near.steps.slice(0, 5)], 0.42));
  $("learn").replaceChildren(el("div", { class: "lesson" },
    el("header", { class: "lesson-head" },
      el("p", { class: "eyebrow" }, "Maqam"),
      el("h2", {}, m.name, el("span", { class: "ar" }, m.ar)),
      el("p", { class: "gloss" }, m.feel)),
    el("div", { class: "card scale-card" },
      el("h3", { class: "section-title" }, "The scale"),
      ladder,
      el("p", { class: "muted note" }, `Numbers between the notes are step sizes in tones. Orange marks quarter tones, which a piano can't play. Notes are shown in ${m.name}'s usual key; the app plays them from your base note. Tap a note to hear it.`),
      el("div", { class: "lesson-actions" }, up, down, droneBtn, practise)),
    el("div", { class: "facts" },
      el("div", { class: "card" }, el("h3", {}, "Listen for"), el("p", {}, m.key), m.extra ? el("p", { class: "muted note" }, m.extra) : ""),
      el("div", { class: "card" }, el("h3", {}, "In recitation"), el("p", {}, m.use)),
      el("div", { class: "card" }, el("h3", {}, "Built from"), el("p", {}, m.ajnas), el("p", { class: "note" }, cmpBtn, el("span", { class: "muted" }, ` · the maqam it's easiest to mix up with: the first five notes of each, back to back.`))))));
}

// ------------------------------------------------------------------------------------------------ Practice

const pChart = new Chart($("p-chart") as HTMLCanvasElement);
type StepResult = { target: number; idx: number; hit: boolean; off: number };
let practice: {
  order: { c: number; idx: number }[]; at: number; phase: "playing" | "listening";
  holdStart: number; holdOffs: number[]; lastVoiced: number; stepStart: number; results: StepResult[]; timer: number;
} | null = null;

function practiceOrder(): { c: number; idx: number }[] {
  const up = current.steps.map((c, idx) => ({ c, idx }));
  const dir = ($("p-dir") as HTMLSelectElement).value;
  if (dir === "up") return up;
  if (dir === "down") return [...up].reverse();
  return [...up, ...up.slice(0, -1).reverse()];
}
function renderDots() {
  if (!practice) { $("p-dots").replaceChildren(); return; }
  $("p-dots").replaceChildren(...practice.order.map((s, i) => {
    const r = practice!.results[i];
    return el("li", { class: `dot-step${i === practice!.at ? " now" : ""}${r ? (r.hit ? " hit" : " miss") : ""}`, title: `Note ${s.idx + 1}` }, String(s.idx + 1));
  }));
}
function resetPractice() {
  if (practice) clearTimeout(practice.timer);
  practice = null;
  if (mic && !finding) stopListening();
  pChart.target = null;
  $("p-start").textContent = "Start practice";
  $("p-again").hidden = $("p-skip").hidden = true;
  $("p-prompt").textContent = `The app plays each note of ${current.name}, then you sing it and hold it.`;
  $("p-hint").textContent = "Headphones help. The app stays quiet while it listens.";
  $("p-hint").className = "coach-hint muted";
  renderDots();
}
function playStep() {
  if (!practice) return;
  const s = practice.order[practice.at];
  practice.phase = "playing";
  pChart.target = s.c;
  $("p-prompt").textContent = `Listen: note ${s.idx + 1} (${current.notes[s.idx]})`;
  $("p-hint").textContent = "…";
  $("p-hint").className = "coach-hint muted";
  playNote(s.c, 0.9);
  clearTimeout(practice.timer);
  practice.timer = window.setTimeout(() => {
    if (!practice) return;
    practice.phase = "listening";
    practice.holdStart = 0; practice.holdOffs = []; practice.stepStart = performance.now();
    $("p-prompt").textContent = `Now sing note ${s.idx + 1} and hold it`;
  }, 1100);
  renderDots();
}
function finishStep(hit: boolean, off: number) {
  if (!practice) return;
  const s = practice.order[practice.at];
  practice.results[practice.at] = { target: s.c, idx: s.idx, hit, off };
  practice.at++;
  if (practice.at >= practice.order.length) return showResult();
  renderDots();
  practice.phase = "playing";
  practice.timer = window.setTimeout(playStep, hit ? 450 : 200);
}
function onPracticePitch(t: number, hz: number | null) {
  const c = hz === null ? null : cents(hz, baseHz);
  pChart.push(t, c);
  pChart.draw(t);
  if (!practice || practice.phase !== "listening") return;
  const tol = pChart.tol;
  const target = practice.order[practice.at].c;
  const hint = $("p-hint");
  if (c === null) {
    if (practice.holdStart && t - practice.lastVoiced > 150) practice.holdStart = 0;
    return;
  }
  practice.lastVoiced = t;
  const { off } = nearestStep(c, [target]);
  if (Math.abs(off) <= tol) {
    if (!practice.holdStart) { practice.holdStart = t; practice.holdOffs = []; }
    practice.holdOffs.push(off);
    hint.textContent = `Hold it… ${off >= 0 ? "+" : ""}${Math.round(off)}¢`;
    hint.className = "coach-hint ok";
    if (t - practice.holdStart > 600) {
      const mean = practice.holdOffs.reduce((a, b) => a + b, 0) / practice.holdOffs.length;
      finishStep(true, mean);
    }
  } else {
    practice.holdStart = 0;
    const far = Math.abs(off) > 250;
    hint.textContent = far ? "That's a different note. Listen again and match it." : off < 0 ? `Higher ↑  (${Math.round(-off)}¢ flat)` : `Lower ↓  (${Math.round(off)}¢ sharp)`;
    hint.className = `coach-hint ${far ? "muted" : "warn"}`;
    if (t - practice.stepStart > 9000) {
      hint.textContent += " · Tap “Hear note again”, or Skip.";
    }
  }
}
function showResult() {
  if (!practice) return;
  const res = practice.results;
  stopListening();
  clearTimeout(practice.timer);
  pChart.target = null;
  const hits = res.filter((r) => r.hit).length;
  const pct = Math.round((hits / res.length) * 100);
  const offs = res.filter((r) => r.hit).map((r) => Math.abs(r.off));
  const meanOff = offs.length ? Math.round(offs.reduce((a, b) => a + b, 0) / offs.length) : 0;
  if ((best[current.id] ?? -1) < pct) { best[current.id] = pct; store.set("best", best); renderList(); }
  // The advice: what each note tends to do, averaged over going up and down.
  const per = new Map<number, { offs: number[]; misses: number }>();
  for (const r of res) {
    const p = per.get(r.idx) ?? { offs: [], misses: 0 };
    if (r.hit) p.offs.push(r.off); else p.misses++;
    per.set(r.idx, p);
  }
  const tips: string[] = [];
  for (const [idx, p] of [...per].sort((a, b) => a[0] - b[0])) {
    const c = current.steps[idx];
    const quarter = c % 100 !== 0;
    const avg = p.offs.length ? p.offs.reduce((a, b) => a + b, 0) / p.offs.length : 0;
    if (p.misses) tips.push(`Note ${idx + 1} (${current.notes[idx]}) didn't land${quarter ? ". It's a quarter tone: aim between the two piano notes either side of it" : ""}. Tap it in the Learn tab and hum along.`);
    else if (Math.abs(avg) >= 10) tips.push(`Note ${idx + 1} (${current.notes[idx]}) sat ${Math.round(Math.abs(avg))}¢ ${avg > 0 ? "sharp: relax it down a touch" : "flat: lift it a touch"}${quarter ? `. Quarter tones like this one tend to drift toward the nearest piano note${avg > 0 ? " above" : " below"}` : ""}.`);
  }
  if (!tips.length) tips.push("Every note was close. Try Strict accuracy, or move on to the next maqam.");
  $("p-prompt").textContent = `${hits} of ${res.length} notes · ${pct}%`;
  $("p-hint").textContent = offs.length ? `On average your held notes were ${meanOff}¢ from the target (100¢ is a half step).` : "";
  $("p-hint").className = "coach-hint muted";
  $("p-result").replaceChildren(el("div", { class: "card result" },
    el("h3", { class: "section-title" }, "How to get closer"),
    el("ul", { class: "tips" }, ...tips.map((t) => el("li", {}, t))),
    el("div", { class: "lesson-actions" }, button("Practise again", "btn primary", () => startPractice()), button("Back to the lesson", "btn", () => selectTab("learn")))));
  practice = null;
  $("p-start").textContent = "Start practice";
  $("p-again").hidden = $("p-skip").hidden = true;
  renderDots();
  // Keep the last dots visible.
  $("p-dots").replaceChildren(...res.map((r) => el("li", { class: `dot-step ${r.hit ? "hit" : "miss"}` }, String(r.idx + 1))));
}
async function startPractice() {
  stopAll();
  pChart.tol = Number(($("p-tol") as HTMLSelectElement).value);
  pChart.clear();
  $("p-result").replaceChildren();
  practice = { order: practiceOrder(), at: 0, phase: "playing", holdStart: 0, holdOffs: [], lastVoiced: 0, stepStart: 0, results: [], timer: 0 };
  $("p-start").textContent = "Stop";
  $("p-again").hidden = $("p-skip").hidden = false;
  try {
    await listen(onPracticePitch);
  } catch (e) {
    resetPractice();
    $("p-hint").textContent = micError(e);
    return;
  }
  playStep();
}
$("p-start").addEventListener("click", () => (practice ? resetPractice() : void startPractice()));
$("p-again").addEventListener("click", () => playStep());
$("p-skip").addEventListener("click", () => { if (practice) { clearTimeout(practice.timer); silence(); finishStep(false, 0); } });
$("p-tol").addEventListener("change", () => { pChart.tol = Number(($("p-tol") as HTMLSelectElement).value); pChart.draw(performance.now()); });

// ------------------------------------------------------------------------------------------------ Free recite

const fChart = new Chart($("f-chart") as HTMLCanvasElement);
let heard: number[] = [];
let lastGuess = 0;
function renderGuess() {
  const voicedSeconds = heard.length / 60;
  const box = $("f-guess");
  if (voicedSeconds < 4) {
    box.replaceChildren(el("p", { class: "muted" }, heard.length ? `Keep going… (${Math.round(voicedSeconds)}s of voice so far)` : "Start listening and recite for a while."));
    return;
  }
  const g = guessMaqam(heard).slice(0, 4);
  const top = g[0].score || 1;
  box.replaceChildren(
    ...g.map((r, i) => el("div", { class: `guess-row${i === 0 ? " top" : ""}` },
      el("span", { class: "nm" }, MAQAM.get(r.id)!.name),
      el("span", { class: "bar" }, el("span", { style: `width:${Math.round((r.score / top) * 100)}%` } as unknown as Partial<HTMLSpanElement>)),
    )),
    el("p", { class: "muted note" }, voicedSeconds < 10 ? "Early guess: keep reciting." : "A rough guess from which notes you used. It assumes your base note is the maqam's base note."));
}
function onFreePitch(t: number, hz: number | null) {
  const c = hz === null ? null : cents(hz, baseHz);
  fChart.push(t, c);
  fChart.draw(t);
  if (c !== null) { heard.push(c); if (heard.length > 60 * 120) heard.shift(); }
  if (t - lastGuess > 1000) { lastGuess = t; renderGuess(); }
}
let freeOn = false;
async function toggleFree() {
  if (freeOn) { stopAll(); return; }
  stopAll();
  try { await listen(onFreePitch); } catch (e) { $("f-guess").replaceChildren(el("p", { class: "error" }, micError(e))); return; }
  freeOn = true;
  $("f-start").textContent = "Stop";
}
$("f-start").addEventListener("click", () => void toggleFree());
$("f-reset").addEventListener("click", () => { heard = []; fChart.clear(); renderGuess(); });
$("f-drone").addEventListener("change", (e) => drone((e.target as HTMLInputElement).checked));

function stopAll() {
  silence();
  if (practice) resetPractice();
  if (freeOn) { freeOn = false; $("f-start").textContent = "Start listening"; }
  if (!finding) stopListening();
}

// ------------------------------------------------------------------------------------------------ Tabs and routing

type Tab = "learn" | "practice" | "free";
const TABS: Tab[] = ["learn", "practice", "free"];
function selectTab(tab: Tab) {
  stopAll();
  for (const t of TABS) {
    $(`tab-${t}`).setAttribute("aria-selected", String(t === tab));
    $(`panel-${t}`).hidden = t !== tab;
  }
}
for (const t of TABS) $(`tab-${t}`).addEventListener("click", () => selectTab(t));
document.querySelector(".tabs")!.addEventListener("keydown", (e) => {
  const k = (e as KeyboardEvent).key;
  if (k !== "ArrowRight" && k !== "ArrowLeft") return;
  const i = TABS.findIndex((t) => $(`tab-${t}`).getAttribute("aria-selected") === "true");
  const n = TABS[(i + (k === "ArrowRight" ? 1 : 2)) % 3];
  selectTab(n);
  $(`tab-${n}`).focus();
});
window.addEventListener("hashchange", () => pick(location.hash.slice(1) as MaqamId));
document.addEventListener("visibilitychange", () => { if (document.hidden) { stopAll(); drone(false); } });

showBase();
const fromHash = location.hash.slice(1) as MaqamId;
pick(MAQAM.has(fromHash) ? fromHash : current.id);
renderGuess();
