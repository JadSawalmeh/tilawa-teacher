import { HOP, TRACK_RATE, estimateTonic, findHolds, relCents, trackPitch, type Hold, type Track } from "../lib/contour";

/** One shared AudioContext for playback and recording. */
let ctx: AudioContext | null = null;
export function ac(): AudioContext {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Mono copy of a buffer at another rate (8 kHz for pitch, 16 kHz for the tajweed checker). */
export async function resample(buf: AudioBuffer, rate: number, from = 0, to = buf.duration): Promise<Float32Array> {
  const dur = Math.max(0.05, to - from);
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(dur * rate)), rate);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start(0, from, dur);
  return (await off.startRendering()).getChannelData(0);
}

export function bufferOf(x: Float32Array, rate: number): AudioBuffer {
  const b = ac().createBuffer(1, Math.max(1, x.length), rate);
  b.getChannelData(0).set(x);
  return b;
}

/** A voice, analysed: trimmed to where the voice is, with its base note and long notes. */
export interface Voice { buf: AudioBuffer; offset: number; t: Track; tonic: number; cents: Float32Array; holds: Hold[] }

export async function analyse(buf: AudioBuffer, from = 0, to = buf.duration): Promise<Voice | null> {
  const x = await resample(buf, TRACK_RATE, from, to);
  const full = trackPitch(x);
  let a = 0, b = full.hz.length - 1;
  while (a < full.hz.length && !full.hz[a]) a++;
  while (b > a && !full.hz[b]) b--;
  if (b - a < 30) return null;
  a = Math.max(0, a - 10); b = Math.min(full.hz.length, b + 10);
  const t = { hz: full.hz.slice(a, b), rms: full.rms.slice(a, b) };
  const tonic = estimateTonic(t.hz);
  const cents = relCents(t, tonic);
  return { buf, offset: from + a * HOP, t, tonic, cents, holds: findHolds(t, cents) };
}

/**
 * Where a recitation breathes: pauses of at least `minGap` seconds split it into phrases. Each phrase is
 * [start, end] in seconds. Very short pieces are merged into the one before.
 */
export function splitPhrases(buf: AudioBuffer, minGap = 0.38, minLen = 1.2): [number, number][] {
  const x = buf.getChannelData(0);
  const rate = buf.sampleRate;
  const hop = Math.round(rate * 0.02);
  const rms: number[] = [];
  for (let i = 0; i + hop <= x.length; i += hop) {
    let s = 0;
    for (let k = i; k < i + hop; k++) s += x[k] * x[k];
    rms.push(Math.sqrt(s / hop));
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.9)] || 0.01;
  const floor = sorted[Math.floor(sorted.length * 0.1)] || 0;
  const thr = floor + (loud - floor) * 0.08;
  const voiced = rms.map((v) => v > thr);
  const out: [number, number][] = [];
  let start = -1, quiet = 0;
  const gapFrames = Math.round(minGap / 0.02);
  for (let i = 0; i <= voiced.length; i++) {
    const v = i < voiced.length && voiced[i];
    if (v) {
      if (start < 0) start = i;
      quiet = 0;
    } else if (start >= 0) {
      quiet++;
      if (quiet >= gapFrames || i === voiced.length) {
        out.push([start * 0.02, (i - quiet + 1) * 0.02]);
        start = -1; quiet = 0;
      }
    }
  }
  // Merge tiny pieces (a breath, a click) into their neighbour.
  const merged: [number, number][] = [];
  for (const p of out) {
    const last = merged[merged.length - 1];
    if (last && (p[1] - p[0] < minLen || last[1] - last[0] < minLen)) last[1] = p[1];
    else merged.push([...p]);
  }
  // A little air either side, so words aren't clipped.
  return merged.map(([a, b]) => [Math.max(0, a - 0.12), Math.min(buf.duration, b + 0.25)]);
}

// ------------------------------------------------------------------------------------------------ Playback

let playing: { src: AudioBufferSourceNode; started: number; from: number; tag: string } | null = null;
export const nowPlaying = () => (playing ? { tag: playing.tag, at: playing.from + Math.max(0, ac().currentTime - playing.started) } : null);

