import "@fontsource-variable/bricolage-grotesque/standard.css";
import "@fontsource/amiri-quran/arabic-400.css";
import "../arabic-font.css";
import "../app.css";
import "../tajweed/tajweed.css";
import "../maqam/maqam.css";
import "./imam.css";
import { HOP, TRACK_RATE, compare, estimateTonic, findHolds, relCents, trackPitch, type Comparison, type Hold, type Track } from "../lib/contour";
import { MAQAM, guessMaqam } from "../lib/maqam";
import { cents, detectPitch } from "../lib/pitch";
import { ayahKey, indexQuran, surahList, type QuranText, type QuranVerse, type SurahInfo } from "../lib/quran-words";
import { ayahAudio } from "../tajweed/rules";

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
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(`tilawa:imam:${k}`); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`tilawa:imam:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};
const secs = (s: number) => `${s.toFixed(1)} s`;
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/** Reciters on everyayah.com. The mujawwad recordings are the melodic, maqam-rich style. */
const RECITERS = [
  { id: "Minshawy_Mujawwad_192kbps", name: "Al-Minshāwī (mujawwad)" },
  { id: "Abdul_Basit_Mujawwad_128kbps", name: "ʿAbd al-Bāsiṭ (mujawwad)" },
  { id: "Mustafa_Ismail_48kbps", name: "Muṣṭafā Ismāʿīl" },
  { id: "Husary_128kbps", name: "Al-Ḥuṣarī" },
  { id: "Minshawy_Murattal_128kbps", name: "Al-Minshāwī (murattal)" },
  { id: "Abdul_Basit_Murattal_192kbps", name: "ʿAbd al-Bāsiṭ (murattal)" },
  { id: "Alafasy_128kbps", name: "Al-ʿAfāsī" },
  { id: "Maher_AlMuaiqly_64kbps", name: "Māhir al-Muʿayqilī" },
  { id: "Abdurrahmaan_As-Sudais_192kbps", name: "As-Sudays" },
  { id: "Saood_ash-Shuraym_128kbps", name: "Ash-Shuraym" },
];

let quran: QuranText;
let surahs: SurahInfo[];
let sel = store.get("sel", { reciter: RECITERS[0].id, s: 1, a: 2 });

// ------------------------------------------------------------------------------------------------ Audio

let audio: AudioContext | null = null;
function ac(): AudioContext {
  audio ??= new AudioContext();
  if (audio.state === "suspended") void audio.resume();
  return audio;
}
/** Mono 8 kHz copy of a buffer, for analysis. */
async function to8k(buf: AudioBuffer): Promise<Float32Array> {
  const len = Math.max(1, Math.ceil(buf.duration * TRACK_RATE));
  const off = new OfflineAudioContext(1, len, TRACK_RATE);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0);
}

/** A voice, analysed: trimmed to where the voice is, with its base note. */
interface Voice { buf: AudioBuffer; offset: number; t: Track; tonic: number; cents: Float32Array }
function analyse(buf: AudioBuffer, x: Float32Array): Voice | null {
  const full = trackPitch(x);
  let a = 0, b = full.hz.length - 1;
  while (a < full.hz.length && !full.hz[a]) a++;
  while (b > a && !full.hz[b]) b--;
  if (b - a < 30) return null;
  a = Math.max(0, a - 10); b = Math.min(full.hz.length, b + 10);
  const t = { hz: full.hz.slice(a, b), rms: full.rms.slice(a, b) };
  const tonic = estimateTonic(t.hz);
  return { buf, offset: a * HOP, t, tonic, cents: relCents(t, tonic) };
}

let playing: { src: AudioBufferSourceNode; btn: HTMLElement | null; start: number; from: number; who: "imam" | "you" } | null = null;
function stopPlaying() {
  if (!playing) return;
  try { playing.src.stop(); } catch { /* ended */ }
  playing.btn?.classList.remove("playing");
  playing = null;
}
function play(v: Voice, who: "imam" | "you", from = 0, dur?: number, btn: HTMLElement | null = null): AudioBufferSourceNode {
  stopPlaying();
  const a = ac();
  const src = a.createBufferSource();
  src.buffer = v.buf;
  src.connect(a.destination);
  src.start(a.currentTime + 0.02, Math.max(0, v.offset + from), dur);
  btn?.classList.add("playing");
  const me = { src, btn, start: a.currentTime + 0.02, from, who };
  playing = me;
  src.onended = () => { if (playing === me) { btn?.classList.remove("playing"); playing = null; draw(); } };
  animate();
  return src;
}

// ------------------------------------------------------------------------------------------------ State

let imam: Voice | null = null;
let imamHolds: Hold[] = [];
let you: Voice | null = null;
let result: Comparison | null = null;
let loadToken = 0;

async function load() {
  const token = ++loadToken;
  stopPlaying();
  imam = null; you = null; result = null;
  ($("i-play") as HTMLButtonElement).disabled = true;
  ($("i-rec") as HTMLButtonElement).disabled = true;
  $("i-result").replaceChildren();
  $("i-maqam").textContent = "";
  const v = quran.get(ayahKey(sel.s, sel.a));
  const info = surahs[sel.s - 1];
  $("i-ayah-text").replaceChildren(el("p", { class: "ayah-text" }, v?.words.join(" ") ?? ""), el("p", { class: "ayah-ref muted" }, `${info.nameEn} ${sel.s}:${sel.a}`));
  $("i-status").textContent = "Loading the recitation…";
  draw();
  try {
    const res = await fetch(ayahAudio(sel.reciter, sel.s, sel.a));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await ac().decodeAudioData(await res.arrayBuffer());
    if (token !== loadToken) return;
    $("i-status").textContent = "Listening to his melody…";
    await new Promise((r) => setTimeout(r, 20));
    const voice = analyse(buf, await to8k(buf));
    if (token !== loadToken) return;
    if (!voice) throw new Error("no voice found in the recording");
    imam = voice;
    imamHolds = findHolds(voice.t, voice.cents);
    const voiced = Array.from(voice.cents).filter((c) => !Number.isNaN(c));
    const g = guessMaqam(voiced)[0];
    const m = MAQAM.get(g.id)!;
    $("i-maqam").replaceChildren("His notes fit ", el("a", { class: "link", href: `/maqam/#${m.id}` }, `maqam ${m.name}`), ` best (a rough guess) · ${imamHolds.length} long notes · ${secs(voice.t.hz.length * HOP)}`);
    $("i-status").textContent = "";
    ($("i-play") as HTMLButtonElement).disabled = false;
    ($("i-rec") as HTMLButtonElement).disabled = false;
    draw();
  } catch (e) {
    if (token !== loadToken) return;
    $("i-status").textContent = `Couldn't load this recitation (${e instanceof Error ? e.message : e}). Try another reciter or ayah.`;
  }
}

