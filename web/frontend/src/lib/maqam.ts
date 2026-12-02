/**
 * The main maqamat heard in Quran recitation, as scales in cents above their base note (qarar), with quarter tones
 * at 50-cent steps. Real performers bend these: a Bayati second is often nearer 140 than 150, a Sikah third lower
 * still. These are the textbook values, close enough to learn and practise against.
 */

export type MaqamId = "bayati" | "rast" | "saba" | "hijaz" | "nahawand" | "sikah" | "ajam" | "kurd";

export interface Maqam {
  id: MaqamId;
  name: string;
  ar: string;
  /** Eight notes going up, in cents above the base note. */
  steps: number[];
  /** The same notes in the traditional key, for reading the scale (e.g. Bayati on D). */
  notes: string[];
  /** One-line character. */
  feel: string;
  /** Where reciters tend to use it. */
  use: string;
  /** Its two building blocks (ajnas). */
  ajnas: string;
  /** What makes it itself: the note to listen for. */
  key: string;
  /** Extra notes, e.g. a different way down. */
  extra?: string;
  /** The maqam it is easiest to confuse it with, to compare by ear. */
  near: MaqamId;
}

export const MAQAMS: Maqam[] = [
  {
    id: "bayati", near: "kurd", name: "Bayati", ar: "بياتي",
    steps: [0, 150, 300, 500, 700, 800, 1000, 1200],
    notes: ["D", "E½♭", "F", "G", "A", "B♭", "C", "D"],
    feel: "Warm, grounded, devotional.",
    use: "The most common maqam in recitation. Many reciters open and close in Bayati, and return to it between other maqamat.",
    ajnas: "Jins Bayati on the base note, then Jins Nahawand on the 4th.",
    key: "The 2nd note is a three-quarter step up: between a half step and a whole step. Sing it too low and it becomes Kurd; too high and it drifts toward Nahawand.",
  },
  {
    id: "rast", near: "ajam", name: "Rast", ar: "رست",
    steps: [0, 200, 350, 500, 700, 900, 1050, 1200],
    notes: ["C", "D", "E½♭", "F", "G", "A", "B½♭", "C"],
    feel: "Upright, majestic, confident.",
    use: "Verses of command, law and majesty. Often the maqam a recitation climbs into from Bayati.",
    ajnas: "Jins Rast on the base note and again on the 5th.",
    key: "The 3rd and 7th are half-flat: lower than a major scale, higher than a minor one. Getting them right is what separates Rast from a plain major scale.",
    extra: "Coming down, the 7th often drops a further quarter step (to B♭).",
  },
  {
    id: "saba", near: "bayati", name: "Saba", ar: "صبا",
    steps: [0, 150, 300, 400, 700, 800, 1000, 1100],
    notes: ["D", "E½♭", "F", "G♭", "A", "B♭", "C", "D♭"],
    feel: "Sorrowful, tender, pleading.",
    use: "Verses of warning, grief, repentance and the Hereafter. Easy to recognise and moving when done well.",
    ajnas: "Jins Saba on the base note, with Jins Hijaz starting on the 3rd.",
    key: "The 4th is pulled down to only a half step above the 3rd. That squeezed note is the sound of Saba. It also never reaches a clean octave: the top note is flat.",
  },
  {
    id: "hijaz", near: "kurd", name: "Hijaz", ar: "حجاز",
    steps: [0, 100, 400, 500, 700, 800, 1000, 1200],
    notes: ["D", "E♭", "F♯", "G", "A", "B♭", "C", "D"],
    feel: "Longing, distant, solemn.",
    use: "Verses of awe and of distant places and peoples; also the familiar sound of many adhans.",
    ajnas: "Jins Hijaz on the base note, then Jins Nahawand (or Rast) on the 4th.",
    key: "The wide gap between the 2nd and 3rd notes (one and a half steps), right after a half step. Make that gap clearly wide.",
  },
  {
    id: "nahawand", near: "kurd", name: "Nahawand", ar: "نهاوند",
    steps: [0, 200, 300, 500, 700, 800, 1100, 1200],
    notes: ["C", "D", "E♭", "F", "G", "A♭", "B", "C"],
    feel: "Gentle, emotional, tender.",
    use: "Verses of mercy, family, and stories told with feeling.",
    ajnas: "Jins Nahawand on the base note, then Jins Hijaz on the 5th going up.",
    key: "Close to a Western minor scale. Going up, the 7th is raised so it leans into the octave.",
    extra: "Coming down, the 7th usually falls back a half step (to B♭).",
  },
  {
    id: "sikah", near: "bayati", name: "Sikah", ar: "سيكاه",
    steps: [0, 150, 350, 550, 700, 850, 1050, 1200],
    notes: ["E½♭", "F", "G", "A", "B½♭", "C", "D", "E½♭"],
    feel: "Intimate, reflective, story-telling.",
    use: "Narrative passages and quiet reflection; it sits naturally in the speaking voice.",
    ajnas: "Jins Sikah on the base note, then Jins Rast on the 3rd.",
    key: "The base note itself is a quarter tone: the scale starts on a half-flat note, so the first step up is only three quarters.",
  },
  {
    id: "ajam", near: "rast", name: "Ajam", ar: "عجم",
    steps: [0, 200, 400, 500, 700, 900, 1100, 1200],
    notes: ["B♭", "C", "D", "E♭", "F", "G", "A", "B♭"],
    feel: "Bright, joyful, open.",
    use: "Glad tidings, Paradise and reward.",
    ajnas: "Jins Ajam on the base note and again on the 5th.",
    key: "The same as a Western major scale. Keep the 3rd and 7th fully bright; let them sag and it turns into Rast.",
  },
  {
    id: "kurd", near: "bayati", name: "Kurd", ar: "كرد",
    steps: [0, 100, 300, 500, 700, 800, 1000, 1200],
    notes: ["D", "E♭", "F", "G", "A", "B♭", "C", "D"],
    feel: "Plain, earnest, heartfelt.",
    use: "Often a passing colour within Bayati, for moments of humility and appeal.",
    ajnas: "Jins Kurd on the base note, then Jins Nahawand or Kurd on the 4th.",
    key: "Like Bayati, except the 2nd is only a half step up, not three quarters. Compare the two back to back to hear the quarter tone.",
  },
];
export const MAQAM = new Map(MAQAMS.map((m) => [m.id, m]));

