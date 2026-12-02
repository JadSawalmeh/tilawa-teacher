import type { RuleId } from "../lib/tajweed";

/** What a learner needs to know about one rule: its names, colour, when it happens and how to say it. */
export interface RuleInfo {
  id: RuleId;
  name: string;
  ar: string;
  /** A plain-English gloss. */
  gloss: string;
  color: string;
  group: GroupId;
  /** How long it's held, if that's part of the rule. */
  counts?: string;
  /** The letters that trigger it. */
  letters?: string;
  when: string;
  how: string;
  /** Coloured in the reader until switched off. */
  shown: boolean;
}

export type GroupId = "noon" | "meem" | "ghunnah" | "qalqalah" | "madd" | "lam" | "silent";

export const GROUPS: { id: GroupId; name: string; ar: string; intro: string }[] = [
  { id: "noon", name: "Nūn sākinah & tanwīn", ar: "النون الساكنة والتنوين", intro: "A nūn with no vowel (نْ), or tanwīn (the doubled vowel at the end of a word, which ends in an n sound). What you do with that n depends on the letter after it. There are five outcomes." },
  { id: "meem", name: "Mīm sākinah", ar: "الميم الساكنة", intro: "A mīm with no vowel (مْ). Like the nūn, the next letter decides how it's said, but here there are only three outcomes, all made with the lips." },
  { id: "ghunnah", name: "Ghunnah", ar: "الغنة", intro: "A nasal hum from the nose. It's strongest on a nūn or mīm with shaddah." },
  { id: "qalqalah", name: "Qalqalah", ar: "القلقلة", intro: "Five letters, ق ط ب ج د (remembered as قُطْبُ جَدٍّ), make a small echo or bounce when they have no vowel, so their sound isn't swallowed." },
  { id: "madd", name: "Madd (lengthening)", ar: "المدّ", intro: "The long vowels ا و ي are held for a set number of counts (one count is about the time of one short vowel). What comes after the long vowel decides how long." },
  { id: "lam", name: "Lām & the name of Allah", ar: "اللام ولفظ الجلالة", intro: "The lām of \"al-\" is either said or merged into the next letter, and the lām in the name of Allah is said heavy or light depending on the vowel before it." },
  { id: "silent", name: "Silent letters", ar: "الحروف التي لا تُنطق", intro: "Some letters are written but not said: they carry the spelling of the mushaf, not a sound." },
];