// ------------------------------------------------------------------------------------------------ Recording

let rec: { stream: MediaStream; nodes: AudioNode[]; chunks: Float32Array[]; started: number; raf: number; live: { t: number; c: number }[] } | null = null;

async function startRecording() {
  if (!imam) return;
  stopPlaying();
  const a = ac();
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    $("i-rec-time").textContent = e instanceof DOMException && e.name === "NotAllowedError" ? "Microphone access was blocked. Allow it in the address bar and try again." : `Couldn't open the microphone (${e instanceof Error ? e.message : e}).`;
    return;
  }
  const source = a.createMediaStreamSource(stream);
  const proc = a.createScriptProcessor(4096, 1, 1);
  const mute = a.createGain(); mute.gain.value = 0;
  const analyser = a.createAnalyser(); analyser.fftSize = 2048;
  const chunks: Float32Array[] = [];
  proc.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  source.connect(proc); proc.connect(mute); mute.connect(a.destination); source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  rec = { stream, nodes: [source, proc, mute, analyser], chunks, started: performance.now(), raf: 0, live: [] };
  you = null; result = null;
  $("i-result").replaceChildren();
  const recBtn = $("i-rec");
  recBtn.classList.add("recording");
  recBtn.querySelector("span:last-child")!.textContent = "Stop";
  if (($("i-along") as HTMLInputElement).checked) play(imam, "imam");
  // Live pitch, only to show that it hears you; the comparison is made from the full recording afterwards.
  let liveBase = 0;
  const tick = () => {
    if (!rec) return;
    analyser.getFloatTimeDomainData(buf);
    const t = (performance.now() - rec.started) / 1000;
    const p = detectPitch(buf, a.sampleRate, { minHz: 70, maxHz: 800 });
    if (p && p.clarity > 0.8) {
      if (!liveBase) liveBase = p.hz;
      rec.live.push({ t, c: cents(p.hz, liveBase) });
    }
    $("i-rec-time").textContent = `Recording… ${clock(t)}`;
    draw();
    rec.raf = requestAnimationFrame(tick);
  };
  rec.raf = requestAnimationFrame(tick);
}