/** Step sizes between neighbouring notes, in tones (½, ¾, 1, 1¼, 1½). */
export function intervals(m: Maqam): number[] {
  return m.steps.slice(1).map((c, i) => (c - m.steps[i]) / 200);
}
const FRAC: Record<string, string> = { "0.5": "½", "0.75": "¾", "1": "1", "1.25": "1¼", "1.5": "1½", "1.75": "1¾", "2": "2" };
export const toneLabel = (t: number) => FRAC[String(t)] ?? String(t);

/** Signed distance from `c` to the nearest of `targets`, comparing within one octave (an octave up or down still counts). */
export function nearestStep(c: number, targets: number[]): { index: number; off: number } {
  let best = { index: 0, off: Infinity };
  for (let i = 0; i < targets.length; i++) {
    let off = (c - targets[i]) % 1200;
    if (off > 600) off -= 1200;
    if (off < -600) off += 1200;
    if (Math.abs(off) < Math.abs(best.off)) best = { index: i, off };
  }
  return best;
}

/**
 * How well some sung pitches (in cents above the base note) fit each maqam, best first. Each pitch scores by how
 * close it lands to one of the maqam's notes; the score is the mean, 0..1. A rough guess: it assumes the base note
 * is right and only looks at which notes were used, not at how the melody moves.
 */
export function guessMaqam(pitches: number[], width = 30): { id: MaqamId; score: number }[] {
  if (!pitches.length) return [];
  return MAQAMS.map((m) => {
    const pcs = m.steps.slice(0, 7);
    let s = 0;
    for (const c of pitches) { const { off } = nearestStep(c, pcs); s += Math.exp(-((off / width) ** 2)); }
    return { id: m.id, score: s / pitches.length };
  }).sort((a, b) => b.score - a.score);
}
