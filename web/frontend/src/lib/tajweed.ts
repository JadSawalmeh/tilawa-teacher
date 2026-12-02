/**
 * Tajweed (Hafs ʿan ʿĀṣim) rules found from the Uthmani text itself: no tagged dataset, just the letters, their
 * vowel marks and the letter that follows. Covers the rules a beginner learns first: noon sākinah and tanween, meem
 * sākinah, ghunnah, qalqalah, the madd family, the lām of "al-", the name of Allah, and silent letters.
 *
 * Rules are read as the ayah is recited in one breath and stopped at its end (so qalqalah kubrā and madd ʿāriḍ
 * apply to the last word, and hamzat al-waṣl is silent except at the very start). Pause marks inside the ayah are
 * not treated as stops.
 */

export type RuleId =
  | "izhar" | "idgham-ghunnah" | "idgham-no-ghunnah" | "iqlab" | "ikhfa"
  | "ikhfa-shafawi" | "idgham-shafawi" | "izhar-shafawi"
  | "ghunnah"
  | "qalqalah-sughra" | "qalqalah-kubra"
  | "madd-tabii" | "madd-muttasil" | "madd-munfasil" | "madd-lazim" | "madd-arid" | "madd-leen"
  | "lam-shamsiyyah" | "lam-qamariyyah"
  | "allah-heavy" | "allah-light"
  | "silent";

/** One letter with its marks, and the rule on it (if any). */
export interface Cluster {
  text: string;
  base: string;
  rule: RuleId | null;
  /** Why the rule applies, in a few words ("نْ before ت"). */
  why?: string;
}

export interface TajweedWord {
  text: string;
  clusters: Cluster[];
}

// ---------------------------------------------------------------------------------------------------- Letters

const FATHA = "َ", DAMMA = "ُ", KASRA = "ِ";
const FATHATAN = "ً", DAMMATAN = "ٌ", KASRATAN = "ٍ";
const SHADDA = "ّ", SUKUN = "ْ", MADDAH = "ٓ", DAGGER = "ٰ";
const SILENT_MARKS = /[۟۠]/; // small high rounded zero / upright rectangular zero: not pronounced
const SILAH = /[ۥۦ]/; // small waw / small yeh: a short vowel lengthened (ṣilah)
const WASL = "ٱ";

const isMark = (ch: string) => {
  const c = ch.codePointAt(0)!;
  return (c >= 0x064b && c <= 0x065f) || c === 0x0670 || (c >= 0x06df && c <= 0x06ed && c !== 0x06e9);
};
const isLetter = (ch: string) => {
  const c = ch.codePointAt(0)!;
  return (c >= 0x0621 && c <= 0x064a) || c === 0x0671 || c === 0x0640;
};

const HAMZAS = "ءأإؤئ";
const THROAT = HAMZAS + "هعحغخ";
const IDGHAM_GHUNNAH = "ينمو";
const IDGHAM_NO_GHUNNAH = "لر";
const IKHFA = "تثجدذزسشصضطظفقك";
const QALQALAH = "قطبجد";

interface Info {
  text: string;
  base: string;
  word: number;
  vowel: "a" | "u" | "i" | null;
  tanween: boolean;
  shadda: boolean;
  sukun: boolean;
  maddah: boolean;
  dagger: boolean;
  silent: boolean;
  silah: boolean;
  rule: RuleId | null;
  why?: string;
}

function parse(words: string[]): Info[] {
  const out: Info[] = [];
  words.forEach((w, word) => {
    let cur: Info | null = null;
    for (const ch of w) {
      if (isLetter(ch) || !cur || !isMark(ch)) {
        if (!isLetter(ch)) { cur = null; continue; } // spaces, pause marks: not part of a letter
        cur = { text: ch, base: ch, word, vowel: null, tanween: false, shadda: false, sukun: false, maddah: false, dagger: false, silent: false, silah: false, rule: null };
        out.push(cur);
        continue;
      }
      cur.text += ch;
      if (ch === FATHA) cur.vowel = "a";
      else if (ch === DAMMA) cur.vowel = "u";
      else if (ch === KASRA) cur.vowel = "i";
      else if (ch === FATHATAN || ch === DAMMATAN || ch === KASRATAN) { cur.tanween = true; cur.vowel = ch === FATHATAN ? "a" : ch === DAMMATAN ? "u" : "i"; }
      else if (ch === SHADDA) cur.shadda = true;
      else if (ch === SUKUN) cur.sukun = true;
      else if (ch === MADDAH) cur.maddah = true;
      else if (ch === DAGGER) cur.dagger = true;
      else if (SILENT_MARKS.test(ch)) cur.silent = true;
      else if (SILAH.test(ch)) cur.silah = true;
    }
  });
  return out;
}

