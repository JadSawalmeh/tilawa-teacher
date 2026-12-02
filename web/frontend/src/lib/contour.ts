/**
 * Melody of a whole recording, for comparing a learner with a reciter: a pitch track, the reciter's base note,
 * the long notes (madd, ghunnah and other held sounds), and a time alignment (DTW) between two recitations so each
 * of the reciter's long notes can be matched with the learner's.
 *
 * Everything works on 8 kHz mono audio: plenty for a voice's pitch, and fast enough to analyse a long ayah in a
 * fraction of a second in the browser.
 */
import { detectPitch } from "./pitch";

export const TRACK_RATE = 8000;
export const HOP = 0.01; // seconds per frame

export interface Track {
  /** Pitch per frame in Hz, 0 where there's no voice. */
  hz: Float32Array;
  /** Loudness per frame (RMS). */
  rms: Float32Array;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
const percentile = (xs: ArrayLike<number>, p: number) => { const s = Array.from(xs).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };

export function trackPitch(x: Float32Array, sr = TRACK_RATE): Track {
  const win = Math.round(sr * 0.064);
  const step = Math.round(sr * HOP);
  const n = Math.max(0, Math.floor((x.length - win) / step) + 1);
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = i * step; j < i * step + win; j++) e += x[j] * x[j];
    rms[i] = Math.sqrt(e / win);
  }
  // Quiet frames, relative to how loud this recording is, are silence.
  const gate = Math.max(0.002, percentile(rms, 0.95) * 0.12);
  const hz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (rms[i] < gate) continue;
    const p = detectPitch(x.subarray(i * step, i * step + win), sr, { minHz: 70, maxHz: 800, minRms: 0 });
    if (p && p.clarity > 0.75) hz[i] = p.hz;
  }
  return { hz: cleanTrack(hz), rms };
}

/** Removes blips (voiced runs under 40 ms) and octave jumps, and median-smooths the pitch. */
export function cleanTrack(hz: Float32Array): Float32Array {
  const n = hz.length;
  const out = new Float32Array(hz);
  for (let i = 0; i < n;) {
    if (!out[i]) { i++; continue; }
    let j = i;
    while (j < n && out[j]) j++;
    if (j - i < 4) out.fill(0, i, j);
    i = j;
  }
  const c = Array.from(out, (v) => (v ? 1200 * Math.log2(v) : NaN));
  const res = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(c[i])) continue;
    const near: number[] = [];
    for (let k = Math.max(0, i - 4); k <= Math.min(n - 1, i + 4); k++) if (!Number.isNaN(c[k])) near.push(c[k]);
    const m = median(near);
    let v = c[i];
    if (Math.abs(v - m) > 900) v -= 1200 * Math.round((v - m) / 1200);
    c[i] = v;
  }
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(c[i])) continue;
    const near: number[] = [];
    for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) if (!Number.isNaN(c[k])) near.push(c[k]);
    res[i] = 2 ** (median(near) / 1200);
  }
  return res;
}

/**
 * The base note (qarar): the lowest note the voice keeps returning to. Taken as the lowest clear peak of the pitch
 * histogram (at least 35% as tall as the tallest).
 */
export function estimateTonic(hz: Float32Array): number {
  const c = Array.from(hz).filter((v) => v > 0).map((v) => 1200 * Math.log2(v));
  if (c.length < 10) return 150;
  const lo = Math.floor(percentile(c, 0.02) / 25) * 25, hi = percentile(c, 0.98);
  const bins = Math.max(1, Math.ceil((hi - lo) / 25) + 1);
  const h = new Float32Array(bins);
  for (const v of c) { const b = Math.round((v - lo) / 25); if (b >= 0 && b < bins) h[b]++; }
  const s = h.map((_, i) => (h[i - 2] ?? 0) * 0.5 + (h[i - 1] ?? 0) + h[i] * 1.5 + (h[i + 1] ?? 0) + (h[i + 2] ?? 0) * 0.5);
  const top = Math.max(...s);
  for (let i = 0; i < bins; i++) {
    if (s[i] >= top * 0.35 && s[i] >= (s[i - 1] ?? 0) && s[i] >= (s[i + 1] ?? 0)) return 2 ** ((lo + i * 25) / 1200);
  }
  return 2 ** (percentile(c, 0.1) / 1200);
}

