import "@fontsource-variable/bricolage-grotesque/standard.css";
import "@fontsource/amiri-quran/arabic-400.css";
import "../arabic-font.css";
import "../app.css";
import "./tajweed.css";

// Shown inside the app's Learn sheet: no app bar of its own.
if (new URLSearchParams(location.search).has("embed")) document.body.classList.add("embedded");
import { ayahKey, indexQuran, splitDisplayWords, surahList, type QuranText, type QuranVerse, type SurahInfo } from "../lib/quran-words";
import { tajweedWords, type RuleId, type TajweedWord } from "../lib/tajweed";
import { GROUPS, RECITERS, RULE, RULES, ayahAudio, type RuleInfo } from "./rules";
import { clockRules, initClock, select as selectClock, stopClock } from "./clock";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string)[]) => {
  const e = document.createElement(tag);
  const { class: cls, ...rest } = props;
  if (cls) e.className = cls;
  Object.assign(e, rest);
  e.append(...kids);
  return e;
};
const arabicDigits = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

// ------------------------------------------------------------------------------------------------ State

const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(`tilawa:tajweed:${k}`); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`tilawa:tajweed:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};

let quran: QuranText;
let surahs: SurahInfo[];
let current: RuleId = store.get<RuleId>("rule", "izhar");
const shown = new Set<RuleId>(store.get<RuleId[] | null>("shown", null) ?? RULES.filter((r) => r.shown).map((r) => r.id));
const learned = new Set<RuleId>(store.get<RuleId[]>("learned", []));

const cache = new Map<string, TajweedWord[]>();
function ayahRules(s: number, a: number): TajweedWord[] {
  const k = ayahKey(s, a);
  let t = cache.get(k);
  if (!t) { t = tajweedWords(quran.get(k)?.words ?? []); cache.set(k, t); }
  return t;
}

// ------------------------------------------------------------------------------------------------ Colour styles

/** One style sheet colours every rule that is switched on, everywhere on the page. */
const sheetStyle = document.head.appendChild(document.createElement("style"));
function syncColours() {
  sheetStyle.textContent = RULES.map((r) => `.tj[data-r="${r.id}"]{--c:${r.color}}`).join("\n") + "\n" +
    RULES.filter((r) => shown.has(r.id)).map((r) => `.reader .tj[data-r="${r.id}"]`).join(",") + (shown.size ? "{color:var(--c)}" : "");
  store.set("shown", [...shown]);
}

/** A word as spans: letters with a rule carry data-r (coloured by the style sheet when shown). */
function wordNode(w: TajweedWord, opts: { only?: RuleId; mark?: number } = {}): HTMLElement {
  const span = el("span", { class: "w" });
  w.clusters.forEach((c, i) => {
    if (c.rule && (!opts.only || c.rule === opts.only)) {
      const s = el("span", { class: "tj" }, c.text);
      s.dataset.r = c.rule;
      if (c.why) s.dataset.why = c.why;
      if (opts.mark === i) s.classList.add("target");
      span.append(s);
    } else if (opts.mark === i) span.append(el("span", { class: "tj target" }, c.text));
    else span.append(c.text);
  });
  return span;
}

// ------------------------------------------------------------------------------------------------ Audio

const audio = $<HTMLAudioElement>("audio");
let reciter = store.get("reciter", RECITERS[0].id);
let speed = 1;
let queue: { s: number; a: number }[] = [];
let playingBtn: HTMLElement | null = null;
let onAyah: ((s: number, a: number) => void) | null = null;

function play(list: { s: number; a: number }[], btn: HTMLElement | null, each?: (s: number, a: number) => void) {
  stopAudio();
  queue = list.slice();
  playingBtn = btn;
  onAyah = each ?? null;
  btn?.classList.add("playing");
  next();
}
function next() {
  const item = queue.shift();
  if (!item) return stopAudio();
  audio.src = ayahAudio(reciter, item.s, item.a);
  audio.playbackRate = speed;
  onAyah?.(item.s, item.a);
  void audio.play().catch(() => stopAudio());
}
function stopAudio() {
  audio.pause();
  queue = [];
  playingBtn?.classList.remove("playing");
  playingBtn = null;
  onAyah = null;
  document.querySelectorAll(".ayah.now").forEach((e) => e.classList.remove("now"));
}
audio.addEventListener("ended", next);
audio.addEventListener("error", () => stopAudio());

function playButton(label: string, list: () => { s: number; a: number }[]): HTMLButtonElement {
  const b = el("button", { class: "btn small", type: "button", title: label }, el("span", { class: "play-icon" }), el("span", {}, label));
  b.setAttribute("aria-label", label);
  b.addEventListener("click", () => (playingBtn === b ? stopAudio() : play(list(), b)));
  return b;
}

// ------------------------------------------------------------------------------------------------ Lessons list

function renderList() {
  const nav = $("lesson-list");
  nav.replaceChildren(...GROUPS.map((g) => {
    const rules = RULES.filter((r) => r.group === g.id);
    return el("div", { class: "group" },
      el("h2", {}, el("span", {}, g.name), el("span", { class: "ar", lang: "ar" }, g.ar)),
      ...rules.map((r) => {
        const a = el("a", { href: `#${r.id}`, class: "lesson-link" },
          el("span", { class: "dot" }), el("span", { class: "nm" }, r.name), learned.has(r.id) ? el("span", { class: "tick", title: "Learned" }, "✓") : "");
        a.style.setProperty("--c", r.color);
        if (r.id === current) a.setAttribute("aria-current", "true");
        return a;
      }));
  }));
  $("progress-note").textContent = learned.size
    ? `${learned.size} of ${RULES.length} rules marked as learned.`
    : "Pick a rule to learn it, see it in the Quran, then test yourself.";
}

