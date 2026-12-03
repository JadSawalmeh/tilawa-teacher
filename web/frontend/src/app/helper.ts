/**
 * The tajweed checker: a small program on this computer (tools/tajweed-helper) that runs the Quran Muaalem model on
 * the graphics card. The app sends it one ayah of the reciter's audio and gets back, word by word, what was heard and
 * which rules were broken. When it isn't running, the app works without it.
 */

export const HELPER = (import.meta.env.VITE_TAJWEED_HELPER as string | undefined) ?? "http://127.0.0.1:8765";

export type IssueKind = "madd" | "ghunnah" | "qalqalah" | "heavy" | "letter" | "vowel" | "missing" | "extra" | "quality";

export interface Issue {
  kind: IssueKind;
  /** Short name, e.g. "Madd too short". */
  title: string;
  /** What happened and how to fix it, in plain words. */
  detail: string;
  /** 1 small, 2 clear, 3 serious. */
  severity: 1 | 2 | 3;
}

export interface WordCheck {
  /** 0-based word in the ayah (display words). */
  index: number;
  /** What should be said and what was heard, in the model's phonetic script. */
  ref: string;
  heard: string;
  issues: Issue[];
}

export interface AyahCheck {
  surah: number;
  ayah: number;
  words: WordCheck[];
  /** 0-100: share of sounds said right. */
  score: number;
  /** Seconds the check took. */
  took: number;
}

export type HelperState = "unknown" | "on" | "off" | "loading";
let state: HelperState = "unknown";
const listeners = new Set<(s: HelperState) => void>();
export const helperState = () => state;
export function onHelperState(fn: (s: HelperState) => void) { listeners.add(fn); fn(state); return () => listeners.delete(fn); }
function set(s: HelperState) { if (s !== state) { state = s; listeners.forEach((f) => f(s)); } }

/** Asks whether the checker is running. Polls quietly in the background. */
export async function ping(): Promise<HelperState> {
  try {
    const r = await fetch(`${HELPER}/health`, { signal: AbortSignal.timeout(2500) });
    const j = (await r.json()) as { ready: boolean };
    set(j.ready ? "on" : "loading");
  } catch {
    set("off");
  }
  return state;
}
let timer = 0;
export function watchHelper() {
  if (timer) return;
  const tick = async () => { const s = await ping(); timer = window.setTimeout(tick, s === "on" ? 20000 : 5000); };
  void tick();
}

/** Checks one ayah. `pcm16k`: mono 16 kHz audio of the reciter saying it. */
export async function checkAyah(surah: number, ayah: number, pcm16k: Float32Array): Promise<AyahCheck> {
  const t0 = performance.now();
  const r = await fetch(`${HELPER}/check?surah=${surah}&ayah=${ayah}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: pcm16k.buffer.slice(pcm16k.byteOffset, pcm16k.byteOffset + pcm16k.byteLength) as ArrayBuffer,
  });
  if (!r.ok) throw new Error(`tajweed checker: ${r.status} ${await r.text()}`);
  const j = (await r.json()) as Omit<AyahCheck, "took">;
  return { ...j, took: (performance.now() - t0) / 1000 };
}

/** Colour and plain-English label for each kind of issue (matches the tajweed colours where there is one). */
export const KIND: Record<IssueKind, { label: string; color: string; learn?: string }> = {
  madd: { label: "Madd (length)", color: "#c0392b", learn: "madd-tabii" },
  ghunnah: { label: "Ghunnah (nasal hum)", color: "#1e8449", learn: "ghunnah" },
  qalqalah: { label: "Qalqalah (echo)", color: "#2471a3", learn: "qalqalah-sughra" },
  heavy: { label: "Heavy / light letter", color: "#7d3c98", learn: "allah-heavy" },
  letter: { label: "Wrong letter sound", color: "#b9770e" },
  vowel: { label: "Wrong vowel", color: "#b9770e" },
  missing: { label: "Missed sound", color: "#d6453a" },
  extra: { label: "Added sound", color: "#d6453a" },
  quality: { label: "Letter quality", color: "#7f8c8d" },
};
