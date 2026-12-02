/**
 * Pitch of a singing or reciting voice, from a short window of samples: the YIN method (de Cheveigné & Kawahara 2002)
 * with parabolic interpolation. Cheap enough to run on every animation frame for a 2048-sample window.
 */

export interface Pitch {
  /** Fundamental frequency in Hz. */
  hz: number;
  /** 0..1, how periodic the window is (1 − YIN's normalised difference at the chosen lag). */
  clarity: number;
}

export interface PitchOptions {
  /** Lowest and highest voice pitch to look for. Defaults cover a low male voice to a high female one. */
  minHz?: number;
  maxHz?: number;
  /** YIN's absolute threshold. */
  threshold?: number;
  /** Windows quieter than this RMS are silence. */
  minRms?: number;
}

/** Null for silence, noise and anything without a clear pitch. */
export function detectPitch(x: Float32Array, sampleRate: number, opts: PitchOptions = {}): Pitch | null {
  const { minHz = 65, maxHz = 1000, threshold = 0.15, minRms = 0.008 } = opts;
  let energy = 0;
  for (let i = 0; i < x.length; i++) energy += x[i] * x[i];
  if (Math.sqrt(energy / x.length) < minRms) return null;

  const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  const tauMax = Math.min(Math.floor(sampleRate / minHz), Math.floor(x.length / 2));
  if (tauMax <= tauMin + 2) return null;
  const w = x.length - tauMax;

  // Cumulative mean normalised difference d'(tau).
  const d = new Float32Array(tauMax + 1);
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let j = 0; j < w; j++) { const v = x[j] - x[j + tau]; sum += v * v; }
    running += sum;
    d[tau] = running > 0 ? (sum * tau) / running : 1;
  }

  // The first dip under the threshold, followed down to its minimum; failing that, the global minimum.
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < threshold) {
      while (t + 1 <= tauMax && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    let best = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (d[t] < d[best]) best = t;
    if (d[best] > 0.35) return null;
    tau = best;
  }

  let exact = tau;
  if (tau > 1 && tau < tauMax) {
    const a = d[tau - 1], b = d[tau], c = d[tau + 1];
    const den = a - 2 * b + c;
    if (den > 0) exact = tau + (a - c) / (2 * den);
  }
  return { hz: sampleRate / exact, clarity: Math.max(0, Math.min(1, 1 - d[tau])) };
}

/** Cents from `ref` to `hz` (100 to a semitone, 1200 to an octave). */
export const cents = (hz: number, ref: number) => 1200 * Math.log2(hz / ref);
export const fromCents = (c: number, ref: number) => ref * 2 ** (c / 1200);

const NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
/** The nearest piano note, e.g. { name: "D3", off: -12 } for a slightly flat D below middle C. */
export function noteName(hz: number): { name: string; off: number } {
  const midi = 69 + 12 * Math.log2(hz / 440);
  const n = Math.round(midi);
  return { name: `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`, off: Math.round((midi - n) * 100) };
}
export const midiHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