const bare = (c: Info) => !c.vowel && !c.tanween && !c.shadda && !c.sukun && !c.maddah && !c.dagger && !c.silent && !c.silah;

/** The carrier letter written after fathatan (كُفُوًا, هُدًى): silent while reading on. */
const isTanweenCarrier = (cs: Info[], i: number) => i > 0 && cs[i - 1].tanween && cs[i - 1].vowel === "a" && bare(cs[i]) && "اى".includes(cs[i].base) && cs[i - 1].word === cs[i].word;

/** A long-vowel letter: alif after fatha, waw after damma, yaa after kasra (written without a vowel of its own). */
function isMaddLetter(cs: Info[], i: number): boolean {
  const c = cs[i], p = cs[i - 1];
  if (!p || p.word !== c.word || c.vowel || c.tanween || c.shadda || c.sukun || c.silent || p.tanween) return false;
  if (c.base === "ا") return p.vowel === "a";
  if (c.base === "و") return p.vowel === "u";
  if (c.base === "ي" || c.base === "ى") return p.vowel === "i" || (c.base === "ى" && c.dagger);
  return false;
}

/** The next letter that is spoken as a consonant, from i + 1 (skipping silent letters and tanween carriers). */
function nextSpoken(cs: Info[], i: number): number {
  for (let j = i + 1; j < cs.length; j++) {
    if (cs[j].silent || isTanweenCarrier(cs, j)) continue;
    return j;
  }
  return -1;
}

/** The last letter spoken as a consonant (where the reciter stops). */
function lastSpoken(cs: Info[]): number {
  for (let j = cs.length - 1; j >= 0; j--) if (!cs[j].silent && !isTanweenCarrier(cs, j) && !isMaddLetter(cs, j)) return j;
  return -1;
}

const set = (c: Info, rule: RuleId, why: string) => {
  if (!c.rule) { c.rule = rule; c.why = why; }
};

// ---------------------------------------------------------------------------------------------------- Rules

