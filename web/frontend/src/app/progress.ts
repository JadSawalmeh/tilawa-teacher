import type { IssueKind } from "./helper";

/** One practice session, kept on this device so the Progress tab can show what to work on. */
export interface SessionRecord {
  at: number;
  mode: "recite" | "memorise" | "imitate";
  surah: number;
  from: number;
  to: number;
  /** Ayahs actually recited. */
  ayahs: number;
  /** Word mistakes from the recitation follower: "s:a:w" and the kind. */
  words: { key: string; kind: string }[];
  /** Tajweed issues from the checker: "s:a:w" and the kind. */
  tajweed: { key: string; kind: IssueKind; title: string }[];
  /** Imitate mode: average melody match, 0-100. */
  melody?: number;
  /** Average tajweed score, 0-100, when the checker ran. */
  score?: number;
  hints?: number;
}

const KEY = "tilawa:app:history";

export function history(): SessionRecord[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as SessionRecord[]; } catch { return []; }
}

export function save(r: SessionRecord) {
  const all = history();
  all.push(r);
  try { localStorage.setItem(KEY, JSON.stringify(all.slice(-500))); } catch { /* storage full or private mode */ }
}

export function clearHistory() { localStorage.removeItem(KEY); }

const day = (t: number) => new Date(t).toDateString();

export interface Summary {
  sessions: number;
  ayahs: number;
  /** Days in a row with practice, ending today or yesterday. */
  streak: number;
  /** Practice days in the last 7. */
  week: boolean[];
  /** Tajweed problems, most frequent first. */
  rules: { kind: IssueKind; title: string; count: number }[];
  /** Ayahs with the most problems: "s:a" → count. */
  weak: { surah: number; ayah: number; count: number }[];
  /** Average tajweed score over the last sessions that had one, and the trend vs the ones before. */
  score?: { now: number; before?: number };
  melody?: { now: number; before?: number };
}

export function summarise(all = history()): Summary {
  const days = new Set(all.map((r) => day(r.at)));
  let streak = 0;
  const d = new Date();
  if (!days.has(day(d.getTime()))) d.setDate(d.getDate() - 1);
  while (days.has(day(d.getTime()))) { streak++; d.setDate(d.getDate() - 1); }
  const week: boolean[] = [];
  for (let i = 6; i >= 0; i--) { const x = new Date(); x.setDate(x.getDate() - i); week.push(days.has(day(x.getTime()))); }

  const rules = new Map<string, { kind: IssueKind; title: string; count: number }>();
  const weak = new Map<string, number>();
  for (const r of all) {
    for (const t of r.tajweed) {
      const k = `${t.kind}|${t.title}`;
      const e = rules.get(k) ?? { kind: t.kind, title: t.title, count: 0 };
      e.count++;
      rules.set(k, e);
    }
    for (const x of [...r.words, ...r.tajweed]) {
      const [s, a] = x.key.split(":");
      weak.set(`${s}:${a}`, (weak.get(`${s}:${a}`) ?? 0) + 1);
    }
  }
  const avg = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
  const trend = (xs: number[]) => (xs.length ? { now: avg(xs.slice(-5)), before: xs.length > 5 ? avg(xs.slice(-10, -5)) : undefined } : undefined);
  return {
    sessions: all.length,
    ayahs: all.reduce((n, r) => n + r.ayahs, 0),
    streak,
    week,
    rules: [...rules.values()].sort((a, b) => b.count - a.count),
    weak: [...weak].map(([k, count]) => { const [surah, ayah] = k.split(":").map(Number); return { surah, ayah, count }; }).sort((a, b) => b.count - a.count),
    score: trend(all.filter((r) => r.score !== undefined).map((r) => r.score!)),
    melody: trend(all.filter((r) => r.melody !== undefined).map((r) => r.melody!)),
  };
}
