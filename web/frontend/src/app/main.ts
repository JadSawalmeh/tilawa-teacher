import "@fontsource-variable/bricolage-grotesque/standard.css";
import "@fontsource/amiri-quran/arabic-400.css";
import "../arabic-font.css";
import "../app.css";
import "./app.css";
import type { CheckerEvent, EngineEvent, MemorizationPassage, PositionEvent, TilawaSession } from "@tilawa/core";
import type { LoadProgress, Microphone, Tilawa } from "@tilawa/core/web";
import { compare, type Comparison } from "../lib/contour";
import { EXPLAIN, isShown } from "../lib/explain";
import { prepareMic } from "../lib/mic";
import { ayahKey, displayIndex, indexQuran, surahList, type QuranText, type QuranVerse, type SurahInfo } from "../lib/quran-words";
import { tajweedWords } from "../lib/tajweed";
import { RULE } from "../tajweed/rules";
import { ac, analyse, bufferOf, concat, loadAudio, nowPlaying, play, record, resample, splitPhrases, stopPlayback, type Recorder, type Voice } from "./audio";
import { drawMelody, melodyTips } from "./chart";
import { KIND, checkAyah, helperState, onHelperState, watchHelper, type AyahCheck, type HelperState, type Issue } from "./helper";
import { clearHistory, history as pastSessions, save, summarise, type SessionRecord } from "./progress";