async function stopRecording() {
  if (!rec) return;
  const r = rec;
  rec = null;
  cancelAnimationFrame(r.raf);
  r.nodes.forEach((n) => n.disconnect());
  r.stream.getTracks().forEach((t) => t.stop());
  stopPlaying();
  const recBtn = $("i-rec");
  recBtn.classList.remove("recording");
  recBtn.querySelector("span:last-child")!.textContent = "Record again";
  const len = r.chunks.reduce((s, c) => s + c.length, 0);
  const a = ac();
  if (len < a.sampleRate * 0.5) { $("i-rec-time").textContent = "That was very short. Record the whole ayah."; draw(); return; }
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  let o = 0;
  for (const c of r.chunks) { data.set(c, o); o += c.length; }
  $("i-rec-time").textContent = "Comparing…";
  await new Promise((res) => setTimeout(res, 20));
  const v = analyse(buf, await to8k(buf));
  if (!v || !imam) { $("i-rec-time").textContent = "I couldn't hear a voice. Move closer to the microphone and try again."; draw(); return; }
  you = v;
  result = compare(imam, you);
  $("i-rec-time").textContent = `${secs(v.t.hz.length * HOP)} recorded`;
  showResult();
  draw();
}

// ------------------------------------------------------------------------------------------------ Feedback

function howFar(c: number): string {
  const a = Math.abs(c);
  if (a < 150) return "a little";
  if (a < 300) return "about a whole note";
  return `about ${Math.round(a / 200)} notes`;
}

function showResult() {
  if (!result || !imam || !you) return;
  const r = result;
  const overall = Math.round((r.melody + r.timing) / 2);
  // One tip per long note, with everything to fix on it.
  const notes = new Map<number, { score: number; text: string[] }>();
  const pacePct = Math.round(Math.abs(1 - r.pace) * 100);
  const holdTip = (i: number, text: string, sev: number) => {
    const t = notes.get(i) ?? { score: 0, text: [] };
    t.score += sev; t.text.push(text); notes.set(i, t);
  };
  r.holds.forEach((h, i) => {
    const refDur = h.ref.end - h.ref.start;
    const expect = refDur * r.pace;
    if (h.user.voiced < 0.1) {
      holdTip(i, `He holds this note for ${secs(refDur)}; I couldn't hear you hold it. Listen to him, then hold the vowel through.`, 3);
      return;
    }
    if (h.ratio < 0.7) holdTip(i, `He holds it ${secs(refDur)}; you held about ${secs(h.user.voiced)}. At your pace, aim for about ${secs(expect)}: hold it longer. Long notes like this are usually a madd, so count it out.`, 2 * (1 - h.ratio));
    else if (h.ratio > 1.5) holdTip(i, `You held it about ${secs(h.user.voiced)}, longer than his ${secs(refDur)} (aim for about ${secs(expect)} at your pace). Keep each madd type the same length every time.`, (h.ratio - 1) / 2);
    if (!Number.isNaN(h.pitchOff) && Math.abs(h.pitchOff) > 120) {
      holdTip(i, `You were ${howFar(h.pitchOff)} ${h.pitchOff < 0 ? "lower" : "higher"} than him here, measured from each of your base notes. ${h.pitchOff < 0 ? "Lift" : "Bring"} this note ${h.pitchOff < 0 ? "up" : "down"}: play his version and hum it before you recite.`, Math.min(2, Math.abs(h.pitchOff) / 200));
    }
  });
  const tips = [...notes].map(([i, t]) => {
    const h = r.holds[i];
    const imamBtn = button("Imam", "btn small", () => play(imam!, "imam", Math.max(0, h.ref.start - 0.4), h.ref.end - h.ref.start + 0.8, imamBtn));
    const youBtn = button("You", "btn small", () => play(you!, "you", Math.max(0, h.user.start - 0.4), h.user.end - h.user.start + 0.8, youBtn));
    return { score: t.score, node: el("li", { class: "tip" }, el("div", {}, el("strong", {}, `Long note ${i + 1}`), el("span", { class: "muted" }, ` at ${clock(h.ref.start)}`), ...t.text.map((x) => el("p", {}, x))), el("div", { class: "tip-actions" }, imamBtn, youBtn)) };
  });
  tips.sort((a, b) => b.score - a.score);
  const shown = tips.slice(0, 6).map((t) => t.node);
  const general: HTMLElement[] = [];
  if (r.pace < 0.8) general.push(el("li", {}, `You recited about ${pacePct}% faster than him. Slow down: tilawa is measured, and the long notes need room.`));
  else if (r.pace > 1.3) general.push(el("li", {}, `You recited about ${pacePct}% slower than him. That's fine while learning; once the melody is right, bring the pace closer.`));
  if (r.melody < 50) general.push(el("li", {}, "Your melody follows his loosely. Try “Recite along with him” with headphones, then record on your own."));
  if (!shown.length && !general.length) general.push(el("li", {}, "Very close to him. Try a longer ayah, or a mujawwad reciter with more melody."));
  const meter = (label: string, v: number, note: string) => el("div", { class: "meter" }, el("span", { class: "eyebrow" }, label), el("strong", {}, `${v}`), el("span", { class: "bar" }, el("span", { style: `width:${v}%` } as unknown as Partial<HTMLSpanElement>)), el("span", { class: "muted note" }, note));
  const both = button("Play you, then him", "btn small", () => {
    const src = play(you!, "you");
    src.addEventListener("ended", () => { if (!playing) play(imam!, "imam"); });
  });
  $("i-result").replaceChildren(
    el("div", { class: "meters" },
      meter("Overall", overall, ""),
      meter("Melody", r.melody, "how often your pitch follows his, within half a note"),
      meter("Long notes", r.timing, "how well your held notes keep his lengths, at your pace")),
    el("div", { class: "lesson-actions" }, both),
    shown.length || general.length ? el("h3", { class: "section-title" }, "How to sound more like him") : "",
    general.length ? el("ul", { class: "tips" }, ...general) : "",
    shown.length ? el("ol", { class: "tip-list" }, ...shown) : "");
}