export const RULES: RuleInfo[] = [
  {
    id: "izhar", name: "Iẓhār", ar: "إظهار حلقي", gloss: "clear", color: "#6a3fc1", group: "noon", shown: true,
    letters: "ء ه ع ح غ خ",
    when: "Nūn sākinah or tanwīn followed by one of the six throat letters. (Also a nūn sākinah followed by و or ي inside the same word, as in الدُّنْيَا: iẓhār muṭlaq.)",
    how: "Say the n clearly and cleanly, with no nasal hum held on it, then move straight to the throat letter.",
  },
  {
    id: "idgham-ghunnah", name: "Idghām with ghunnah", ar: "إدغام بغنة", gloss: "merged, with a hum", color: "#0f8a62", group: "noon", counts: "2 counts", shown: true,
    letters: "ي ن م و (يَنْمُو)",
    when: "Nūn sākinah or tanwīn at the end of a word, followed by ي ن م or و at the start of the next.",
    how: "Don't say the n. Merge straight into the next letter, holding a nasal hum for two counts as you do.",
  },
  {
    id: "idgham-no-ghunnah", name: "Idghām without ghunnah", ar: "إدغام بغير غنة", gloss: "merged, no hum", color: "#7d8590", group: "noon", shown: true,
    letters: "ل ر",
    when: "Nūn sākinah or tanwīn followed by ل or ر in the next word.",
    how: "Drop the n completely and go straight into a doubled ل or ر, with no nasal hum.",
  },
  {
    id: "iqlab", name: "Iqlāb", ar: "إقلاب", gloss: "turned into mīm", color: "#0a93ad", group: "noon", counts: "2 counts", shown: true,
    letters: "ب",
    when: "Nūn sākinah or tanwīn followed by ب. The mushaf marks it with a small mīm (ۢ).",
    how: "Change the n into a light mīm. Close the lips softly without pressing them, hum for two counts, then say the ب.",
  },
  {
    id: "ikhfa", name: "Ikhfāʾ", ar: "إخفاء حقيقي", gloss: "hidden", color: "#c2185b", group: "noon", counts: "2 counts", shown: true,
    letters: "ت ث ج د ذ ز س ش ص ض ط ظ ف ق ك",
    when: "Nūn sākinah or tanwīn followed by any of the other fifteen letters.",
    how: "Half-say the n. The tongue doesn't touch the roof of the mouth; the sound comes through the nose for two counts while the mouth gets ready for the next letter.",
  },
  {
    id: "ikhfa-shafawi", name: "Ikhfāʾ shafawī", ar: "إخفاء شفوي", gloss: "hidden on the lips", color: "#d0558a", group: "meem", counts: "2 counts", shown: true,
    letters: "ب",
    when: "Mīm sākinah followed by ب.",
    how: "Bring the lips together lightly (not pressed), hum for two counts, then open into the ب.",
  },
  {
    id: "idgham-shafawi", name: "Idghām shafawī", ar: "إدغام شفوي", gloss: "merged on the lips", color: "#1d9a55", group: "meem", counts: "2 counts", shown: true,
    letters: "م",
    when: "Mīm sākinah followed by another م.",
    how: "Merge the two mīms into one doubled mīm, with a ghunnah of two counts.",
  },
  {
    id: "izhar-shafawi", name: "Iẓhār shafawī", ar: "إظهار شفوي", gloss: "clear on the lips", color: "#8e6fd8", group: "meem", shown: false,
    letters: "every letter except ب and م",
    when: "Mīm sākinah followed by any other letter.",
    how: "Close the lips for a clear, short mīm with no hum held. Take care before و and ف, where it's easy to slip into hiding it.",
  },
  {
    id: "ghunnah", name: "Ghunnah mushaddadah", ar: "غنة مشددة", gloss: "doubled nasal", color: "#2e9e2e", group: "ghunnah", counts: "2 counts", shown: true,
    letters: "نّ مّ",
    when: "A nūn or mīm with shaddah.",
    how: "Hold the nasal hum for two full counts before moving on, as in إِنَّ and ثُمَّ.",
  },
  {
    id: "qalqalah-sughra", name: "Qalqalah ṣughrā", ar: "قلقلة صغرى", gloss: "light echo", color: "#2f5fd0", group: "qalqalah", shown: true,
    letters: "ق ط ب ج د",
    when: "One of the qalqalah letters with sukūn in the middle of a word or reading.",
    how: "Release the letter with a small bounce, so it's heard without adding a vowel: يَجْعَلُونَ, not \"yaj-a-ʿalūn\" and not a swallowed j.",
  },
  {
    id: "qalqalah-kubra", name: "Qalqalah kubrā", ar: "قلقلة كبرى", gloss: "strong echo", color: "#1736a3", group: "qalqalah", shown: true,
    letters: "ق ط ب ج د",
    when: "A qalqalah letter where you stop: the end of an ayah, or anywhere you pause.",
    how: "Stop on the letter and let it bounce clearly. It's the strongest qalqalah, as at the end of ٱلْفَلَقِ or أَحَدٌ.",
  },
  {
    id: "madd-tabii", name: "Madd ṭabīʿī", ar: "مد طبيعي", gloss: "natural length", color: "#d98a1c", group: "madd", counts: "2 counts", shown: false,
    letters: "ا و ي, and the small alif ـٰ",
    when: "A long vowel with no hamzah or sukūn after it.",
    how: "Exactly two counts: no shorter (that changes the word) and no longer.",
  },
  {
    id: "madd-muttasil", name: "Madd muttaṣil", ar: "مد متصل", gloss: "joined", color: "#b3121c", group: "madd", counts: "4–5 counts", shown: true,
    letters: "ٓ then ء in the same word",
    when: "A long vowel followed by a hamzah in the same word. Marked with the madd sign ( ٓ ).",
    how: "Hold it for four or five counts (Ḥafṣ by way of ash-Shāṭibiyyah), the same length every time in one recitation: ٱلسَّمَآءِ.",
  },
  {
    id: "madd-munfasil", name: "Madd munfaṣil", ar: "مد منفصل", gloss: "separated", color: "#e0453a", group: "madd", counts: "4–5 counts", shown: true,
    letters: "ٓ then ء starting the next word",
    when: "A long vowel at the end of a word, and a hamzah at the start of the next.",
    how: "Hold it for four or five counts when reading on, as in فِىٓ ءَاذَانِهِم. If you stop on the first word, it's a natural madd of two.",
  },
  {
    id: "madd-lazim", name: "Madd lāzim", ar: "مد لازم", gloss: "necessary", color: "#7f0a13", group: "madd", counts: "6 counts", shown: true,
    letters: "ٓ then a shaddah or fixed sukūn",
    when: "A long vowel followed by a shaddah or a sukūn that is always there, as in ٱلضَّآلِّينَ, or in the opening letters of some surahs (الٓمٓ).",
    how: "Always six counts. It's the longest madd and doesn't vary.",
  },
  {
    id: "madd-arid", name: "Madd ʿāriḍ lis-sukūn", ar: "مد عارض للسكون", gloss: "length before a stop", color: "#ef6c33", group: "madd", counts: "2, 4 or 6 counts", shown: true,
    letters: "a long vowel right before the last letter",
    when: "A long vowel just before the letter you stop on, as at the end of ٱلرَّحِيمِ or ٱلْعَٰلَمِينَ.",
    how: "Stopping makes the last letter silent, so the long vowel may be held for two, four or six counts. Pick one length and keep it the same throughout.",
  },
  {
    id: "madd-leen", name: "Madd līn", ar: "مد لين", gloss: "soft", color: "#f0904e", group: "madd", counts: "2, 4 or 6 counts", shown: true,
    letters: "وْ or يْ after a fatha",
    when: "A wāw or yāʾ with sukūn after a fatha, right before the letter you stop on: قُرَيْشٍ, خَوْفٍۭ.",
    how: "Only when stopping: the soft vowel may be lengthened to two, four or six counts.",
  },
  {
    id: "lam-shamsiyyah", name: "Lām shamsiyyah", ar: "لام شمسية", gloss: "sun lām: merged", color: "#a3a7ae", group: "lam", shown: true,
    letters: "ت ث د ذ ر ز س ش ص ض ط ظ ل ن",
    when: "The lām of \"al-\" before a \"sun letter\", which carries a shaddah.",
    how: "Don't say the lām. Go straight into the doubled letter: ٱلشَّمْسِ is \"ash-shams\".",
  },
  {
    id: "lam-qamariyyah", name: "Lām qamariyyah", ar: "لام قمرية", gloss: "moon lām: said", color: "#8a6d3b", group: "lam", shown: false,
    letters: "ا ب غ ح ج ك و خ ف ع ق ي م ه (ٱبْغِ حَجَّكَ وَخَفْ عَقِيمَهُ)",
    when: "The lām of \"al-\" before a \"moon letter\". It carries a sukūn.",
    how: "Say the lām clearly: ٱلْقَمَرِ is \"al-qamar\".",
  },
  {
    id: "allah-heavy", name: "Heavy lām of Allah", ar: "تفخيم لام الجلالة", gloss: "full mouth", color: "#8b3a0e", group: "lam", shown: true,
    when: "The name ٱللَّه after a fatha or a damma, or at the start of reading.",
    how: "Say the lām full and deep, with the back of the tongue raised: وَٱللَّهُ, قَالَ ٱللَّهُ.",
  },
  {
    id: "allah-light", name: "Light lām of Allah", ar: "ترقيق لام الجلالة", gloss: "thin", color: "#b8860b", group: "lam", shown: true,
    when: "The name of Allah after a kasra, as in بِسْمِ ٱللَّهِ and لِلَّهِ.",
    how: "Say the lām thin and light, like the l in \"lean\".",
  },
  {
    id: "silent", name: "Silent letter", ar: "حرف لا يُنطق", gloss: "not pronounced", color: "#a3a7ae", group: "silent", shown: true,
    when: "Letters marked with a small circle ( ۟ ), the alif after a plural wāw (قَالُوا۟), and hamzat al-waṣl (ٱ) joined to the word before it.",
    how: "Skip them: read straight through, as in أُو۟لَٰٓئِكَ (\"ulāʾika\").",
  },
];

export const RULE = new Map(RULES.map((r) => [r.id, r]));

export const RECITERS = [
  { id: "Husary_128kbps", name: "Al-Ḥuṣarī" },
  { id: "Husary_Muallim_128kbps", name: "Al-Ḥuṣarī (teaching)" },
  { id: "Minshawy_Murattal_128kbps", name: "Al-Minshāwī" },
  { id: "Abdul_Basit_Murattal_192kbps", name: "ʿAbd al-Bāsiṭ" },
  { id: "Alafasy_128kbps", name: "Al-ʿAfāsī" },
];

/** A reciter's recording of one ayah (everyayah.com, which allows cross-origin playback). */
export const ayahAudio = (reciter: string, surah: number, ayah: number) =>
  `https://everyayah.com/data/${reciter}/${String(surah).padStart(3, "0")}${String(ayah).padStart(3, "0")}.mp3`;