// ------------------------------------------------------------------------------------------------ A lesson

/** Where to look for examples: al-Fātiḥah, then the short surahs (114 down to 78), then al-Baqarah. */
const EXAMPLE_ORDER = [1, ...Array.from({ length: 37 }, (_, i) => 114 - i), 2, 3, 36, 67];

function examples(rule: RuleId, want = 4): { s: number; a: number; w: number; why: string }[] {
  const out: { s: number; a: number; w: number; why: string }[] = [];
  for (const s of EXAMPLE_ORDER) {
    const n = surahs[s - 1]?.ayahs ?? 0;
    for (let a = 1; a <= n && out.length < want; a++) {
      if (out.some((e) => e.s === s)) break; // one example a surah: more variety
      ayahRules(s, a).some((w, wi) => w.clusters.some((c) => {
        if (c.rule !== rule) return false;
        out.push({ s, a, w: wi, why: c.why ?? "" });
        return true;
      }));
    }
    if (out.length >= want) break;
  }
  return out;
}

function lessonView(r: RuleInfo): HTMLElement {
  const g = GROUPS.find((x) => x.id === r.group)!;
  const head = el("header", { class: "lesson-head" },
    el("div", { class: "eyebrow" }, g.name),
    el("h2", {}, r.name, " ", el("span", { class: "ar", lang: "ar" }, r.ar)),
    el("p", { class: "gloss" }, el("span", { class: "swatch" }), r.gloss, r.counts ? el("span", { class: "chip" }, r.counts) : ""));
  head.style.setProperty("--c", r.color);

  const facts = el("div", { class: "facts" },
    el("div", { class: "card" }, el("h3", {}, "When"), el("p", {}, r.when)),
    el("div", { class: "card" }, el("h3", {}, "How to say it"), el("p", {}, r.how)),
    r.letters ? el("div", { class: "card letters" }, el("h3", {}, "Letters"), el("p", { class: "quran", lang: "ar", dir: "rtl" }, r.letters)) : "");

  const ex = examples(r.id);
  const list = el("ol", { class: "examples" }, ...ex.map((e) => {
    const words = ayahRules(e.s, e.a);
    // Long ayahs: the words around the example only.
    const from = words.length > 10 ? Math.max(0, e.w - 3) : 0, to = words.length > 10 ? Math.min(words.length, e.w + 4) : words.length;
    const text = el("p", { class: "quran ex-text", lang: "ar", dir: "rtl" });
    if (from > 0) text.append("… ");
    words.slice(from, to).forEach((w, i) => {
      const node = wordNode(w, { only: r.id });
      if (from + i === e.w) node.classList.add("focus");
      text.append(node, " ");
    });
    if (to < words.length) text.append("…");
    const name = surahs[e.s - 1];
    const open = el("button", { class: "link", type: "button" }, "Open in reader");
    open.addEventListener("click", () => { openReader(e.s, e.a, Math.min(name.ayahs, e.a + 4)); });
    return el("li", { class: "card example" }, text,
      el("div", { class: "ex-foot" },
        el("span", { class: "muted" }, `${name.nameEn} ${e.s}:${e.a} · ${e.why}`),
        el("span", { class: "ex-actions" }, playButton("Listen", () => [{ s: e.s, a: e.a }]), open)));
  }));

  const done = el("button", { class: "btn", type: "button" }, learned.has(r.id) ? "Marked as learned ✓" : "Mark as learned");
  done.addEventListener("click", () => {
    learned.has(r.id) ? learned.delete(r.id) : learned.add(r.id);
    store.set("learned", [...learned]);
    done.textContent = learned.has(r.id) ? "Marked as learned ✓" : "Mark as learned";
    renderList();
  });
  const quiz = el("button", { class: "btn primary", type: "button" }, "Practise this rule");
  quiz.addEventListener("click", () => { quizFocus = r.group; selectTab("quiz"); newQuestion(); });
  const idx = RULES.indexOf(r);
  const nextRule = RULES[idx + 1];
  const nav = el("div", { class: "lesson-actions" }, done, quiz);
  if (clockRules.has(r.id)) {
    const clock = el("button", { class: "btn", type: "button" }, "Time it on the madd clock");
    clock.addEventListener("click", () => { selectClock(r.id); selectTab("clock"); });
    nav.append(clock);
  }
  if (nextRule) {
    const n = el("a", { class: "btn ghost", href: `#${nextRule.id}` }, `Next: ${nextRule.name} →`);
    nav.append(n);
  }

  return el("article", { class: "lesson" }, head,
    el("p", { class: "intro" }, g.intro),
    facts,
    el("h3", { class: "section-title" }, "In the Quran"),
    ex.length ? list : el("p", { class: "muted" }, "No examples found nearby."),
    el("p", { class: "note muted" }, "Colours and examples are worked out from the mushaf's own spelling, for Ḥafṣ ʿan ʿĀṣim. Check what you learn with a teacher; nothing here listens to your tajweed yet."),
    nav);
}