// ------------------------------------------------------------------------------------------------ Chart

const canvas = $("i-chart") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
let W = 0, H = 0;
new ResizeObserver(() => {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  W = r.width; H = r.height;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}).observe(canvas);

let animating = false;
function animate() {
  if (animating) return;
  animating = true;
  const step = () => { draw(); if (playing) requestAnimationFrame(step); else animating = false; };
  requestAnimationFrame(step);
}

canvas.addEventListener("click", (e) => {
  // Tap the chart to hear the imam from there.
  if (!imam) return;
  const r = canvas.getBoundingClientRect();
  const left = 8, right = 8;
  const dur = imam.t.hz.length * HOP;
  const t = Math.max(0, ((e.clientX - r.left - left) / (r.width - left - right)) * dur);
  play(imam, "imam", t);
});

function draw() {
  if (!W) return;
  ctx.clearRect(0, 0, W, H);
  if (!imam) {
    ctx.fillStyle = "#5d5e66"; ctx.font = "500 14px system-ui, sans-serif"; ctx.textAlign = "center";
    ctx.fillText($("i-status").textContent || "Pick an ayah", W / 2, H / 2);
    ctx.textAlign = "start";
    return;
  }
  const n = imam.cents.length;
  const dur = n * HOP;
  const left = 8, right = 8, top = 14, bottom = 22;
  const vals = Array.from(imam.cents).filter((c) => !Number.isNaN(c)).sort((a, b) => a - b);
  const lo = Math.min(-200, vals[Math.floor(vals.length * 0.01)] - 150), hi = Math.max(1000, vals[Math.floor(vals.length * 0.99)] + 200);
  const x = (t: number) => left + (t / dur) * (W - left - right);
  const y = (c: number) => top + (1 - (c - lo) / (hi - lo)) * (H - top - bottom);
  // Base note and octave lines.
  ctx.font = "600 11px system-ui, sans-serif"; ctx.textBaseline = "bottom";
  for (const c of [0, 1200]) {
    if (c < lo || c > hi) continue;
    ctx.strokeStyle = c ? "rgb(23 24 29 / 0.12)" : "rgb(27 41 224 / 0.35)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(left, y(c)); ctx.lineTo(W - right, y(c)); ctx.stroke();
    ctx.fillStyle = c ? "#5d5e66" : "#1b29e0"; ctx.fillText(c ? "octave" : "base note", left + 4, y(c) - 2);
  }
  // His long notes; red when yours fell short or went off.
  const verdict = new Map(result?.holds.map((h) => [h.ref.start, h.ratio < 0.7 || h.ratio > 1.5 || Math.abs(h.pitchOff) > 120]));
  for (const h of imamHolds) {
    const bad = verdict.get(h.start);
    ctx.fillStyle = bad ? "rgb(214 69 58 / 0.14)" : bad === false ? "rgb(29 154 85 / 0.12)" : "rgb(217 138 28 / 0.14)";
    ctx.fillRect(x(h.start), top, x(h.end) - x(h.start), H - top - bottom);
  }
  ctx.font = "700 11px system-ui, sans-serif"; ctx.textBaseline = "top";
  imamHolds.forEach((h, i) => { ctx.fillStyle = verdict.get(h.start) ? "#b3261e" : "#8a5a12"; ctx.fillText(String(i + 1), x(h.start) + 3, 2); });
  ctx.font = "600 11px system-ui, sans-serif";
  // Time axis.
  ctx.fillStyle = "#5d5e66"; ctx.textBaseline = "alphabetic";
  const every = dur > 40 ? 10 : dur > 15 ? 5 : 2;
  for (let s = 0; s <= dur; s += every) ctx.fillText(`${s}s`, x(s) + 2, H - 6);
  const line = (cs: (k: number) => number, colour: string, width: number) => {
    ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.beginPath();
    let pen = false;
    for (let k = 0; k < n; k++) {
      const c = cs(k);
      if (Number.isNaN(c)) { pen = false; continue; }
      if (pen) ctx.lineTo(x(k * HOP), y(c)); else ctx.moveTo(x(k * HOP), y(c));
      pen = true;
    }
    ctx.stroke();
  };
  line((k) => imam!.cents[k], "rgb(23 24 29 / 0.55)", 3.5);
  if (result && you) line((k) => you!.cents[result!.map[k]], "#1b29e0", 2.2);
  // While recording: your live pitch, drawn on your own clock (lined up properly once you stop).
  if (rec?.live.length) {
    const first = rec.live[0];
    ctx.fillStyle = "#1b29e0";
    for (const p of rec.live) if (p.t <= dur) ctx.fillRect(x(p.t) - 1, y(p.c - first.c + (imam.cents.find((c) => !Number.isNaN(c)) ?? 0)) - 1, 2.5, 2.5);
  }
  // Playhead.
  if (playing) {
    const t = playing.from + Math.max(0, ac().currentTime - playing.start);
    const at = playing.who === "imam" ? t : result ? imamTimeOf(t) : t;
    ctx.strokeStyle = playing.who === "imam" ? "#17181d" : "#1b29e0"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x(at), top); ctx.lineTo(x(at), H - bottom); ctx.stroke();
  }
}
/** The imam's time that a moment of your recording lines up with. */
function imamTimeOf(userT: number): number {
  if (!result) return userT;
  const f = Math.round(userT / HOP);
  let best = 0;
  for (let k = 0; k < result.map.length; k++) if (result.map[k] <= f) best = k; else break;
  return best * HOP;
}

