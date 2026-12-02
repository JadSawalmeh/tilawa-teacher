import { describe, expect, it } from "vitest";
import { TRACK_RATE, compare, estimateTonic, findHolds, relCents, trackPitch } from "../src/lib/contour";

/** A sung line: notes as [cents above base, seconds], 0-second... gaps as null pitch, with consonant-like dips. */
function sing(base: number, notes: [number | null, number][]): Float32Array {
  const total = notes.reduce((s, [, d]) => s + d, 0);
  const x = new Float32Array(Math.ceil(total * TRACK_RATE));
  let i = 0, phase = 0;
  for (const [c, d] of notes) {
    const len = Math.round(d * TRACK_RATE);
    const hz = c === null ? 0 : base * 2 ** (c / 1200);
    for (let k = 0; k < len && i < x.length; k++, i++) {
      if (!hz) continue;
      phase += (2 * Math.PI * hz) / TRACK_RATE;
      const env = Math.min(1, k / 160, (len - k) / 160);
      x[i] = env * 0.3 * (Math.sin(phase) + 0.6 * Math.sin(2 * phase) + 0.3 * Math.sin(3 * phase));
    }
  }
  return x;
}

const REF: [number | null, number][] = [[0, 0.35], [null, 0.08], [150, 0.3], [null, 0.08], [300, 1.4], [null, 0.25], [500, 0.35], [null, 0.08], [300, 0.3], [null, 0.08], [150, 0.9], [null, 0.08], [0, 0.6]];

describe("contour", () => {
  const base = 130;
  const ref = trackPitch(sing(base, REF));

  it("tracks a sung line and finds its base note", () => {
    const tonic = estimateTonic(ref.hz);
    expect(Math.abs(1200 * Math.log2(tonic / base))).toBeLessThan(40);
  });

  it("finds the long notes", () => {
    const holds = findHolds(ref, relCents(ref, base));
    const long = holds.filter((h) => h.end - h.start > 0.8);
    expect(long).toHaveLength(2);
    expect(Math.abs(long[0].end - long[0].start - 1.4)).toBeLessThan(0.15);
    expect(Math.abs(long[0].cents - 300)).toBeLessThan(30);
  });

  it("aligns a learner in another key and at another pace, and catches a cut-short long note", () => {
    // A higher voice, 20% slower overall, but the 1.4 s note held for only 0.6 s, and the 4th note sung 200¢ flat.
    const userNotes: [number | null, number][] = REF.map(([c, d], i) => [i === 4 ? c : i === 6 ? 300 : c, i === 4 ? 0.6 : d * 1.2]);
    const userBase = 220;
    const user = trackPitch(sing(userBase, userNotes));
    const r = { t: ref, cents: relCents(ref, estimateTonic(ref.hz)) };
    const u = { t: user, cents: relCents(user, estimateTonic(user.hz)) };
    const cmp = compare(r, u);
    const byLen = [...cmp.holds].sort((a, b) => (b.ref.end - b.ref.start) - (a.ref.end - a.ref.start));
    expect(byLen[0].ratio).toBeLessThan(0.6); // the cut-short madd
    const fourth = cmp.holds.find((h) => Math.abs(h.ref.cents - 500) < 40)!;
    expect(fourth.pitchOff).toBeLessThan(-120);
    const fine = cmp.holds.filter((h) => h !== byLen[0] && h !== fourth);
    for (const h of fine) expect(Math.abs(h.pitchOff)).toBeLessThan(50);
    expect(cmp.melody).toBeGreaterThan(60);
  });
});
