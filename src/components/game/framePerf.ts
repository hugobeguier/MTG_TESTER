// Adaptive render quality for weak machines. A rolling average of frame times decides whether the 3D canvas drops its pixel ratio.
// Preference (localStorage "mtg-perf-mode"): "auto" (default: switch on when the average frame exceeds ~40 ms and stay on: lower quality makes frames fast, so switching back would oscillate), "on", "off".
export type PerfPref = "auto" | "on" | "off";
export const PERF_STORAGE_KEY = "mtg-perf-mode";
export const PERF_SLOW_MS = 40;
const WINDOW = 30;

export function readPerfPref(): PerfPref {
  try { const v = window.localStorage.getItem(PERF_STORAGE_KEY); return v === "on" || v === "off" ? v : "auto"; } catch { return "auto"; }
}
export function writePerfPref(pref: PerfPref): void { try { window.localStorage.setItem(PERF_STORAGE_KEY, pref); } catch { /* not persisted */ } }
export const nextPerfPref = (pref: PerfPref): PerfPref => (pref === "auto" ? "on" : pref === "on" ? "off" : "auto");

/** The pixel ratio to render at: full quality capped at 1.5 (2 used to be allowed), or 1 in performance mode. */
export const pixelRatioFor = (devicePixelRatio: number, low: boolean): number => (low ? 1 : Math.min(devicePixelRatio || 1, 1.5));

export class FramePerf {
  private times: number[] = [];
  private lowAuto = false;
  constructor(private pref: PerfPref = "auto") {}
  setPref(pref: PerfPref): void { this.pref = pref; if (pref !== "auto") this.lowAuto = false; }
  get low(): boolean { return this.pref === "on" || (this.pref === "auto" && this.lowAuto); }
  /** feed one frame's duration (ms); returns true when `low` flipped */
  frame(ms: number): boolean {
    if (ms > 1000) return false; // a hidden tab / breakpoint, not a slow frame
    this.times.push(ms);
    if (this.times.length < WINDOW) return false;
    if (this.times.length > WINDOW) this.times.shift();
    if (this.pref !== "auto") return false;
    const avg = this.times.reduce((a, b) => a + b, 0) / this.times.length;
    const before = this.low;
    if (!this.lowAuto && avg > PERF_SLOW_MS) { this.lowAuto = true; this.times = []; }
    return before !== this.low;
  }
}