// ------------------------------------------------------------------------------------------------ Controls

function setSel(next: Partial<typeof sel>) {
  sel = { ...sel, ...next };
  const max = surahs[sel.s - 1].ayahs;
  sel.a = Math.min(Math.max(1, sel.a), max);
  store.set("sel", sel);
  ($("i-reciter") as HTMLSelectElement).value = sel.reciter;
  ($("i-surah") as HTMLSelectElement).value = String(sel.s);
  ($("i-ayah") as HTMLInputElement).value = String(sel.a);
  ($("i-ayah") as HTMLInputElement).max = String(max);
  void load();
}

$("i-play").addEventListener("click", () => {
  if (playing?.who === "imam" && !rec) return stopPlaying();
  if (imam) play(imam, "imam", 0, undefined, $("i-play"));
});
$("i-rec").addEventListener("click", () => (rec ? void stopRecording() : void startRecording()));
document.addEventListener("visibilitychange", () => { if (document.hidden && rec) void stopRecording(); });

async function init() {
  $("i-reciter").replaceChildren(...RECITERS.map((r) => el("option", { value: r.id }, r.name)));
  const verses = await fetch("/quran.json").then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.json() as Promise<QuranVerse[]>; });
  quran = indexQuran(verses);
  surahs = surahList(quran);
  $("i-surah").replaceChildren(...surahs.map((s) => el("option", { value: String(s.surah) }, `${s.surah}. ${s.nameEn}`)));
  if (!RECITERS.some((r) => r.id === sel.reciter)) sel.reciter = RECITERS[0].id;
  $("i-reciter").addEventListener("change", (e) => setSel({ reciter: (e.target as HTMLSelectElement).value }));
  $("i-surah").addEventListener("change", (e) => setSel({ s: Number((e.target as HTMLSelectElement).value), a: 1 }));
  $("i-ayah").addEventListener("change", (e) => setSel({ a: Number((e.target as HTMLInputElement).value) || 1 }));
  $("i-prev").addEventListener("click", () => setSel({ a: sel.a - 1 }));
  $("i-next").addEventListener("click", () => setSel({ a: sel.a + 1 }));
  setSel({});
}
init().catch((e) => { $("i-status").textContent = `Couldn't load the Quran text (${e instanceof Error ? e.message : e}).`; });