// ------------------------------------------------------------------------------------------------ Helpers

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Kid = Node | string | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") e.className = String(v);
    else if (k === "style") e.setAttribute("style", String(v));
    else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v as EventListener);
    else if (k in e) (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const arDigits = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
const pad3 = (n: number) => String(n).padStart(3, "0");

const ASSET_BASE = new URL(import.meta.env.VITE_TILAWA_ASSET_BASE ?? "/v2/", location.href).href;

type Mode = "recite" | "memorise" | "imitate";

/** Reciters on everyayah.com. Mujawwad recordings are the slow, melodic style. */
const RECITERS = [
  { id: "Husary_128kbps", name: "Al-Ḥuṣarī" },
  { id: "Husary_Muallim_128kbps", name: "Al-Ḥuṣarī (teaching, slow)" },
  { id: "Minshawy_Murattal_128kbps", name: "Al-Minshāwī" },
  { id: "Minshawy_Mujawwad_192kbps", name: "Al-Minshāwī (mujawwad)" },
  { id: "Abdul_Basit_Murattal_192kbps", name: "ʿAbd al-Bāsiṭ" },
  { id: "Abdul_Basit_Mujawwad_128kbps", name: "ʿAbd al-Bāsiṭ (mujawwad)" },
  { id: "Mustafa_Ismail_48kbps", name: "Muṣṭafā Ismāʿīl" },
  { id: "Alafasy_128kbps", name: "Al-ʿAfāsī" },
  { id: "Maher_AlMuaiqly_64kbps", name: "Māhir al-Muʿayqilī" },
  { id: "Abdurrahmaan_As-Sudais_192kbps", name: "As-Sudays" },
  { id: "Saood_ash-Shuraym_128kbps", name: "Ash-Shuraym" },
];
const ayahUrl = (reciter: string, s: number, a: number) => `https://everyayah.com/data/${reciter}/${pad3(s)}${pad3(a)}.mp3`;
const wordUrl = (s: number, a: number, w: number) => `https://audio.qurancdn.com/wbw/${pad3(s)}_${pad3(a)}_${pad3(w + 1)}.mp3`;

const INTRO: Record<Mode, [string, string]> = {
  recite: ["Recite a passage", "Pick a passage and press Start. Tilawa follows you word by word, flags missed or wrong words, and (with the Tajweed AI on) checks your tajweed after every ayah. Tap any word to hear it."],
  memorise: ["Memorise a passage", "The words stay hidden and appear as you say them. Stuck? Press Hint (H). Turn on “Must fix mistakes” and the text won't move on until you correct a mistake."],
  imitate: ["Imitate the imam", "The imam recites a phrase, then it's your turn: repeat it straight after him. You get a melody score for each phrase, and a tajweed check for the whole ayah."],
};

// ------------------------------------------------------------------------------------------------ Settings

const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(`tilawa:app:${k}`); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`tilawa:app:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};
const sel = store.get("sel", { surah: 1, from: 1, to: 7, reciter: RECITERS[0].id, colours: true, hide: true, fix: false, phrases: true });
let mode: Mode = (["recite", "memorise", "imitate"] as const).find((m) => location.hash === `#${m}`) ?? store.get<Mode>("mode", "recite");

let quran: QuranText;
let surahs: SurahInfo[];

// ------------------------------------------------------------------------------------------------ The passage on screen

interface WordState {
  key: string;
  s: number;
  a: number;
  w: number;
  text: string;
  span: HTMLSpanElement;
  mistakes: Map<string, CheckerEvent>;
  check?: { ref: string; heard: string; issues: Issue[] };
}
let words = new Map<string, WordState>();
let order: string[] = [];
/** The user's own audio for each ayah ("s:a"), for playback in the word popup. */
const yourAyah = new Map<string, AudioBuffer>();
const checks = new Map<string, AyahCheck>();

function passage(): { s: number; from: number; to: number } {
  return { s: sel.surah, from: sel.from, to: sel.to };
}

function renderPassage() {
  const { s, from, to } = passage();
  const box = $("verses");
  words = new Map();
  order = [];
  const frag: Node[] = [];
  if (from === 1 && s !== 1 && s !== 9) frag.push(el("p", { class: "basmala" }, "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ"));
  for (let a = from; a <= to; a++) {
    const ay = quran.get(ayahKey(s, a));
    if (!ay) continue;
    const tj = tajweedWords(ay.words);
    const ayahEl = el("span", { class: "ayah", "data-ayah": `${s}:${a}` });
    ay.words.forEach((text, w) => {
      const key = `${s}:${a}:${w}`;
      const span = el("span", { class: "w", "data-key": key, tabindex: "0" });
      for (const c of tj[w].clusters) {
        const info = c.rule ? RULE.get(c.rule) : undefined;
        if (info && info.shown && c.rule !== "silent") span.append(el("span", { class: "tj", style: `--c:${info.color}`, title: info.name }, c.text));
        else if (c.rule === "silent") span.append(el("span", { class: "tj silent" }, c.text));
        else span.append(c.text);
      }
      ayahEl.append(span, " ");
      const st: WordState = { key, s, a, w, text, span, mistakes: new Map() };
      words.set(key, st);
      order.push(key);
      const prev = checks.get(`${s}:${a}`)?.words.find((x) => x.index === w);
      if (prev) st.check = prev;
      paintWord(st);
    });
    ayahEl.append(el("span", { class: "ayah-num" }, `۝${arDigits(a)}`), " ");
    frag.push(ayahEl);
  }
  box.replaceChildren(...frag);
  box.classList.toggle("no-colours", !sel.colours);
  renderLegend();
}

function renderLegend() {
  if (!sel.colours) return $("legend").replaceChildren();
  const seen = new Map<string, string>();
  $("verses").querySelectorAll<HTMLElement>(".tj[title]").forEach((e) => seen.set(e.title, e.style.getPropertyValue("--c")));
  $("legend").replaceChildren(...[...seen].map(([name, c]) => el("span", { class: "legend-item" }, el("i", { style: `background:${c}` }), name)));
}

function paintWord(st: WordState) {
  const open = [...st.mistakes.values()];
  st.span.classList.toggle("err", open.length > 0);
  const issues = st.check?.issues ?? [];
  st.span.classList.toggle("tjerr", issues.length > 0);
  if (issues.length) {
    const worst = [...issues].sort((a, b) => b.severity - a.severity)[0];
    st.span.style.setProperty("--tjc", KIND[worst.kind].color);
  } else st.span.style.removeProperty("--tjc");
  st.span.classList.toggle("tjok", !!st.check && !issues.length);
}

function setReached(key: string | null) {
  // Everything before `key` said, `key` current.
  const at = key ? order.indexOf(key) : -1;
  order.forEach((k, i) => {
    const sp = words.get(k)!.span;
    sp.classList.toggle("said", i < at || (at >= 0 && i === at && run?.kind === "imitate"));
    sp.classList.toggle("current", i === at);
  });
  if (at >= 0) {
    const sp = words.get(order[at])!.span;
    const r = sp.getBoundingClientRect();
    if (r.top < 140 || r.bottom > innerHeight - 140) sp.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}

/** Memorise: hide words after `upto` (the index in `order` of the furthest word to show). */
function veil(upto: number) {
  const hide = mode === "memorise" && sel.hide && !!run;
  order.forEach((k, i) => words.get(k)!.span.classList.toggle("veiled", hide && i > upto && !words.get(k)!.span.classList.contains("peek")));
}

// ------------------------------------------------------------------------------------------------ Status, dock

function status(title: string, detail = "") {
  $("status").textContent = title;
  $("status-detail").textContent = detail;
}
function setLevel(v: number) { document.documentElement.style.setProperty("--level", String(Math.max(0, Math.min(1, v)))); }
function setRun(state: "idle" | "loading" | "running" | "imam" | "you" | "checking") {
  document.body.dataset.run = state;
  const label = state === "idle" ? "Start" : state === "loading" ? "Cancel" : "Stop";
  $("btn-main-label").textContent = label;
  $("btn-main").setAttribute("aria-label", label);
  for (const id of ["p-surah", "p-from", "p-to", "p-reciter"]) ($(id) as HTMLInputElement).disabled = state !== "idle";
}
function banner(text: string | null, tone: "warn" | "info" = "warn") {
  const b = $("banner");
  b.hidden = !text;
  b.textContent = text ?? "";
  b.dataset.tone = tone;
}

// ------------------------------------------------------------------------------------------------ Feedback panel

function intro() {
  $("intro-title").textContent = INTRO[mode][0];
  $("intro-text").textContent = INTRO[mode][1];
}

function resetFeedback() {
  $("feedback").replaceChildren(el("div", { class: "card empty-card" }, el("h2", { id: "intro-title" }), el("p", { id: "intro-text", class: "muted" })));
  intro();
  $("melody").hidden = true;
  $("phrases").replaceChildren();
  $("melody-tips").replaceChildren();
}

function feedbackCard(id: string): HTMLElement {
  $("feedback").querySelector(".empty-card")?.remove();
  let card = $("feedback").querySelector<HTMLElement>(`[data-card="${id}"]`);
  if (!card) {
    card = el("div", { class: "card ayah-card", "data-card": id });
    $("feedback").prepend(card);
  }
  return card;
}

function showAyahFeedback(s: number, a: number, check: AyahCheck | null, note?: string) {
  const card = feedbackCard(`${s}:${a}`);
  const ay = quran.get(ayahKey(s, a));
  const wordErrs = order.filter((k) => k.startsWith(`${s}:${a}:`)).map((k) => words.get(k)!).filter((w) => w.mistakes.size);
  const head = el("div", { class: "card-head" },
    el("h2", {}, `${ay?.surahNameEn ?? "Surah"} ${s}:${a}`),
    check ? el("span", { class: `pill ${check.score >= 90 ? "good" : check.score >= 70 ? "ok" : "bad"}` }, `Tajweed ${check.score}`) : null);
  const items: HTMLElement[] = [];
  for (const w of wordErrs)
    for (const m of w.mistakes.values()) if (isShown(m)) items.push(issueRow(w, EXPLAIN[m.errorClass].label, EXPLAIN[m.errorClass].text, "#d6453a"));
  if (check)
    for (const wc of check.words)
      for (const is of wc.issues) {
        const w = words.get(`${s}:${a}:${wc.index}`);
        if (w) items.push(issueRow(w, is.title, is.detail, KIND[is.kind].color));
      }
  const yours = yourAyah.get(`${s}:${a}`);
  const actions = el("div", { class: "row-actions" },
    yours ? el("button", { class: "btn small ghost", type: "button", onclick: () => void play(yours) }, "▶ You") : null,
    el("button", { class: "btn small ghost", type: "button", onclick: () => void playImamAyah(s, a) }, "▶ Imam"));
  const body = items.length ? el("ul", { class: "issues" }, ...items)
    : el("p", { class: "muted" }, check ? "No tajweed problems found in this ayah. ✓" : note ?? (helperState() === "on" ? "Checking tajweed…" : "No word mistakes. Turn on the Tajweed AI to check the rules too."));
  card.replaceChildren(head, body, actions);
}

function issueRow(w: WordState, title: string, detail: string, color: string): HTMLElement {
  return el("li", { class: "issue", style: `--c:${color}`, onclick: () => openWord(w.key) },
    el("span", { class: "issue-word quran", lang: "ar", dir: "rtl" }, w.text),
    el("span", { class: "issue-text" }, el("strong", {}, title), el("span", { class: "muted" }, detail)));
}

async function playImamAyah(s: number, a: number) {
  try { await play(await loadAudio(ayahUrl(sel.reciter, s, a))); } catch { status("Couldn't load the imam's recording"); }
}

// ------------------------------------------------------------------------------------------------ Word popup

let popFor: string | null = null;
function openWord(key: string) {
  const w = words.get(key);
  if (!w) return;
  popFor = key;
  const pop = $("pop");
  const lines: HTMLElement[] = [];
  for (const m of w.mistakes.values()) if (isShown(m)) lines.push(el("li", { style: "--c:#d6453a" }, el("strong", {}, EXPLAIN[m.errorClass].label), el("span", {}, EXPLAIN[m.errorClass].text)));
  for (const is of w.check?.issues ?? []) {
    const learn = KIND[is.kind].learn;
    lines.push(el("li", { style: `--c:${KIND[is.kind].color}` }, el("strong", {}, is.title), el("span", {}, is.detail),
      learn ? el("a", { href: "#", class: "link", onclick: (e: Event) => { e.preventDefault(); openSheet("learn", learn); } }, "Learn this rule →") : null));
  }
  // The tajweed rules on this word, from the text.
  const ay = quran.get(ayahKey(w.s, w.a))!;
  const rules = new Map<string, string>();
  for (const c of tajweedWords(ay.words)[w.w].clusters) if (c.rule && c.rule !== "silent") { const r = RULE.get(c.rule)!; rules.set(r.name, r.color); }
  const yours = yourAyah.get(`${w.s}:${w.a}`);
  pop.replaceChildren(...([
    el("div", { class: "pop-word quran", lang: "ar", dir: "rtl" }, w.text),
    w.check && w.check.issues.length ? el("div", { class: "pop-phon" }, el("span", {}, "Should be: ", el("b", { lang: "ar", dir: "rtl" }, w.check.ref)), el("span", {}, "Heard: ", el("b", { lang: "ar", dir: "rtl" }, w.check.heard || "—"))) : null,
    el("div", { class: "row-actions" },
      el("button", { class: "btn small primary", type: "button", onclick: () => void new Audio(wordUrl(w.s, w.a, w.w)).play() }, "▶ Hear the word"),
      el("button", { class: "btn small ghost", type: "button", onclick: () => void playImamAyah(w.s, w.a) }, "▶ Imam, whole ayah"),
      yours ? el("button", { class: "btn small ghost", type: "button", onclick: () => void play(yours) }, "▶ You") : null),
    lines.length ? el("ul", { class: "pop-issues" }, ...lines) : el("p", { class: "muted" }, w.check ? "Said well. ✓" : "No problems noted on this word."),
    rules.size ? el("div", { class: "pop-rules" }, "Rules here: ", ...[...rules].map(([n, c]) => el("span", { class: "rule-chip", style: `--c:${c}` }, n))) : null,
  ].filter((x) => !!x) as HTMLElement[]));
  pop.hidden = false;
  const r = w.span.getBoundingClientRect();
  const pw = Math.min(360, innerWidth - 24);
  pop.style.width = `${pw}px`;
  pop.style.left = `${Math.max(12, Math.min(innerWidth - pw - 12, r.left + r.width / 2 - pw / 2))}px`;
  const below = r.bottom + 10 + pop.offsetHeight < innerHeight - 90;
  pop.style.top = `${below ? r.bottom + 10 : Math.max(70, r.top - pop.offsetHeight - 10)}px`;
}
function closePop() { $("pop").hidden = true; popFor = null; }
$("verses").addEventListener("click", (e) => {
  const sp = (e.target as Element).closest<HTMLElement>(".w");
  if (!sp) return;
  e.stopPropagation();
  if (popFor === sp.dataset.key) return closePop();
  if (sp.classList.contains("veiled")) return;
  openWord(sp.dataset.key!);
});
$("verses").addEventListener("keydown", (e) => {
  const sp = (e.target as Element).closest<HTMLElement>(".w");
  if (sp && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openWord(sp.dataset.key!); }
});
document.addEventListener("click", (e) => { if (!$("pop").hidden && !(e.target as Element).closest("#pop")) closePop(); });
addEventListener("scroll", () => { if (!$("pop").hidden) closePop(); }, { passive: true });

// ------------------------------------------------------------------------------------------------ Tajweed checks (queued)

let checkQueue: Promise<unknown> = Promise.resolve();
const pending = new Set<string>();
function queueCheck(s: number, a: number, pcm16k: Float32Array, rec: SessionRecord) {
  const k = `${s}:${a}`;
  if (helperState() !== "on") { showAyahFeedback(s, a, null); return; }
  if (pcm16k.length < 16000 * 0.6) return;
  pending.add(k);
  showAyahFeedback(s, a, null, "Checking tajweed…");
  checkQueue = checkQueue.then(async () => {
    try {
      const c = await checkAyah(s, a, pcm16k);
      checks.set(k, c);
      for (const wc of c.words) {
        const w = words.get(`${s}:${a}:${wc.index}`);
        if (!w) continue;
        w.check = wc;
        paintWord(w);
        for (const is of wc.issues) rec.tajweed.push({ key: w.key, kind: is.kind, title: is.title });
      }
      (rec as SessionRecord & { _scores?: number[] })._scores = [...((rec as SessionRecord & { _scores?: number[] })._scores ?? []), c.score];
      showAyahFeedback(s, a, c);
    } catch (e) {
      console.warn(e);
      showAyahFeedback(s, a, null, "The tajweed check failed for this ayah. Is the Tajweed AI still running?");
    } finally {
      pending.delete(k);
    }
  });
}

// ------------------------------------------------------------------------------------------------ The engine (Recite, Memorise)

let tilawaPromise: Promise<Tilawa> | null = null;
let loadAbort: AbortController | null = null;
function loadTilawa(): Promise<Tilawa> {
  if (tilawaPromise) return tilawaPromise;
  const abort = (loadAbort = new AbortController());
  const done = { model: 0, reference: 0, warmup: 0 };
  const W = { model: 0.75, reference: 0.2, warmup: 0.05 };
  tilawaPromise = Promise.all([import("@tilawa/core/web"), import("onnxruntime-web/all")]).then(([web]) =>
    web.createTilawa({
      assetBase: ASSET_BASE,
      signal: abort.signal,
      onProgress: (p: LoadProgress) => {
        done[p.stage] = p.fraction;
        const all = Object.entries(done).reduce((n, [k, f]) => n + f * W[k as keyof typeof W], 0);
        status(`Loading the listener… ${Math.floor(all * 100)}%`, p.fromCache ? "From this device." : "Downloading once; next time it starts straight away.");
      },
    }));
  tilawaPromise.catch(() => (tilawaPromise = null));
  return tilawaPromise;
}

interface EngineRun {
  kind: "engine";
  session: TilawaSession;
  mic: Microphone | null;
  audio: { pcm: Float32Array; at: number }[];
  /** Session time (ms) the follower first reached each ayah. */
  firstSeen: Map<number, number>;
  current: number;
  closed: Set<number>;
  furthest: number;
  hints: number;
  rec: SessionRecord;
}
interface ImitateRun {
  kind: "imitate";
  stop: boolean;
  skip: boolean;
  recorder: Recorder | null;
  replay: (() => void) | null;
  rec: SessionRecord;
  melody: number[];
}
let run: EngineRun | ImitateRun | null = null;

function newRecord(): SessionRecord {
  const p = passage();
  return { at: Date.now(), mode, surah: p.s, from: p.from, to: p.to, ayahs: 0, words: [], tajweed: [] };
}

/** Audio from session time `from` to `to` (ms), mono 16 kHz. */
function audioBetween(r: EngineRun, from: number, to: number): Float32Array {
  const parts: Float32Array[] = [];
  for (const c of r.audio) {
    const end = c.at + (c.pcm.length / 16);
    if (end < from || c.at > to) continue;
    const a = Math.max(0, Math.round((from - c.at) * 16)), b = Math.min(c.pcm.length, Math.round((to - c.at) * 16));
    if (b > a) parts.push(c.pcm.subarray(a, b));
  }
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const sessionNow = (r: EngineRun) => { const last = r.audio[r.audio.length - 1]; return last ? last.at + last.pcm.length / 16 : 0; };

function closeAyah(r: EngineRun, a: number, endMs: number) {
  if (r.closed.has(a)) return;
  r.closed.add(a);
  r.rec.ayahs++;
  const p = passage();
  const seen = r.firstSeen.get(a) ?? 0;
  const prevSeen = r.firstSeen.get(a - 1);
  // Generous edges: the follower reaches an ayah a little after its first word. The checker ignores extra sound
  // at either end.
  const start = a === p.from || prevSeen === undefined ? 0 : Math.max(prevSeen, seen - 3500);
  const pcm = audioBetween(r, start, endMs);
  yourAyah.set(`${p.s}:${a}`, bufferOf(pcm, 16000));
  queueCheck(p.s, a, pcm, r.rec);
}

async function startEngine() {
  let prepared = prepareMic();
  const p = passage();
  setRun("loading");
  status("Loading the listener…");
  try {
    const tilawa = await loadTilawa();
    const pass: MemorizationPassage = { surah: p.s, fromAyah: p.from, toAyah: p.to };
    const session = tilawa.startMemorization(pass, { confirm: { after: "next-word" } });
    const r: EngineRun = { kind: "engine", session, mic: null, audio: [], firstSeen: new Map(), current: p.from, closed: new Set(), furthest: -1, hints: 0, rec: newRecord() };
    session.onAudio((pcm, at) => r.audio.push({ pcm: new Float32Array(pcm), at }));
    session.subscribe((e) => onEvent(r, e));
    const mic = prepared ? { onLevel: (db: number) => setLevel((db + 60) / 50), prepared } : { onLevel: (db: number) => setLevel((db + 60) / 50) };
    prepared = null;
    r.mic = await tilawa.listen(session, mic);
    run = r;
    resetFeedback();
    setRun("running");
    veil(-1);
    setReached(null);
    status(mode === "memorise" ? "Listening — recite from memory" : "Listening — start reciting", `${quran.get(ayahKey(p.s, p.from))?.surahNameEn} ${p.s}:${p.from}–${p.to}`);
  } catch (e) {
    prepared?.release();
    setRun("idle");
    if (e instanceof Error && e.name === "AbortError") return status("Ready");
    const reason = (e as { reason?: string }).reason;
    status(reason === "denied" ? "Microphone blocked" : "Couldn't start", reason === "denied" ? "Allow the microphone from the icon beside the address bar, then try again." : e instanceof Error ? e.message : String(e));
  }
}

function onEvent(r: EngineRun, e: EngineEvent) {
  if (run !== r) return;
  if (e.type === "position") onPosition(r, e);
  else if (e.type === "checker") onChecker(r, e);
}

function onPosition(r: EngineRun, e: PositionEvent) {
  const top = e.observed[0];
  if (e.state !== "locked" || !top) {
    if (e.state === "lost") status("Lost your place", "Keep reciting and it will find you again.");
    return;
  }
  const { surah, ayah, word } = top.word;
  const p = passage();
  if (surah !== p.s || ayah < p.from || ayah > p.to) return;
  if (!r.firstSeen.has(ayah)) r.firstSeen.set(ayah, e.timeMs);
  // Moving on: the ayahs before this one are finished.
  if (ayah > r.current) {
    for (let a = r.current; a < ayah; a++) closeAyah(r, a, e.timeMs + 300);
    r.current = ayah;
  }
  const key = `${surah}:${ayah}:${displayIndex(surah, ayah, word)}`;
  const at = order.indexOf(key);
  if (at < 0) return;
  r.furthest = Math.max(r.furthest, at);
  setReached(key);
  status(mode === "memorise" ? "Following you" : "Following you", `${quran.get(ayahKey(surah, ayah))?.surahNameEn} ${surah}:${ayah}`);
  updateVeil(r);
}

/** In Memorise, the text shows up to the furthest word, except past an uncorrected mistake when "Must fix" is on. */
function updateVeil(r: EngineRun) {
  if (mode !== "memorise") return;
  let upto = r.furthest;
  const firstOpen = order.findIndex((k) => words.get(k)!.mistakes.size > 0);
  if (sel.fix && firstOpen >= 0) {
    upto = Math.min(upto, firstOpen);
    const w = words.get(order[firstOpen])!;
    banner(`Fix this mistake to carry on: go back and recite from “${w.text}”.`);
    document.body.dataset.blocked = "1";
  } else {
    banner(null);
    delete document.body.dataset.blocked;
  }
  veil(upto);
}

function onChecker(r: EngineRun, e: CheckerEvent) {
  if (!isShown(e)) return;
  const { surah, ayah, word } = e.location;
  const w = words.get(`${surah}:${ayah}:${displayIndex(surah, ayah, word)}`);
  if (!w) return;
  if (e.state === "confirmed") {
    w.mistakes.set(e.id, e);
    if ("vibrate" in navigator) navigator.vibrate?.(60);
  } else if (e.state === "resolved") w.mistakes.delete(e.id);
  else return;
  paintWord(w);
  showAyahFeedback(surah, ayah, checks.get(`${surah}:${ayah}`) ?? null);
  updateVeil(r);
}

async function stopEngine(r: EngineRun) {
  run = null;
  setRun("checking");
  status("Finishing…");
  try { await r.mic?.stop(); } catch (e) { console.error(e); }
  const end = sessionNow(r);
  if (r.firstSeen.has(r.current)) closeAyah(r, r.current, end);
  for (const m of r.session.mistakes().filter(isShown)) {
    const { surah, ayah, word } = m.location;
    r.rec.words.push({ key: `${surah}:${ayah}:${displayIndex(surah, ayah, word)}`, kind: m.errorClass });
  }
  r.session.dispose();
  setLevel(0);
  banner(null);
  delete document.body.dataset.blocked;
  veil(Infinity);
  await finish(r.rec, r.hints);
}

async function finish(rec: SessionRecord, hints = 0) {
  if (pending.size) status("Checking tajweed…", "A few seconds per ayah.");
  await checkQueue;
  const scores = (rec as SessionRecord & { _scores?: number[] })._scores;
  delete (rec as SessionRecord & { _scores?: number[] })._scores;
  if (scores?.length) rec.score = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  if (hints) rec.hints = hints;
  if (rec.ayahs) save(rec);
  setRun("idle");
  const parts = [`${rec.ayahs} ayah${rec.ayahs === 1 ? "" : "s"}`];
  if (rec.words.length) parts.push(`${rec.words.length} word mistake${rec.words.length === 1 ? "" : "s"}`);
  if (rec.score !== undefined) parts.push(`tajweed ${rec.score}/100`);
  if (rec.melody !== undefined) parts.push(`melody ${rec.melody}/100`);
  status(rec.ayahs ? "Done" : "Stopped", rec.ayahs ? parts.join(" · ") + ". Tap underlined words to see what to fix." : "");
}

function hint() {
  const r = run;
  if (!r || r.kind !== "engine" || mode !== "memorise") return;
  const next = order.findIndex((k, i) => i > r.furthest && words.get(k)!.span.classList.contains("veiled"));
  if (next < 0) return;
  words.get(order[next])!.span.classList.add("peek");
  words.get(order[next])!.span.classList.remove("veiled");
  r.hints++;
}

// ------------------------------------------------------------------------------------------------ Imitate

let shown: { imam: Voice | null; you: Voice | null; cmp: Comparison | null } = { imam: null, you: null, cmp: null };
function drawChart() {
  const p = nowPlaying();
  const head = p && shown.imam && p.tag === "imam" ? p.at - shown.imam.offset : undefined;
  drawMelody($<HTMLCanvasElement>("chart"), shown.imam, shown.you, shown.cmp, head);
}
(function loop() { if (!$("melody").hidden) drawChart(); requestAnimationFrame(loop); })();

async function startImitate() {
  const p = passage();
  const r: ImitateRun = { kind: "imitate", stop: false, skip: false, recorder: null, replay: null, rec: newRecord(), melody: [] };
  run = r;
  resetFeedback();
  $("melody").hidden = false;
  setRun("loading");
  try {
    for (let a = p.from; a <= p.to && !r.stop; a++) await imitateAyah(r, p.s, a);
  } catch (e) {
    console.error(e);
    const denied = e instanceof DOMException && e.name === "NotAllowedError";
    status(denied ? "Microphone blocked" : "Something went wrong", denied ? "Allow the microphone from the icon beside the address bar, then try again." : e instanceof Error ? e.message : String(e));
  }
  if (r.recorder) await r.recorder.stop();
  stopPlayback();
  run = null;
  setLevel(0);
  if (r.melody.length) r.rec.melody = Math.round(r.melody.reduce((x, y) => x + y, 0) / r.melody.length);
  setRun("checking");
  await finish(r.rec);
}

async function imitateAyah(r: ImitateRun, s: number, a: number) {
  const ayKey = `${s}:${a}`;
  const keys = order.filter((k) => k.startsWith(`${ayKey}:`));
  setReached(keys[0] ?? null);
  status("Loading the imam…", `${s}:${a}`);
  const buf = await loadAudio(ayahUrl(sel.reciter, s, a));
  if (r.stop) return;
  const parts = sel.phrases ? splitPhrases(buf) : [[0, buf.duration] as [number, number]];
  const takes: AudioBuffer[] = [];
  const chips = parts.map((_, i) => el("button", { class: "phrase-chip", type: "button" }, `${i + 1}`));
  $("phrases").replaceChildren(el("span", { class: "muted" }, `${s}:${a} phrases`), ...chips);
  for (let i = 0; i < parts.length && !r.stop; i++) {
    const [from, to] = parts[i];
    r.skip = false;
    chips[i].classList.add("now");
    // Progress through the ayah's words roughly in step with the phrases.
    const wordAt = keys[Math.min(keys.length - 1, Math.floor((from / buf.duration) * keys.length))];
    if (wordAt) setReached(wordAt);
    const imam = await analyse(buf, from, to);
    shown = { imam, you: null, cmp: null };
    let take: AudioBuffer | null = null;
    for (let attempt = 0; !take && !r.stop && !r.skip; attempt++) {
      setRun("imam");
      status(`Listen — phrase ${i + 1} of ${parts.length}`, `${s}:${a} · ${RECITERS.find((x) => x.id === sel.reciter)?.name}`);
      await play(buf, from, to - from, "imam");
      if (r.stop || r.skip) break;
      setRun("you");
      status("Your turn — repeat it", "It stops by itself when you pause.");
      let stopNow: () => void = () => {};
      const auto = new Promise<void>((res) => (stopNow = res));
      r.recorder = await record({ autoStop: 1.1, maxSeconds: (to - from) * 3 + 6, onAutoStop: () => stopNow() });
      r.replay = () => stopNow();
      const meter = setInterval(() => setLevel(r.recorder?.level() ?? 0), 60);
      await auto;
      clearInterval(meter);
      setLevel(0);
      take = await r.recorder.stop();
      r.recorder = null;
      r.replay = null;
      if (r.stop) break;
      if (!take) { status("I didn't hear you", "Let's try that phrase again."); await wait(900); }
      else if (replayRequested) { replayRequested = false; take = null; }
    }
    replayRequested = false;
    chips[i].classList.remove("now");
    if (!take) continue;
    takes.push(take);
    const you = await analyse(take);
    if (you && imam) {
      const cmp = compare(imam, you);
      shown = { imam, you, cmp };
      const score = Math.round((cmp.melody + cmp.timing) / 2);
      r.melody.push(score);
      chips[i].textContent = `${i + 1} · ${score}`;
      chips[i].dataset.grade = score >= 75 ? "good" : score >= 50 ? "ok" : "bad";
      const imamV = imam, youV = you, c = cmp;
      chips[i].onclick = () => { shown = { imam: imamV, you: youV, cmp: c }; showTips(c); };
      $("melody-score").textContent = `${score}`;
      showTips(cmp);
    }
  }
  setReached(keys[keys.length - 1] ?? null);
  keys.forEach((k) => words.get(k)!.span.classList.add("said"));
  if (!takes.length) return;
  r.rec.ayahs++;
  const whole = concat(takes)!;
  yourAyah.set(ayKey, whole);
  const pcm = await resample(whole, 16000);
  queueCheck(s, a, pcm, r.rec);
  if (!r.stop && a < sel.to) { status("Next ayah…"); await wait(1200); }
}
let replayRequested = false;

function showTips(c: Comparison) {
  const tips = melodyTips(c).slice(0, 4);
  $("melody-tips").replaceChildren(...(tips.length ? tips : ["Very close to him. ✓"]).map((t) => el("li", {}, t)));
}

// ------------------------------------------------------------------------------------------------ Start / stop

async function startStop() {
  if (run?.kind === "engine") return stopEngine(run);
  if (run?.kind === "imitate") { run.stop = true; stopPlayback(); run.replay?.(); return; }
  if (document.body.dataset.run === "loading") { loadAbort?.abort(); return; }
  if (document.body.dataset.run === "checking") return;
  closePop();
  ac();
  // Fresh marks for the passage.
  checks.clear();
  for (const w of words.values()) { w.mistakes.clear(); w.check = undefined; w.span.classList.remove("peek", "said", "current"); paintWord(w); }
  if (mode === "imitate") await startImitate();
  else await startEngine();
}

$("btn-main").addEventListener("click", () => void startStop());
$("btn-hint").addEventListener("click", hint);
$("btn-replay").addEventListener("click", () => { if (run?.kind === "imitate" && run.recorder) { replayRequested = true; run.replay?.(); } });
$("btn-skip").addEventListener("click", () => { if (run?.kind === "imitate") { run.skip = true; stopPlayback(); run.replay?.(); } });
document.addEventListener("keydown", (e) => {
  if (e.target instanceof Element && e.target.closest("input, select, textarea")) return;
  if (e.key.toLowerCase() === "h" && !e.ctrlKey && !e.metaKey) hint();
  if (e.key === "Escape") { closePop(); closeSheet(); }
});
addEventListener("pagehide", () => { if (run?.kind === "engine") void run.mic?.stop(); });

// ------------------------------------------------------------------------------------------------ Mode + picker

function setMode(m: Mode) {
  if (run) return;
  mode = m;
  store.set("mode", m);
  document.body.dataset.mode = m;
  document.querySelectorAll<HTMLElement>(".modes [data-mode]").forEach((a) => (a.dataset.mode === m ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  history.replaceState(null, "", `#${m}`);
  resetFeedback();
  setReached(null);
  veil(Infinity);
}
document.querySelectorAll<HTMLElement>(".modes [data-mode]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); setMode(a.dataset.mode as Mode); }));

function syncPicker() {
  const max = surahs[sel.surah - 1].ayahs;
  sel.from = Math.min(Math.max(1, sel.from), max);
  sel.to = Math.min(Math.max(sel.from, sel.to), max, sel.from + 49);
  $<HTMLSelectElement>("p-surah").value = String(sel.surah);
  const f = $<HTMLInputElement>("p-from"), t = $<HTMLInputElement>("p-to");
  f.max = t.max = String(max);
  f.value = String(sel.from);
  t.value = String(sel.to);
  $<HTMLSelectElement>("p-reciter").value = sel.reciter;
  $<HTMLInputElement>("o-colours").checked = sel.colours;
  $<HTMLInputElement>("o-hide").checked = sel.hide;
  $<HTMLInputElement>("o-fix").checked = sel.fix;
  $<HTMLInputElement>("o-phrases").checked = sel.phrases;
  store.set("sel", sel);
}
function pickerChanged() {
  sel.surah = Number($<HTMLSelectElement>("p-surah").value);
  sel.from = Number($<HTMLInputElement>("p-from").value) || 1;
  sel.to = Number($<HTMLInputElement>("p-to").value) || sel.from;
  sel.reciter = $<HTMLSelectElement>("p-reciter").value;
  syncPicker();
  checks.clear();
  yourAyah.clear();
  renderPassage();
  resetFeedback();
}
$("p-surah").addEventListener("change", () => { $<HTMLInputElement>("p-from").value = "1"; const n = surahs[Number($<HTMLSelectElement>("p-surah").value) - 1].ayahs; $<HTMLInputElement>("p-to").value = String(Math.min(n, 7)); pickerChanged(); });
$("p-from").addEventListener("change", () => { if (Number($<HTMLInputElement>("p-to").value) < Number($<HTMLInputElement>("p-from").value)) $<HTMLInputElement>("p-to").value = $<HTMLInputElement>("p-from").value; pickerChanged(); });
$("p-to").addEventListener("change", pickerChanged);
$("p-reciter").addEventListener("change", () => { sel.reciter = $<HTMLSelectElement>("p-reciter").value; store.set("sel", sel); });
$("o-colours").addEventListener("change", () => { sel.colours = $<HTMLInputElement>("o-colours").checked; store.set("sel", sel); $("verses").classList.toggle("no-colours", !sel.colours); renderLegend(); });
$("o-hide").addEventListener("change", () => { sel.hide = $<HTMLInputElement>("o-hide").checked; store.set("sel", sel); });
$("o-fix").addEventListener("change", () => { sel.fix = $<HTMLInputElement>("o-fix").checked; store.set("sel", sel); if (run?.kind === "engine") updateVeil(run); });
$("o-phrases").addEventListener("change", () => { sel.phrases = $<HTMLInputElement>("o-phrases").checked; store.set("sel", sel); });

// ------------------------------------------------------------------------------------------------ AI badge

const AI_TEXT: Record<HelperState, [string, string]> = {
  unknown: ["Tajweed AI", "Checking whether the tajweed checker is running…"],
  on: ["Tajweed AI on", "The tajweed checker is running on this computer. Every ayah you recite is checked for madd, ghunnah, qalqalah, heavy letters and pronunciation."],
  loading: ["Tajweed AI starting", "The tajweed checker is loading its model. This takes about a minute the first time."],
  off: ["Tajweed AI off", "The tajweed checker isn't running, so only words and melody are checked. To turn it on, open the tools/tajweed-helper folder, double-click start.command (Mac) or start.bat (Windows), and leave its window open."],
};
onHelperState((s) => {
  $("ai-badge").dataset.state = s;
  $("ai-text").textContent = AI_TEXT[s][0];
  $("ai-badge").title = AI_TEXT[s][1];
});
$("ai-badge").addEventListener("click", () => {
  const s = helperState();
  openSheetRaw("Tajweed AI", el("div", { class: "prose" },
    el("p", {}, AI_TEXT[s][1]),
    el("h3", {}, "What it checks"),
    el("ul", {},
      el("li", {}, "Madd: whether each long vowel is held for the right number of counts."),
      el("li", {}, "Ghunnah: the nasal hum on نّ and مّ, and in ikhfāʾ and idghām."),
      el("li", {}, "Qalqalah: the echo on ق ط ب ج د."),
      el("li", {}, "Heavy and light letters (tafkhīm and tarqīq)."),
      el("li", {}, "Wrong, missing or added letters and vowels.")),
    el("p", { class: "muted" }, "It's an AI model (Quran Muaalem), so it can be wrong, especially on ikhfāʾ. If a mark looks wrong, tap the word and compare yourself with the imam.")));
});

// ------------------------------------------------------------------------------------------------ Sheets: Progress, Learn

function openSheetRaw(title: string, content: Node, tabs: Node[] = []) {
  $("sheet-title").textContent = title;
  $("sheet-tabs").replaceChildren(...tabs);
  $("sheet-content").replaceChildren(content);
  $("sheet").hidden = false;
  document.body.classList.add("sheet-open");
}
function closeSheet() { $("sheet").hidden = true; document.body.classList.remove("sheet-open"); }
$("sheet").addEventListener("click", (e) => { if ((e.target as Element).closest("[data-close]")) closeSheet(); });
document.querySelectorAll<HTMLElement>("[data-sheet]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); openSheet(b.dataset.sheet as "progress" | "learn"); }));

function openSheet(which: "progress" | "learn", topic?: string) {
  closePop();
  if (which === "progress") return openSheetRaw("Your progress", progressView());
  const tabs = [
    { id: "tajweed", label: "Tajweed rules", src: `/tajweed/?embed${topic ? `#${topic}` : ""}` },
    { id: "maqam", label: "Maqams & pitch", src: "/maqam/?embed" },
  ];
  const frame = el("iframe", { class: "learn-frame", title: "Learn", src: tabs[0].src, allow: "microphone; autoplay" });
  const btns = tabs.map((t, i) => el("button", { class: `tab${i ? "" : " on"}`, type: "button", onclick: () => { frame.src = t.src; btns.forEach((b) => b.classList.toggle("on", b === btns[i])); } }, t.label));
  openSheetRaw("Learn", frame, btns);
}

function progressView(): HTMLElement {
  const s = summarise();
  if (!s.sessions) return el("div", { class: "prose" }, el("p", {}, "Nothing yet. Recite, memorise or imitate a passage and your progress shows up here: which rules you break most, which ayahs need work, and your streak."));
  const trend = (t?: { now: number; before?: number }) => (t ? `${t.now}${t.before !== undefined ? ` (${t.now >= t.before ? "▲" : "▼"} from ${t.before})` : ""}` : "—");
  const maxRule = s.rules[0]?.count ?? 1;
  const days = ["", "", "", "", "", "", ""].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return d.toLocaleDateString(undefined, { weekday: "narrow" }); });
  const recent = pastSessions().slice(-8).reverse();
  return el("div", { class: "progress" },
    el("div", { class: "stats" },
      el("div", { class: "stat" }, el("strong", {}, `${s.streak}`), el("span", {}, `day streak`)),
      el("div", { class: "stat" }, el("strong", {}, `${s.ayahs}`), el("span", {}, "ayahs practised")),
      el("div", { class: "stat" }, el("strong", {}, trend(s.score)), el("span", {}, "tajweed score")),
      el("div", { class: "stat" }, el("strong", {}, trend(s.melody)), el("span", {}, "melody match"))),
    el("div", { class: "week" }, ...s.week.map((on, i) => el("span", { class: on ? "on" : "" }, el("i", {}), days[i]))),
    el("h3", {}, "Rules to work on"),
    s.rules.length ? el("ul", { class: "bars" }, ...s.rules.slice(0, 8).map((r) => el("li", {},
      el("span", { class: "bar-label" }, r.title, el("small", { class: "muted" }, ` · ${KIND[r.kind].label}`)),
      el("span", { class: "bar" }, el("i", { style: `width:${(100 * r.count) / maxRule}%;background:${KIND[r.kind].color}` })),
      el("span", { class: "bar-n" }, `${r.count}`))))
      : el("p", { class: "muted" }, "No tajweed checks yet. Turn on the Tajweed AI to see which rules you break most."),
    el("h3", {}, "Ayahs that need work"),
    s.weak.length ? el("div", { class: "weak" }, ...s.weak.slice(0, 10).map((w) => el("button", { class: "weak-chip", type: "button", onclick: () => { closeSheet(); sel.surah = w.surah; sel.from = w.ayah; sel.to = w.ayah; syncPicker(); renderPassage(); resetFeedback(); } }, `${surahs[w.surah - 1]?.nameEn ?? w.surah} ${w.surah}:${w.ayah}`, el("b", {}, `${w.count}`))))
      : el("p", { class: "muted" }, "No mistakes recorded yet. ✓"),
    el("h3", {}, "Recent sessions"),
    el("ul", { class: "recent" }, ...recent.map((r) => el("li", {},
      el("span", {}, `${new Date(r.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · ${r.mode} · ${surahs[r.surah - 1]?.nameEn} ${r.surah}:${r.from}–${r.to}`),
      el("span", { class: "muted" }, [r.words.length ? `${r.words.length} word` : "", r.score !== undefined ? `tajweed ${r.score}` : "", r.melody !== undefined ? `melody ${r.melody}` : ""].filter(Boolean).join(" · ") || "clean")))),
    el("button", { class: "btn small ghost", type: "button", onclick: () => { if (confirm("Clear all your progress on this device?")) { clearHistory(); openSheet("progress"); } } }, "Clear history"));
}

// ------------------------------------------------------------------------------------------------ Start-up

async function init() {
  $("p-reciter").replaceChildren(...RECITERS.map((r) => el("option", { value: r.id }, r.name)));
  const verses = await fetch("/quran.json").then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.json() as Promise<QuranVerse[]>; });
  quran = indexQuran(verses);
  surahs = surahList(quran);
  $("p-surah").replaceChildren(...surahs.map((s) => el("option", { value: String(s.surah) }, `${s.surah}. ${s.nameEn} · ${s.name.replace(/^\S+\s/, "")}`)));
  if (!RECITERS.some((r) => r.id === sel.reciter)) sel.reciter = RECITERS[0].id;
  syncPicker();
  renderPassage();
  setMode(mode);
  setRun("idle");
  status("Ready", "Pick a passage and press Start.");
  watchHelper();
}
init().catch((e) => status("Couldn't load the Quran text", e instanceof Error ? e.message : String(e)));