function showLesson(id: RuleId) {
  const r = RULE.get(id);
  if (!r) return;
  current = id;
  store.set("rule", id);
  $("lesson").replaceChildren(lessonView(r));
  renderList();
  selectTab("lesson");
  if (matchMedia("(max-width: 899px)").matches) $("panel-lesson").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ------------------------------------------------------------------------------------------------ Reader

function renderLegend() {
  $("legend").replaceChildren(...GROUPS.map((g) => el("div", { class: "legend-group" },
    el("span", { class: "legend-title" }, g.name),
    ...RULES.filter((r) => r.group === g.id).map((r) => {
      const b = el("button", { class: "legend-chip", type: "button" }, el("span", { class: "dot" }), r.name);
      b.style.setProperty("--c", r.color);
      b.setAttribute("aria-pressed", String(shown.has(r.id)));
      b.addEventListener("click", () => {
        shown.has(r.id) ? shown.delete(r.id) : shown.add(r.id);
        b.setAttribute("aria-pressed", String(shown.has(r.id)));
        syncColours();
      });
      return b;
    }))));
}

function fillReaderControls() {
  $<HTMLSelectElement>("r-surah").replaceChildren(...surahs.map((s) => el("option", { value: String(s.surah) }, `${s.surah}. ${s.nameEn}`)));
  $<HTMLSelectElement>("r-reciter").replaceChildren(...RECITERS.map((r) => el("option", { value: r.id, selected: r.id === reciter }, r.name)));
  const saved = store.get("reader", { s: 1, from: 1, to: 7 });
  setRange(saved.s, saved.from, saved.to);
  for (const id of ["r-surah", "r-from", "r-to"]) $(id).addEventListener("change", () => {
    const s = Number($<HTMLSelectElement>("r-surah").value), max = surahs[s - 1].ayahs;
    let from = Math.min(Math.max(1, Number($<HTMLInputElement>("r-from").value) || 1), max);
    let to = Math.min(Math.max(from, Number($<HTMLInputElement>("r-to").value) || from), max);
    if (id === "r-surah") { from = 1; to = Math.min(max, 7); }
    setRange(s, from, to);
  });
  $("r-reciter").addEventListener("change", (e) => { reciter = (e.target as HTMLSelectElement).value; store.set("reciter", reciter); });
  $("r-speed").addEventListener("change", (e) => { speed = Number((e.target as HTMLSelectElement).value); audio.playbackRate = speed; });
  $("r-play").addEventListener("click", () => {
    const b = $("r-play");
    if (playingBtn === b) return stopAudio();
    const { s, from, to } = store.get("reader", { s: 1, from: 1, to: 7 });
    play(Array.from({ length: to - from + 1 }, (_, i) => ({ s, a: from + i })), b, (ps, pa) => {
      document.querySelectorAll(".ayah.now").forEach((e) => e.classList.remove("now"));
      const node = document.querySelector(`.ayah[data-k="${ps}:${pa}"]`);
      node?.classList.add("now");
      node?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
}

function setRange(s: number, from: number, to: number) {
  $<HTMLSelectElement>("r-surah").value = String(s);
  $<HTMLInputElement>("r-from").value = String(from);
  $<HTMLInputElement>("r-to").value = String(to);
  $<HTMLInputElement>("r-from").max = $<HTMLInputElement>("r-to").max = String(surahs[s - 1].ayahs);
  store.set("reader", { s, from, to });
  renderReader(s, from, to);
}

const BASMALA = splitDisplayWords("بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ", 1, 1);

function renderReader(s: number, from: number, to: number) {
  stopAudio();
  const reader = $("reader");
  const parts: Node[] = [el("p", { class: "surah-title" }, quran.get(ayahKey(s, 1))?.surahName ?? "")];
  if (from === 1 && s !== 1 && s !== 9) {
    const b = el("p", { class: "basmala" });
    tajweedWords(BASMALA).forEach((w) => b.append(wordNode(w), " "));
    parts.push(b);
  }
  const body = el("p", { class: "ayahs" });
  for (let a = from; a <= to; a++) {
    const ayah = el("span", { class: "ayah" });
    ayah.dataset.k = `${s}:${a}`;
    ayahRules(s, a).forEach((w) => ayah.append(wordNode(w), " "));
    const num = el("button", { class: "ayah-num", type: "button", title: `Play ${s}:${a}` }, `۝${arabicDigits(a)}`);
    num.setAttribute("aria-label", `Play ayah ${a}`);
    num.addEventListener("click", () => play([{ s, a }], null, () => { ayah.classList.add("now"); }));
    ayah.append(num);
    body.append(ayah, " ");
  }
  parts.push(body);
  reader.replaceChildren(...parts);
  $("sheet").hidden = true;
}

function openReader(s: number, from: number, to: number) {
  selectTab("reader");
  setRange(s, from, to);
}

/** Tapping a coloured letter explains its rule. */
$("reader").addEventListener("click", (e) => {
  const t = (e.target as Element).closest<HTMLElement>(".tj[data-r]");
  document.querySelectorAll(".tj.picked").forEach((x) => x.classList.remove("picked"));
  const sheet = $("sheet");
  if (!t) { sheet.hidden = true; return; }
  const r = RULE.get(t.dataset.r as RuleId)!;
  t.classList.add("picked");
  const open = el("button", { class: "btn small", type: "button" }, "Open lesson");
  open.addEventListener("click", () => { location.hash = r.id; });
  const close = el("button", { class: "close", type: "button", title: "Close" }, "×");
  close.setAttribute("aria-label", "Close");
  close.addEventListener("click", () => { sheet.hidden = true; t.classList.remove("picked"); });
  const head = el("div", { class: "sheet-head" }, el("span", { class: "dot" }), el("strong", {}, r.name), el("span", { class: "ar", lang: "ar" }, r.ar), close);
  head.style.setProperty("--c", r.color);
  sheet.replaceChildren(head,
    el("p", { class: "quran big", lang: "ar", dir: "rtl" }, t.closest(".w")?.textContent ?? ""),
    el("p", {}, el("strong", {}, "Why: "), t.dataset.why ?? r.when),
    el("p", {}, el("strong", {}, "How: "), r.how),
    r.counts ? el("p", {}, el("span", { class: "chip" }, r.counts)) : "",
    open);
  sheet.hidden = false;
});

// ------------------------------------------------------------------------------------------------ Quiz

type Question = { s: number; a: number; w: number; c: number; rule: RuleId; why: string };
let pool: Question[] = [];
let quizFocus: string | null = null;
const QUIZ_SURAHS = [1, ...Array.from({ length: 37 }, (_, i) => 78 + i)];
const QUIZ_RULES = new Set<RuleId>(RULES.filter((r) => r.id !== "madd-tabii" && r.id !== "izhar-shafawi").map((r) => r.id));
const misses: Record<string, number> = store.get("misses", {});
const score = { right: 0, total: 0, streak: 0 };

function buildPool() {
  for (const s of QUIZ_SURAHS)
    for (let a = 1; a <= surahs[s - 1].ayahs; a++)
      ayahRules(s, a).forEach((w, wi) => w.clusters.forEach((c, ci) => {
        if (c.rule && QUIZ_RULES.has(c.rule)) pool.push({ s, a, w: wi, c: ci, rule: c.rule, why: c.why ?? "" });
      }));
}

/** A question, weighted toward rules the learner gets wrong and (after "Practise this rule") the lesson's group. */
function pick(): Question {
  const candidates = quizFocus ? pool.filter((q) => RULE.get(q.rule)!.group === quizFocus) : pool;
  const byRule = new Map<RuleId, Question[]>();
  for (const q of candidates) (byRule.get(q.rule) ?? byRule.set(q.rule, []).get(q.rule)!).push(q);
  const rules = [...byRule.keys()];
  const weights = rules.map((r) => 1 + 2 * (misses[r] ?? 0));
  let x = Math.random() * weights.reduce((a, b) => a + b, 0);
  const rule = rules[weights.findIndex((w) => (x -= w) < 0)] ?? rules[0];
  const qs = byRule.get(rule)!;
  return qs[Math.floor(Math.random() * qs.length)];
}

function options(q: Question): RuleId[] {
  const group = RULE.get(q.rule)!.group;
  const same = RULES.filter((r) => r.group === group && r.id !== q.rule && QUIZ_RULES.has(r.id)).map((r) => r.id);
  const other = RULES.filter((r) => r.group !== group && QUIZ_RULES.has(r.id)).map((r) => r.id);
  const shuffle = <T,>(xs: T[]) => xs.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const picks = [...shuffle(same).slice(0, 2)];
  for (const r of shuffle(other)) if (picks.length < 3) picks.push(r);
  return shuffle([q.rule, ...picks]);
}

function newQuestion() {
  if (!pool.length) buildPool();
  const q = pick();
  const words = ayahRules(q.s, q.a);
  const text = el("p", { class: "quran quiz-text", lang: "ar", dir: "rtl" });
  const from = Math.max(0, q.w - 2), to = Math.min(words.length, q.w + 3);
  if (from > 0) text.append("… ");
  words.slice(from, to).forEach((w, i) => {
    // Only the target is marked: the other letters stay plain so the colours don't give it away.
    const plain = { ...w, clusters: w.clusters.map((c) => ({ ...c, rule: null })) };
    const node = wordNode(plain, from + i === q.w ? { mark: q.c } : {});
    text.append(node, " ");
  });
  if (to < words.length) text.append("…");

  const name = surahs[q.s - 1];
  const feedback = el("div", { class: "feedback", hidden: true });
  const answers = el("div", { class: "answers" }, ...options(q).map((id) => {
    const r = RULE.get(id)!;
    const b = el("button", { class: "answer", type: "button" }, el("span", { class: "nm" }, r.name), el("span", { class: "muted" }, r.gloss));
    b.dataset.id = id;
    b.style.setProperty("--c", r.color);
    b.addEventListener("click", () => {
      if (answers.dataset.done) return;
      answers.dataset.done = "1";
      const ok = id === q.rule;
      score.total++;
      if (ok) { score.right++; score.streak++; if (misses[q.rule]) misses[q.rule]--; }
      else { score.streak = 0; misses[q.rule] = (misses[q.rule] ?? 0) + 1; }
      store.set("misses", misses);
      $("q-score").textContent = `${score.right} / ${score.total}`;
      $("q-streak").textContent = `Streak ${score.streak}`;
      for (const btn of answers.querySelectorAll<HTMLButtonElement>(".answer")) btn.disabled = true;
      b.classList.add(ok ? "right" : "wrong");
      answers.querySelector(`.answer[data-id="${q.rule}"]`)?.classList.add("right");
      // Colour the letter with its rule now.
      const target = text.querySelector(".target") as HTMLElement | null;
      if (target) { target.dataset.r = q.rule; target.classList.add("revealed"); }
      const right = RULE.get(q.rule)!;
      const lesson = el("a", { class: "link", href: `#${right.id}` }, `Lesson: ${right.name}`);
      const nextBtn = el("button", { class: "btn primary", type: "button" }, "Next question →");
      nextBtn.addEventListener("click", newQuestion);
      feedback.replaceChildren(
        el("p", { class: ok ? "verdict ok" : "verdict no" }, ok ? "Correct." : `Not quite: it's ${right.name}.`),
        el("p", {}, el("strong", {}, "Why: "), q.why),
        el("p", { class: "muted" }, right.how),
        el("div", { class: "fb-actions" }, nextBtn, playButton("Listen", () => [{ s: q.s, a: q.a }]), lesson));
      feedback.hidden = false;
      nextBtn.focus();
    });
    return b;
  }));
  $("quiz").replaceChildren(
    el("div", { class: "card quiz-card" },
      text,
      el("p", { class: "muted ref" }, `${name.nameEn} ${q.s}:${q.a}${quizFocus ? ` · practising ${GROUPS.find((g) => g.id === quizFocus)!.name}` : ""}`),
      answers, feedback),
    quizFocus ? (() => { const b = el("button", { class: "link", type: "button" }, "Practise every rule instead"); b.addEventListener("click", () => { quizFocus = null; newQuestion(); }); return b; })() : "");
}

// ------------------------------------------------------------------------------------------------ Tabs and routing

type Tab = "lesson" | "reader" | "quiz" | "clock";
const TABS: Tab[] = ["lesson", "reader", "quiz", "clock"];
function selectTab(tab: Tab) {
  if (tab !== "clock") stopClock();
  for (const t of TABS) {
    $(`tab-${t}`).setAttribute("aria-selected", String(t === tab));
    $(`panel-${t}`).hidden = t !== tab;
  }
  if (tab === "quiz" && !$("quiz").childElementCount) newQuestion();
  if (tab !== "reader") $("sheet").hidden = true;
}
for (const t of TABS) $(`tab-${t}`).addEventListener("click", () => selectTab(t));
document.querySelector(".tabs")!.addEventListener("keydown", (e) => {
  const k = (e as KeyboardEvent).key;
  if (k !== "ArrowRight" && k !== "ArrowLeft") return;
  const tabs = TABS;
  const i = tabs.findIndex((t) => $(`tab-${t}`).getAttribute("aria-selected") === "true");
  const n = tabs[(i + (k === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
  selectTab(n);
  $(`tab-${n}`).focus();
});

window.addEventListener("hashchange", () => {
  const id = location.hash.slice(1) as RuleId;
  if (RULE.has(id)) showLesson(id);
});

// ------------------------------------------------------------------------------------------------ Start

async function init() {
  $("lesson").replaceChildren(el("p", { class: "muted loading" }, "Loading the Quran text…"));
  const verses = await fetch("/quran.json").then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.json() as Promise<QuranVerse[]>; });
  quran = indexQuran(verses);
  surahs = surahList(quran);
  syncColours();
  renderLegend();
  fillReaderControls();
  initClock();
  const fromHash = location.hash.slice(1) as RuleId;
  showLesson(RULE.has(fromHash) ? fromHash : current);
}
init().catch((e) => { $("lesson").replaceChildren(el("p", { class: "error" }, `Couldn't load the Quran text (${e instanceof Error ? e.message : e}). Check your connection and reload.`)); });
