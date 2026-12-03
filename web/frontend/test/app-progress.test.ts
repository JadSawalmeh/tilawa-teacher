import { describe, expect, it } from "vitest";
import { summarise, type SessionRecord } from "../src/app/progress";

const day = 86_400_000;
const rec = (daysAgo: number, extra: Partial<SessionRecord> = {}): SessionRecord => ({
  at: Date.now() - daysAgo * day,
  mode: "recite",
  surah: 1,
  from: 1,
  to: 7,
  ayahs: 7,
  words: [],
  tajweed: [],
  ...extra,
});

describe("progress summary", () => {
  it("counts a streak of consecutive days ending today", () => {
    const s = summarise([rec(3), rec(1), rec(0), rec(0)]);
    expect(s.streak).toBe(2);
    expect(s.sessions).toBe(4);
    expect(s.ayahs).toBe(28);
    expect(s.week.filter(Boolean).length).toBe(3);
  });

  it("ranks the rules broken most and the weakest ayahs", () => {
    const s = summarise([
      rec(0, { tajweed: [{ key: "1:2:3", kind: "madd", title: "Madd too short" }, { key: "1:2:1", kind: "madd", title: "Madd too short" }, { key: "1:4:0", kind: "ghunnah", title: "Ghunnah too short" }] }),
      rec(0, { words: [{ key: "1:4:1", kind: "wrong_word" }], score: 80 }),
    ]);
    expect(s.rules[0]).toMatchObject({ kind: "madd", count: 2 });
    expect(s.weak[0]).toMatchObject({ surah: 1, ayah: 2, count: 2 });
    expect(s.score?.now).toBe(80);
  });
});
