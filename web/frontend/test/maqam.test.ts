import { describe, expect, it } from "vitest";
import { cents, detectPitch, noteName } from "../src/lib/pitch";
import { MAQAM, MAQAMS, guessMaqam, intervals, nearestStep } from "../src/lib/maqam";

const SR = 48000;
function tone(hz: number, n = 2048, harmonics = [1], noise = 0): Float32Array {
  const x = new Float32Array(n);
  let seed = 7;
  for (let i = 0; i < n; i++) {
    for (let h = 0; h < harmonics.length; h++) x[i] += (0.3 * harmonics[h] * Math.sin((2 * Math.PI * hz * (h + 1) * i) / SR));
    seed = (seed * 16807) % 2147483647;
    x[i] += noise * (seed / 2147483647 - 0.5);
  }
  return x;
}

describe("detectPitch", () => {
  it.each([82, 110, 147.3, 220, 440, 660])("finds a pure %s Hz tone", (hz) => {
    const p = detectPitch(tone(hz), SR)!;
    expect(Math.abs(cents(p.hz, hz))).toBeLessThan(5);
    expect(p.clarity).toBeGreaterThan(0.9);
  });
  it("finds the fundamental of a voice-like tone with strong overtones", () => {
    const p = detectPitch(tone(130, 2048, [0.4, 1, 0.8, 0.5, 0.3], 0.02), SR)!;
    expect(Math.abs(cents(p.hz, 130))).toBeLessThan(8);
  });
  it("returns null for silence and for noise", () => {
    expect(detectPitch(new Float32Array(2048), SR)).toBeNull();
    expect(detectPitch(tone(200, 2048, [0], 0.5), SR)).toBeNull();
  });
});

describe("notes", () => {
  it("names notes", () => {
    expect(noteName(440)).toEqual({ name: "A4", off: 0 });
    expect(noteName(146.83).name).toBe("D3");
  });
  it("every maqam has 8 notes, rising, and its names line up", () => {
    for (const m of MAQAMS) {
      expect(m.steps).toHaveLength(8);
      expect(m.notes).toHaveLength(8);
      expect(intervals(m).every((t) => t > 0)).toBe(true);
    }
    expect(intervals(MAQAM.get("bayati")!)).toEqual([0.75, 0.75, 1, 1, 0.5, 1, 1]);
    expect(intervals(MAQAM.get("hijaz")!)).toEqual([0.5, 1.5, 0.5, 1, 0.5, 1, 1]);
  });
  it("nearestStep compares within an octave", () => {
    expect(nearestStep(1210, [0, 700])).toEqual({ index: 0, off: 10 });
    expect(nearestStep(-520, [0, 700])).toEqual({ index: 1, off: -20 });
  });
});

describe("guessMaqam", () => {
  const sing = (steps: number[], jitter = 12) => steps.flatMap((c, i) => [c - jitter, c, c + jitter, c + (i % 2 ? 5 : -5)]);
  it.each(MAQAMS.map((m) => m.id))("recognises %s from its own scale", (id) => {
    const m = MAQAM.get(id)!;
    expect(guessMaqam(sing(m.steps.slice(0, 7)))[0].id).toBe(id);
  });
  it("tells Bayati from Kurd by the quarter tone alone", () => {
    expect(guessMaqam(sing([0, 150, 300, 500]))[0].id).toBe("bayati");
    expect(guessMaqam(sing([0, 100, 300, 500]))[0].id).toBe("kurd");
  });
});