function analyse(cs: Info[]): void {
  const last = lastSpoken(cs);

  // Silent letters first: they take no other rule.
  cs.forEach((c, i) => {
    if (c.silent) set(c, "silent", "written, not pronounced");
    else if (c.base === WASL && i > 0) set(c, "silent", "hamzat al-waṣl is silent when joined to the word before");
  });

  cs.forEach((c, i) => {
    if (c.rule === "silent") return;
    const n = nextSpoken(cs, i), next = n >= 0 ? cs[n] : null;
    const nb = next?.base ?? "";
    const sameWord = !!next && next.word === c.word;

    // The lām of "al-": ٱلْ (qamariyyah, pronounced) or ٱل + shadda (shamsiyyah, merged into the next letter).
    if (c.base === "ل" && cs[i - 1]?.base === WASL && cs[i - 1].word === c.word) {
      if (c.sukun) set(c, "lam-qamariyyah", `lām pronounced before ${nb}`);
      else if (bare(c) && cs[i + 1]?.shadda && cs[i + 1].base !== "ل") set(c, "lam-shamsiyyah", `lām merges into ${cs[i + 1].base}`);
    }

    // The name of Allah: heavy after fatha or damma (or at the start), light after kasra.
    if (c.base === "ل" && c.shadda && c.vowel === "a" && cs[i + 1]?.base === "ه" && cs[i - 1]?.base === "ل" && cs[i - 1].word === c.word && bare(cs[i - 1])) {
      let j = i - 2;
      if (cs[j]?.base === WASL) j--;
      while (j >= 0 && (cs[j].silent || isTanweenCarrier(cs, j))) j--;
      // A long vowel takes its colour from the letter before it.
      const prev = j >= 0 ? (isMaddLetter(cs, j) ? cs[j - 1] : cs[j]) : null;
      if (prev && prev.vowel === "i") set(c, "allah-light", "after a kasra: light (tarqīq)");
      else if (prev && prev.tanween) set(c, "allah-light", "after tanween (joined with a kasra): light");
      else set(c, "allah-heavy", prev ? "after a fatha or damma: heavy (tafkhīm)" : "at the start: heavy (tafkhīm)");
      return;
    }

    // Noon sākinah and tanween (not where the reciter stops).
    const noonSakinah = c.base === "ن" && !c.vowel && !c.tanween && !c.shadda && !c.dagger && !c.maddah;
    if ((noonSakinah || c.tanween) && i !== last && next && next.base !== WASL) {
      const what = c.tanween ? "tanween" : "nūn sākinah";
      if (THROAT.includes(nb)) set(c, "izhar", `${what} before the throat letter ${nb}: clear`);
      else if (IDGHAM_GHUNNAH.includes(nb)) {
        if (sameWord) set(c, "izhar", `${what} before ${nb} in the same word: clear (iẓhār muṭlaq)`);
        else set(c, "idgham-ghunnah", `${what} before ${nb}: merged, with ghunnah`);
      } else if (IDGHAM_NO_GHUNNAH.includes(nb)) set(c, "idgham-no-ghunnah", `${what} before ${nb}: merged, no ghunnah`);
      else if (nb === "ب") set(c, "iqlab", `${what} before ب: becomes a hidden mīm`);
      else if (IKHFA.includes(nb)) set(c, "ikhfa", `${what} before ${nb}: hidden, with ghunnah`);
    }

    // Meem sākinah.
    if (c.base === "م" && !c.vowel && !c.tanween && !c.shadda && i !== last && next && next.base !== WASL) {
      if (nb === "ب") set(c, "ikhfa-shafawi", "mīm sākinah before ب: hidden on the lips, with ghunnah");
      else if (nb === "م") set(c, "idgham-shafawi", "mīm sākinah before م: merged, with ghunnah");
      else set(c, "izhar-shafawi", `mīm sākinah before ${nb}: clear, lips closed briefly`);
    }

    // Ghunnah: nūn or mīm with shaddah.
    if ((c.base === "ن" || c.base === "م") && c.shadda) set(c, "ghunnah", `${c.base} with shaddah: ghunnah for 2 counts`);

    // Qalqalah: a bouncing echo on ق ط ب ج د with sukūn, strongest where the reciter stops.
    if (QALQALAH.includes(c.base)) {
      if (i === last && !(c.tanween && c.vowel === "a")) set(c, "qalqalah-kubra", `${c.base} at the stop: strong echo`);
      else if (c.sukun) set(c, "qalqalah-sughra", `${c.base} with sukūn: light echo`);
    }

    // Madd with the maddah sign: what follows decides the length.
    if (c.maddah) {
      if (next && HAMZAS.includes(nb)) {
        if (sameWord) set(c, "madd-muttasil", "long vowel then hamzah in the same word: 4–5 counts");
        else set(c, "madd-munfasil", "long vowel at the end of a word, hamzah starts the next: 4–5 counts");
      } else set(c, "madd-lazim", next && (next.shadda || next.sukun) ? "long vowel then a shaddah or sukūn: 6 counts" : "long vowel then a fixed sukūn: 6 counts");
    }
  });

  // Madd ʿāriḍ and līn: a long vowel (or wāw / yāʾ sākinah after fatha) right before where the reciter stops.
  if (last > 0) {
    const p = last - 1, pc = cs[p], lc = cs[last];
    const stopsOnAlif = lc.tanween && lc.vowel === "a";
    if (!stopsOnAlif && pc.word === lc.word && !pc.rule) {
      if (isMaddLetter(cs, p) || (pc.dagger && !pc.maddah)) set(pc, "madd-arid", "long vowel before the stop: 2, 4 or 6 counts");
      else if ((pc.base === "و" || pc.base === "ي") && pc.sukun && cs[p - 1]?.vowel === "a") set(pc, "madd-leen", "wāw / yāʾ sākinah after fatha, before the stop: 2, 4 or 6 counts");
    }
  }

  // Everything else that is long: the natural madd (2 counts).
  cs.forEach((c, i) => {
    if (c.rule) return;
    if (isMaddLetter(cs, i) || (c.dagger && !c.maddah) || c.silah) set(c, "madd-tabii", "a natural long vowel: 2 counts");
  });
}

/** The ayah's words, each split into letters with the rule (if any) on each letter. */
export function tajweedWords(words: string[]): TajweedWord[] {
  const cs = parse(words);
  analyse(cs);
  return words.map((text, w) => ({
    text,
    clusters: rebuild(text, cs.filter((c) => c.word === w)),
  }));
}

/** The word's text again, as clusters: letters carry their rule, anything else (spaces, pause marks) none. */
function rebuild(text: string, letters: Info[]): Cluster[] {
  const out: Cluster[] = [];
  let pos = 0;
  for (const l of letters) {
    const at = text.indexOf(l.text, pos);
    if (at < 0) continue;
    if (at > pos) out.push({ text: text.slice(pos, at), base: "", rule: null });
    out.push({ text: l.text, base: l.base, rule: l.rule, why: l.why });
    pos = at + l.text.length;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), base: "", rule: null });
  return out;
}