/** Pitch in cents above `tonic`, NaN where there's no voice. */
export function relCents(t: Track, tonic: number): Float32Array {
  return t.hz.map((v) => (v > 0 ? 1200 * Math.log2(v / tonic) : NaN));
}

export interface Hold { start: number; end: number; /** median pitch, cents above the base note */ cents: number }

/**
 * Long notes: unbroken stretches of voice at a steady loudness, at least `minDur` seconds. In recitation these are
 * mostly the madd vowels and ghunnah; the melody may move inside one (reciters ornament long vowels).
 */
export function findHolds(t: Track, cents: Float32Array, minDur = 0.3): Hold[] {
  const n = t.hz.length;
  const holds: Hold[] = [];
  const minFrames = Math.round(minDur / HOP);
  let i = 0;
  while (i < n) {
    if (!t.hz[i]) { i++; continue; }
    // A voiced run, bridging gaps of up to 30 ms.
    let j = i, gap = 0;
    while (j < n && gap <= 3) { gap = t.hz[j] ? 0 : gap + 1; j++; }
    const end = j - gap;
    // Split where the loudness dips (a consonant between two vowels).
    const loud = median(Array.from(t.rms.subarray(i, end)));
    let s = i, dip = 0;
    const emit = (a: number, b: number) => {
      if (b - a < minFrames) return;
      const cs: number[] = [];
      for (let k = a; k < b; k++) if (!Number.isNaN(cents[k])) cs.push(cents[k]);
      holds.push({ start: a * HOP, end: b * HOP, cents: median(cs) });
    };
    for (let k = i; k < end; k++) {
      if (t.rms[k] < loud * 0.45) {
        dip++;
        if (dip === 2) { emit(s, k - 1); }
      } else {
        if (dip >= 2) s = k;
        dip = 0;
      }
    }
    if (dip < 2) emit(s, end);
    i = j;
  }
  return holds;
}

/**
 * Aligns two recitations in time (dynamic time warping on pitch relative to each one's base note, voicing and
 * loudness). Returns, for every frame of `a`, the matching frame of `b`. Works on 20 ms frames inside a band, so a
 * minute of audio aligns in well under a second.
 */
export function align(a: { t: Track; cents: Float32Array }, b: { t: Track; cents: Float32Array }): Int32Array {
  const dec = 2;
  const feats = (x: { t: Track; cents: Float32Array }) => {
    const n = Math.floor(x.t.hz.length / dec);
    const c = new Float32Array(n), e = new Float32Array(n), v = new Uint8Array(n);
    const logs: number[] = [];
    for (let i = 0; i < n; i++) {
      const k = i * dec;
      v[i] = x.t.hz[k] > 0 ? 1 : 0;
      c[i] = x.cents[k];
      e[i] = Math.log(x.t.rms[k] + 1e-4);
      logs.push(e[i]);
    }
    const mu = logs.reduce((s, q) => s + q, 0) / Math.max(1, n);
    const sd = Math.sqrt(logs.reduce((s, q) => s + (q - mu) ** 2, 0) / Math.max(1, n)) || 1;
    for (let i = 0; i < n; i++) e[i] = (e[i] - mu) / sd;
    return { n, c, e, v };
  };
  const A = feats(a), B = feats(b);
  const n = A.n, m = B.n;
  const map = new Int32Array(a.t.hz.length);
  if (!n || !m) return map;
  const band = Math.max(40, Math.ceil(0.3 * Math.max(n, m)));
  const dir = new Uint8Array(n * m); // 0 diag, 1 from i-1, 2 from j-1
  let prev = new Float64Array(m).fill(Infinity), cur = new Float64Array(m);
  const pen = 0.25;
  for (let i = 0; i < n; i++) {
    cur.fill(Infinity);
    const centre = Math.round((i * (m - 1)) / Math.max(1, n - 1));
    const j0 = Math.max(0, centre - band), j1 = Math.min(m - 1, centre + band);
    for (let j = j0; j <= j1; j++) {
      let cost = Math.abs(A.e[i] - B.e[j]) * 0.5;
      if (A.v[i] && B.v[j]) cost += Math.min(Math.abs(A.c[i] - B.c[j]), 800) / 200;
      else if (A.v[i] !== B.v[j]) cost += 1.5;
      if (i === 0 && j === 0) { cur[j] = cost; continue; }
      let best = Infinity, d = 0;
      if (i > 0 && j > 0 && prev[j - 1] < best) { best = prev[j - 1]; d = 0; }
      if (i > 0 && prev[j] + pen < best) { best = prev[j] + pen; d = 1; }
      if (j > 0 && cur[j - 1] + pen < best) { best = cur[j - 1] + pen; d = 2; }
      cur[j] = best + cost;
      dir[i * m + j] = d;
    }
    [prev, cur] = [cur, prev];
  }
  // Walk back from the end.
  const small = new Float64Array(n);
  const count = new Float64Array(n);
  let i = n - 1, j = m - 1;
  while (i >= 0 && j >= 0) {
    small[i] += j; count[i]++;
    if (i === 0 && j === 0) break;
    const d = dir[i * m + j];
    if (i === 0) j--; else if (j === 0) i--;
    else if (d === 0) { i--; j--; } else if (d === 1) i--; else j--;
  }
  for (let k = 0; k < map.length; k++) {
    const fi = Math.min(n - 1, Math.floor(k / dec));
    map[k] = Math.min(b.t.hz.length - 1, Math.round((count[fi] ? small[fi] / count[fi] : (fi * m) / n) * dec + (k % dec)));
  }
  return map;
}