export function stopPlayback() {
  if (!playing) return;
  try { playing.src.stop(); } catch { /* already ended */ }
  playing = null;
}

/** Plays part of a buffer; resolves when it ends (or is stopped). */
export function play(buf: AudioBuffer, from = 0, dur?: number, tag = ""): Promise<void> {
  stopPlayback();
  const a = ac();
  const src = a.createBufferSource();
  src.buffer = buf;
  src.connect(a.destination);
  const started = a.currentTime + 0.02;
  src.start(started, Math.max(0, from), dur);
  const me = { src, started, from, tag };
  playing = me;
  return new Promise((resolve) => {
    src.onended = () => { if (playing === me) playing = null; resolve(); };
  });
}

const fetched = new Map<string, Promise<AudioBuffer>>();
/** Downloads and decodes a recording (cached). */
export function loadAudio(url: string): Promise<AudioBuffer> {
  let p = fetched.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.arrayBuffer();
    }).then((b) => ac().decodeAudioData(b));
    p.catch(() => fetched.delete(url));
    fetched.set(url, p);
  }
  return p;
}

// ------------------------------------------------------------------------------------------------ Recording

export interface Recorder {
  /** Seconds recorded so far. */
  elapsed(): number;
  /** Current loudness, 0..1. */
  level(): number;
  stop(): Promise<AudioBuffer | null>;
}

/**
 * Records the microphone. With `autoStop`, it stops itself once the reciter has spoken and then stayed quiet for
 * `autoStop` seconds.
 */
export async function record(opts: { autoStop?: number; maxSeconds?: number; onAutoStop?: () => void } = {}): Promise<Recorder> {
  const a = ac();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const source = a.createMediaStreamSource(stream);
  const proc = a.createScriptProcessor(4096, 1, 1);
  const mute = a.createGain();
  mute.gain.value = 0;
  const chunks: Float32Array[] = [];
  let level = 0, spoke = false, quietFor = 0, peak = 0.02, done = false;
  const started = performance.now();
  proc.onaudioprocess = (e) => {
    if (done) return;
    const x = e.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(x));
    let s = 0;
    for (let i = 0; i < x.length; i++) s += x[i] * x[i];
    const r = Math.sqrt(s / x.length);
    peak = Math.max(peak * 0.999, r);
    level = Math.min(1, r / peak);
    const dt = x.length / a.sampleRate;
    if (r > Math.max(0.012, peak * 0.15)) { spoke = true; quietFor = 0; } else quietFor += dt;
    const secs = (performance.now() - started) / 1000;
    if ((opts.autoStop && spoke && quietFor >= opts.autoStop) || (opts.maxSeconds && secs > opts.maxSeconds)) opts.onAutoStop?.();
  };
  source.connect(proc); proc.connect(mute); mute.connect(a.destination);
  return {
    elapsed: () => (performance.now() - started) / 1000,
    level: () => level,
    async stop() {
      if (done) return null;
      done = true;
      [source, proc, mute].forEach((n) => n.disconnect());
      stream.getTracks().forEach((t) => t.stop());
      const len = chunks.reduce((n, c) => n + c.length, 0);
      if (len < a.sampleRate * 0.4) return null;
      const out = a.createBuffer(1, len, a.sampleRate);
      const d = out.getChannelData(0);
      let o = 0;
      for (const c of chunks) { d.set(c, o); o += c.length; }
      return out;
    },
  };
}

/** Joins buffers end to end (with a short gap), at the first one's rate. */
export function concat(bufs: AudioBuffer[], gap = 0.25): AudioBuffer | null {
  if (!bufs.length) return null;
  const rate = bufs[0].sampleRate;
  const g = Math.round(gap * rate);
  const len = bufs.reduce((n, b) => n + b.length + g, 0);
  const out = ac().createBuffer(1, len, rate);
  const d = out.getChannelData(0);
  let o = 0;
  for (const b of bufs) { d.set(b.getChannelData(0), o); o += b.length + g; }
  return out;
}

export { HOP };
