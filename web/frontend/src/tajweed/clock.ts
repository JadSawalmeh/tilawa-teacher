/**
 * The madd clock: say a word with a madd or ghunnah and the app times how long you held it, in counts (harakat),
 * against the length the rule asks for. One count is set by the learner (tap it in, or pick a pace).
 */
import { HOP, TRACK_RATE, findHolds, relCents, trackPitch } from "../lib/contour";
import type { RuleId } from "../lib/tajweed";
import { RULE } from "./rules";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string)[]) => {
  const e = document.createElement(tag);
  const { class: cls, ...rest } = props;
  if (cls) e.className = cls;
  Object.assign(e, rest);
  e.append(...kids);
  return e;
};
const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(`tilawa:tajweed:clock-${k}`); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`tilawa:tajweed:clock-${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};

interface Drill { rule: RuleId; lengths: number[]; words: string[]; tip: string }
/** The rules that are held for a set length, with words to say (the held letter in each is the rule's). */
const DRILLS: Drill[] = [
  { rule: "madd-tabii", lengths: [2], words: ["قَالَ", "يَقُولُ", "فِيهِ", "نُوحِيهَآ"], tip: "Exactly two counts: shorter changes the word, longer is a mistake too." },
  { rule: "ghunnah", lengths: [2], words: ["إِنَّ", "ثُمَّ", "ٱلْجَنَّةَ", "أَمَّا"], tip: "Hold the hum in the nose for two counts on the doubled nūn or mīm." },
  { rule: "ikhfa", lengths: [2], words: ["مِن تَحْتِهَا", "أَنتُمْ", "مِن قَبْلُ", "عَنكُمْ"], tip: "The hidden n hums through the nose for two counts before the next letter." },
  { rule: "madd-muttasil", lengths: [4, 5], words: ["جَآءَ", "ٱلسَّمَآءِ", "سُوٓءَ", "شَآءَ"], tip: "Four or five counts. Pick one and use it every time in the same recitation." },
  { rule: "madd-munfasil", lengths: [4, 5], words: ["بِمَآ أُنزِلَ", "إِنَّآ أَعْطَيْنَٰكَ", "فِىٓ أَنفُسِكُمْ", "يَٰٓأَيُّهَا"], tip: "Four or five counts when reading on: the same length you give a muttaṣil, or shorter, never longer." },
  { rule: "madd-lazim", lengths: [6], words: ["ٱلضَّآلِّينَ", "ٱلْحَآقَّةُ", "ٱلطَّآمَّةُ", "دَآبَّةٍ"], tip: "Always six full counts: the longest madd." },
  { rule: "madd-arid", lengths: [2, 4, 6], words: ["ٱلْعَٰلَمِينَ", "نَسْتَعِينُ", "ٱلرَّحِيمِ", "يُوقِنُونَ"], tip: "Stopping at the end of an ayah: two, four or six counts. Pick one and keep it the same at every stop." },
  { rule: "madd-leen", lengths: [2, 4, 6], words: ["خَوْفٍ", "ٱلْبَيْتِ", "قُرَيْشٍ", "شَىْءٍ"], tip: "Only when stopping: the soft aw / ay may be held two, four or six counts." },
];
const PACES = [
  { s: 0.3, name: "Quick (ḥadr)" },
  { s: 0.4, name: "Medium (tadwīr)" },
  { s: 0.5, name: "Slow (taḥqīq)" },
];

let drill = DRILLS.find((d) => d.rule === store.get<RuleId>("rule", "madd-muttasil")) ?? DRILLS[3];
let length = store.get<number>("len", 4);
let countSec = store.get<number>("count", 0.4);
let wordAt = 0;
const history = new Map<RuleId, number[]>();

let audio: AudioContext | null = null;
const ac = () => { audio ??= new AudioContext(); if (audio.state === "suspended") void audio.resume(); return audio; };

function tick(at: number, accent: boolean) {
  const a = ac();
  const o = a.createOscillator(), g = a.createGain();
  o.frequency.value = accent ? 1320 : 880;
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.25, at + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
  o.connect(g); g.connect(a.destination); o.start(at); o.stop(at + 0.08);
}
/** Plays the count: a tick per count, and a held tone the length of the madd. */
function demo() {
  const a = ac();
  const t0 = a.currentTime + 0.1;
  for (let i = 0; i <= length; i++) tick(t0 + i * countSec, i === 0 || i === length);
  const o = a.createOscillator(), g = a.createGain(), lp = a.createBiquadFilter();
  o.type = "sawtooth"; o.frequency.value = 196; lp.frequency.value = 900;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.06, t0 + 0.05); g.gain.setValueAtTime(0.06, t0 + length * countSec - 0.05); g.gain.linearRampToValueAtTime(0, t0 + length * countSec);
  o.connect(lp); lp.connect(g); g.connect(a.destination); o.start(t0); o.stop(t0 + length * countSec + 0.05);
}

// ------------------------------------------------------------------------------------------------ Listening

let take: {
  stream: MediaStream; nodes: AudioNode[]; chunks: Float32Array[]; raf: number;
  voicedSince: number; lastVoice: number; heard: boolean; longest: number;
} | null = null;

async function start() {
  if (take) return finish();
  const a = ac();
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    $("c-verdict").textContent = e instanceof DOMException && e.name === "NotAllowedError" ? "Microphone access was blocked. Allow it in the address bar and try again." : "Couldn't open the microphone.";
    return;
  }
  const source = a.createMediaStreamSource(stream);
  const proc = a.createScriptProcessor(2048, 1, 1);
  const mute = a.createGain(); mute.gain.value = 0;
  const analyser = a.createAnalyser(); analyser.fftSize = 1024;
  const chunks: Float32Array[] = [];
  proc.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  source.connect(proc); proc.connect(mute); mute.connect(a.destination); source.connect(analyser);
  take = { stream, nodes: [source, proc, mute, analyser], chunks, raf: 0, voicedSince: 0, lastVoice: 0, heard: false, longest: 0 };
  $("c-start").textContent = "Stop";
  $("c-start").classList.add("recording");
  $("c-verdict").textContent = "Say the word, holding the coloured part…";
  $("c-verdict").className = "clock-verdict muted";
  const buf = new Float32Array(analyser.fftSize);
  // Live: time the current stretch of voice. The final number comes from analysing the whole take.
  let floor = 0.004;
  const loop = (t: number) => {
    if (!take) return;
    analyser.getFloatTimeDomainData(buf);
    let e = 0;
    for (let i = 0; i < buf.length; i++) e += buf[i] * buf[i];
    const rms = Math.sqrt(e / buf.length);
    if (!take.heard) floor = Math.max(0.002, floor * 0.9 + rms * 0.1); // background noise, learned before you speak
    const loud = rms > Math.max(0.01, floor * 3);
    if (loud) {
      if (!take.voicedSince || t - take.lastVoice > 120) take.voicedSince = t;
      take.lastVoice = t;
      take.heard = true;
      show((t - take.voicedSince) / 1000 / countSec, true);
    } else if (take.heard && t - take.lastVoice > 900) {
      void finish();
      return;
    }
    take.raf = requestAnimationFrame(loop);
  };
  take.raf = requestAnimationFrame(loop);
}

async function finish() {
  if (!take) return;
  const t = take;
  take = null;
  cancelAnimationFrame(t.raf);
  t.nodes.forEach((n) => n.disconnect());
  t.stream.getTracks().forEach((s) => s.stop());
  $("c-start").textContent = "Start";
  $("c-start").classList.remove("recording");
  const a = ac();
  const len = t.chunks.reduce((s, c) => s + c.length, 0);
  if (!t.heard || len < a.sampleRate * 0.3) { $("c-verdict").textContent = "I didn't hear you. Press Start and say the word."; return; }
  const buf = a.createBuffer(1, len, a.sampleRate);
  let o = 0;
  for (const c of t.chunks) { buf.getChannelData(0).set(c, o); o += c.length; }
  const off = new OfflineAudioContext(1, Math.ceil(buf.duration * TRACK_RATE), TRACK_RATE);
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  const x = (await off.startRendering()).getChannelData(0);
  const track = trackPitch(x);
  const holds = findHolds(track, relCents(track, 150), 0.12);
  if (!holds.length) { $("c-verdict").textContent = "I couldn't find a held vowel. Try again, a little louder."; return; }
  const longest = holds.reduce((m, h) => (h.end - h.start > m.end - m.start ? h : m));
  const counts = (longest.end - longest.start + HOP) / countSec;
  show(counts, false);
  verdict(counts);
}

// ------------------------------------------------------------------------------------------------ Display

const maxCounts = () => Math.max(...drill.lengths) + 2;
function show(counts: number, live: boolean) {
  const max = maxCounts();
  $("c-count").textContent = counts.toFixed(1);
  const fill = $("c-fill");
  fill.style.width = `${Math.min(100, (counts / max) * 100)}%`;
  fill.classList.toggle("live", live);
  const ok = Math.abs(counts - length) <= 0.5;
  fill.classList.toggle("ok", !live && ok);
  fill.classList.toggle("off", !live && !ok);
}
function verdict(counts: number) {
  const diff = counts - length;
  const v = $("c-verdict");
  if (Math.abs(diff) <= 0.5) { v.textContent = `Right length: ${counts.toFixed(1)} counts for ${length}.`; v.className = "clock-verdict ok"; }
  else if (diff < 0) { v.textContent = `Too short: ${counts.toFixed(1)} counts. Hold it about ${(-diff).toFixed(1)} counts longer.`; v.className = "clock-verdict no"; }
  else { v.textContent = `Too long: ${counts.toFixed(1)} counts. Let go about ${diff.toFixed(1)} counts sooner.`; v.className = "clock-verdict no"; }
  const h = history.get(drill.rule) ?? [];
  h.push(counts);
  history.set(drill.rule, h.slice(-5));
  renderHistory();
}
function renderHistory() {
  const h = history.get(drill.rule) ?? [];
  const box = $("c-history");
  if (!h.length) { box.replaceChildren(); return; }
  const spread = Math.max(...h) - Math.min(...h);
  box.replaceChildren(
    el("span", { class: "muted" }, "Your takes: "),
    ...h.map((c) => el("span", { class: `chip ${Math.abs(c - length) <= 0.5 ? "chip-ok" : "chip-no"}` }, c.toFixed(1))),
    h.length >= 3 ? el("span", { class: "muted" }, spread <= 1 ? " · nicely even: keeping the same length each time is part of the rule." : " · uneven: aim for the same length every time.") : "");
}

function renderMarks() {
  const max = maxCounts();
  $("c-marks").replaceChildren(...Array.from({ length: max + 1 }, (_, i) => el("span", { class: `mark${drill.lengths.includes(i) ? " target" : ""}`, style: `left:${(i / max) * 100}%` } as unknown as Partial<HTMLSpanElement>, String(i))));
  const z = $("c-zone");
  z.style.left = `${((length - 0.5) / max) * 100}%`;
  z.style.width = `${(1 / max) * 100}%`;
}

function render() {
  const r = RULE.get(drill.rule)!;
  $("c-rules").replaceChildren(...DRILLS.map((d) => {
    const info = RULE.get(d.rule)!;
    const b = el("button", { class: "legend-chip", type: "button" }, el("span", { class: "dot", style: `--c:${info.color}` } as unknown as Partial<HTMLSpanElement>), info.name);
    b.setAttribute("aria-pressed", String(d === drill));
    b.addEventListener("click", () => select(d.rule));
    return b;
  }));
  $("c-lengths").replaceChildren(...drill.lengths.map((n) => {
    const b = el("button", { class: "btn small", type: "button" }, `${n} counts`);
    b.setAttribute("aria-pressed", String(n === length));
    b.addEventListener("click", () => { length = n; store.set("len", n); render(); });
    return b;
  }));
  const word = drill.words[wordAt % drill.words.length];
  $("c-word").replaceChildren(el("span", { style: `color:${r.color}` } as unknown as Partial<HTMLSpanElement>, word));
  $("c-rule").textContent = `${r.name} · ${r.counts ?? ""}`;
  $("c-tip").textContent = drill.tip;
  renderMarks();
  show(0, true);
  renderHistory();
}

export function select(rule: RuleId) {
  const d = DRILLS.find((x) => x.rule === rule);
  if (!d) return;
  drill = d;
  wordAt = 0;
  if (!d.lengths.includes(length)) length = d.lengths[0];
  store.set("rule", rule); store.set("len", length);
  $("c-verdict").textContent = "";
  render();
}
export const clockRules = new Set(DRILLS.map((d) => d.rule));
export function stopClock() { if (take) void finish(); }

export function initClock() {
  const pace = $("c-pace") as HTMLSelectElement;
  const fill = () => {
    pace.replaceChildren(...PACES.map((p) => el("option", { value: String(p.s) }, `${p.name}: ${p.s} s`)));
    if (!PACES.some((p) => p.s === countSec)) pace.append(el("option", { value: String(countSec) }, `Yours: ${countSec.toFixed(2)} s`));
    pace.value = String(countSec);
  };
  fill();
  pace.addEventListener("change", () => { countSec = Number(pace.value); store.set("count", countSec); });
  // Tap the count: four taps or more at the pace you count with your fingers.
  let taps: number[] = [];
  $("c-tap").addEventListener("click", () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 1500) taps = [];
    taps.push(now);
    if (taps.length >= 4) {
      const gaps = taps.slice(1).map((t, i) => t - taps[i]);
      countSec = Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length / 10) / 100;
      countSec = Math.min(1, Math.max(0.2, countSec));
      store.set("count", countSec);
      fill();
      $("c-tap").textContent = `Count set: ${countSec.toFixed(2)} s`;
    } else $("c-tap").textContent = `Tap… ${taps.length}`;
  });
  $("c-demo").addEventListener("click", demo);
  $("c-start").addEventListener("click", () => void start());
  $("c-word-next").addEventListener("click", () => { wordAt++; render(); });
  render();
}