export interface HoldMatch {
  ref: Hold;
  /** The learner's matching stretch, and how long they were actually voicing in it. */
  user: { start: number; end: number; voiced: number; cents: number };
  /** The learner's length over the length expected at their own pace (1 = right). */
  ratio: number;
  /** Learner minus reciter, cents, both measured from their own base note. NaN if unknown. */
  pitchOff: number;
}

export interface Comparison {
  map: Int32Array;
  /** Learner's voiced time over the reciter's: above 1 is slower. */
  pace: number;
  /** 0–100: share of the time both voices sound within 100¢ of each other (relative to their base notes). */
  melody: number;
  /** 0–100: how closely the long notes keep the reciter's proportions. */
  timing: number;
  holds: HoldMatch[];
}

export function compare(ref: { t: Track; cents: Float32Array }, user: { t: Track; cents: Float32Array }): Comparison {
  const map = align(ref, user);
  const voiced = (t: Track, a = 0, b = t.hz.length) => { let v = 0; for (let k = a; k < b; k++) if (t.hz[k]) v++; return v; };
  const pace = voiced(user.t) / Math.max(1, voiced(ref.t));
  let both = 0, close = 0;
  for (let k = 0; k < map.length; k++) {
    const a = ref.cents[k], b = user.cents[map[k]];
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    both++;
    if (Math.abs(a - b) <= 100) close++;
  }
  const holds = findHolds(ref.t, ref.cents).map((h): HoldMatch => {
    const a = Math.round(h.start / HOP), b = Math.min(map.length - 1, Math.round(h.end / HOP));
    const ua = map[a], ub = Math.max(ua + 1, map[b]);
    const v = voiced(user.t, ua, ub) * HOP;
    const cs: number[] = [];
    for (let k = ua; k < ub; k++) if (!Number.isNaN(user.cents[k])) cs.push(user.cents[k]);
    const uc = median(cs);
    return { ref: h, user: { start: ua * HOP, end: ub * HOP, voiced: v, cents: uc }, ratio: v / Math.max(1e-3, (h.end - h.start) * pace), pitchOff: uc - h.cents };
  });
  const errs = holds.map((h) => Math.min(1, Math.abs(Math.log2(Math.max(0.05, h.ratio)))));
  const timing = holds.length ? Math.round(100 * (1 - errs.reduce((s, e) => s + e, 0) / errs.length)) : 0;
  return { map, pace, melody: both ? Math.round((100 * close) / both) : 0, timing, holds };
}
