import { HOP, type Comparison } from "../lib/contour";
import type { Voice } from "./audio";

/** Draws the imam's pitch line, yours lined up against it, and his long notes (red where you missed them). */
export function drawMelody(canvas: HTMLCanvasElement, imam: Voice | null, you: Voice | null, cmp: Comparison | null, playhead?: number) {
  const r = canvas.getBoundingClientRect();
  const W = r.width, H = r.height;
  if (!W) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!imam) return;
  const n = imam.cents.length;
  const dur = n * HOP;
  const left = 6, right = 6, top = 12, bottom = 18;
  const vals = Array.from(imam.cents).filter((c) => !Number.isNaN(c)).sort((a, b) => a - b);
  if (!vals.length) return;
  const lo = Math.min(-200, vals[Math.floor(vals.length * 0.01)] - 150), hi = Math.max(900, vals[Math.floor(vals.length * 0.99)] + 200);
  const x = (t: number) => left + (t / dur) * (W - left - right);
  const y = (c: number) => top + (1 - (c - lo) / (hi - lo)) * (H - top - bottom);
  ctx.strokeStyle = "rgb(27 41 224 / 0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(left, y(0)); ctx.lineTo(W - right, y(0)); ctx.stroke();
  const bad = new Map(cmp?.holds.map((h) => [h.ref.start, h.ratio < 0.7 || h.ratio > 1.5 || Math.abs(h.pitchOff) > 120]));
  for (const h of imam.holds) {
    const b = bad.get(h.start);
    ctx.fillStyle = b ? "rgb(214 69 58 / 0.16)" : b === false ? "rgb(29 154 85 / 0.13)" : "rgb(217 138 28 / 0.15)";
    ctx.fillRect(x(h.start), top, x(h.end) - x(h.start), H - top - bottom);
  }
  ctx.fillStyle = "#6b6c74";
  ctx.font = "600 10px system-ui, sans-serif";
  const every = dur > 30 ? 10 : dur > 10 ? 5 : 1;
  for (let s = 0; s <= dur; s += every) ctx.fillText(`${s}s`, x(s) + 2, H - 4);
  const line = (cs: (k: number) => number, colour: string, width: number) => {
    ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.beginPath();
    let pen = false;
    for (let k = 0; k < n; k++) {
      const c = cs(k);
      if (Number.isNaN(c)) { pen = false; continue; }
      if (pen) ctx.lineTo(x(k * HOP), y(c)); else ctx.moveTo(x(k * HOP), y(c));
      pen = true;
    }
    ctx.stroke();
  };
  line((k) => imam.cents[k], "rgb(23 24 29 / 0.5)", 3.5);
  if (cmp && you) line((k) => you.cents[cmp.map[k]], "#1b29e0", 2.2);
  if (playhead !== undefined && playhead >= 0 && playhead <= dur) {
    ctx.strokeStyle = "#17181d"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x(playhead), top); ctx.lineTo(x(playhead), H - bottom); ctx.stroke();
  }
}

/** Plain tips from a comparison, worst first. */
export function melodyTips(c: Comparison): string[] {
  const tips: { sev: number; text: string }[] = [];
  const s = (v: number) => `${v.toFixed(1)} s`;
  c.holds.forEach((h, i) => {
    const refDur = h.ref.end - h.ref.start;
    if (h.user.voiced < 0.1) tips.push({ sev: 3, text: `Long note ${i + 1}: he holds it ${s(refDur)}, I didn't hear you hold it. It's usually a madd: count it out.` });
    else if (h.ratio < 0.7) tips.push({ sev: 2, text: `Long note ${i + 1}: you held it ${s(h.user.voiced)}, he holds ${s(refDur)}. Hold it longer.` });
    else if (h.ratio > 1.5) tips.push({ sev: 1, text: `Long note ${i + 1}: you held it longer than him (${s(h.user.voiced)} vs ${s(refDur)}).` });
    if (!Number.isNaN(h.pitchOff) && Math.abs(h.pitchOff) > 120)
      tips.push({ sev: Math.min(2, Math.abs(h.pitchOff) / 200), text: `Long note ${i + 1}: you were ${h.pitchOff < 0 ? "lower" : "higher"} than him. ${h.pitchOff < 0 ? "Lift it up" : "Bring it down"}: hum his note first.` });
  });
  if (c.pace < 0.8) tips.push({ sev: 1.5, text: "You went faster than him. Slow down and give the long notes room." });
  if (c.melody < 50) tips.push({ sev: 1.2, text: "Your melody only loosely follows his. Listen again and hum along before reciting." });
  return tips.sort((a, b) => b.sev - a.sev).map((t) => t.text);
}
