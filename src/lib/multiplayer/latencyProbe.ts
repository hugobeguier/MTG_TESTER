// Friend-latency probe: records where the time goes between a click on a friend's table and the table showing the host's answer (stage math: latency.ts).
// OFF by default (every call is one cheap flag check). Turn it on in the browser you want to measure with ANY of:
//   localStorage.setItem("mtg-mp-timing", "1") then reload   |   add ?mptiming=1 to the page URL   |   window.__mpTiming = true (the old host-only flag)
// It prints one line per finished intent and exposes window.__mpTimings ({ guest, host, summary(), table() }). See "How to measure friend latency" in README.md.
import { guestStages, hostStages, summarizeStages, type GuestMarks, type GuestStages, type HostMarks, type HostStages } from "./latency";

const MAX_ROWS = 200;
const GUEST_KEYS: Array<keyof GuestStages & string> = ["queueMs", "postMs", "hostLoopMs", "renderMs", "totalMs"];
const HOST_KEYS: Array<keyof HostStages & string> = ["applyMs", "debounceMs", "buildMs", "stringifyMs", "publishMs", "hostTotalMs"];

export type GuestRow = { seq: number; name: string } & GuestStages;
export type HostRow = { seq: number; slot: string; name: string; bytes?: number } & HostStages;

let storedFlag: boolean | undefined;
/** Is the probe on? The window flag is read live; the storage / URL flags once per page load. */
export function timingEnabled(): boolean {
  if (typeof window === "undefined") return false;
  if ((window as unknown as { __mpTiming?: boolean }).__mpTiming === true) return true;
  if (storedFlag === undefined) {
    let on = false;
    try { on = new URLSearchParams(window.location.search).get("mptiming") === "1"; } catch { /* no URL */ }
    try { on = on || window.localStorage.getItem("mtg-mp-timing") === "1"; } catch { /* storage blocked */ }
    storedFlag = on;
  }
  return storedFlag;
}

export interface ProbeOptions { now?: () => number; enabled?: () => boolean; log?: (line: string) => void }

const fmt = (label: string, v: number | undefined) => (v === undefined ? "" : ` ${label}=${Math.round(v)}`);

export class LatencyProbe {
  private readonly now: () => number;
  private readonly on: () => boolean;
  private readonly log: (line: string) => void;
  private guestOpen = new Map<number, GuestMarks>();
  private hostOpen = new Map<string, HostMarks>(); // key slot|seq
  readonly guest: GuestRow[] = [];
  readonly host: HostRow[] = [];

  constructor(o: ProbeOptions = {}) {
    this.now = o.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
    this.on = o.enabled ?? timingEnabled;
    this.log = o.log ?? ((line) => console.info(line));
  }

  get enabled(): boolean { return this.on(); }

  // ---------------------------------------------------------------- guest side
  /** the friend clicked: the intent was handed to the send chain */
  guestClick(seq: number, name: string): void {
    if (!this.on()) return;
    this.guestOpen.set(seq, { seq, name, t0: this.now() });
    if (this.guestOpen.size > MAX_ROWS) this.guestOpen.delete(this.guestOpen.keys().next().value as number);
    this.expose();
  }
  /** the (first) POST for this intent left the browser (after waiting behind earlier intents) */
  guestSent(seq: number): void { const m = this.on() ? this.guestOpen.get(seq) : undefined; if (m && m.t1 === undefined) m.t1 = this.now(); }
  /** the relay answered the POST */
  guestPosted(seq: number): void { const m = this.on() ? this.guestOpen.get(seq) : undefined; if (m) m.t2 = this.now(); }
  /** a snapshot whose ack is `ackSeq` arrived: every open intent up to it was answered by the host */
  guestSnapshot(ackSeq: number | undefined): void {
    if (!this.on() || ackSeq === undefined) return;
    const t = this.now();
    for (const m of this.guestOpen.values()) if (m.seq <= ackSeq && m.t3 === undefined) m.t3 = t;
  }
  /** the table finished rendering a snapshot with this ack (call after the browser painted: requestAnimationFrame) */
  guestRendered(ackSeq: number | undefined): void {
    if (!this.on() || ackSeq === undefined) return;
    const t = this.now();
    for (const m of [...this.guestOpen.values()]) {
      if (m.seq > ackSeq || m.t3 === undefined) continue;
      m.t4 = t;
      this.guestOpen.delete(m.seq);
      const row: GuestRow = { seq: m.seq, name: m.name, ...guestStages(m) };
      this.guest.push(row);
      if (this.guest.length > MAX_ROWS) this.guest.shift();
      this.log(`[mp-guest] #${row.seq} ${row.name}: total=${Math.round(row.totalMs ?? 0)} ms |${fmt("queue", row.queueMs)}${fmt("post", row.postMs)}${fmt("hostLoop", row.hostLoopMs)}${fmt("render", row.renderMs)}`);
    }
  }

  // ---------------------------------------------------------------- host side
  hostArrived(seq: number, slot: string, name: string): void {
    if (!this.on()) return;
    this.hostOpen.set(`${slot}|${seq}`, { seq, slot, name, arrivedAt: this.now() });
    if (this.hostOpen.size > MAX_ROWS) this.hostOpen.delete(this.hostOpen.keys().next().value as string);
    this.expose();
  }
  hostHandled(seq: number, slot: string): void { const m = this.on() ? this.hostOpen.get(`${slot}|${seq}`) : undefined; if (m) m.handledAt = this.now(); }
  /** a snapshot for `slot` carrying ack `ackSeq` was built (snapshotFor + JSON.stringify took these times) */
  hostBuilt(slot: string, ackSeq: number | undefined, b: { startAt: number; buildMs: number; stringifyMs: number }): void {
    if (!this.on() || ackSeq === undefined) return;
    for (const m of this.hostOpen.values()) if (m.slot === slot && m.seq <= ackSeq && m.handledAt !== undefined && m.buildStartAt === undefined) { m.buildStartAt = b.startAt; m.buildMs = b.buildMs; m.stringifyMs = b.stringifyMs; }
  }
  /** the POST /publish of that snapshot finished */
  hostPublished(slot: string, ackSeq: number | undefined, p: { startAt: number; doneAt: number; bytes: number }): void {
    if (!this.on() || ackSeq === undefined) return;
    for (const m of [...this.hostOpen.values()]) {
      if (m.slot !== slot || m.seq > ackSeq || m.buildStartAt === undefined) continue;
      m.postStartAt = p.startAt; m.postDoneAt = p.doneAt; m.bytes = p.bytes;
      this.hostOpen.delete(`${m.slot}|${m.seq}`);
      const row: HostRow = { seq: m.seq, slot: m.slot, name: m.name, ...(m.bytes !== undefined ? { bytes: m.bytes } : {}), ...hostStages(m) };
      this.host.push(row);
      if (this.host.length > MAX_ROWS) this.host.shift();
      this.log(`[mp-host] #${row.seq} ${row.name}: total=${Math.round(row.hostTotalMs ?? 0)} ms |${fmt("apply", row.applyMs)}${fmt("debounce", row.debounceMs)}${fmt("build", row.buildMs)}${fmt("stringify", row.stringifyMs)}${fmt("publish", row.publishMs)} (${row.bytes ?? "?"} bytes)`);
    }
  }
  // ---------------------------------------------------------------- render side
  readonly rebuildMs: number[] = [];
  private rebuildStamps: number[] = [];
  /** the 3D table rebuilt its scene (rebuildDynamicScene took `ms`): feeds __mpTimings.render.sceneRebuildMs and rebuildsPerSecond */
  sceneRebuilt(ms: number): void {
    if (!this.on()) return;
    const t = this.now();
    this.rebuildMs.push(ms);
    if (this.rebuildMs.length > MAX_ROWS) this.rebuildMs.shift();
    this.rebuildStamps.push(t);
    while (this.rebuildStamps.length && t - this.rebuildStamps[0] > 1000) this.rebuildStamps.shift();
    this.expose();
  }
  renderStats(): { sceneRebuildMs: ReturnType<typeof summarizeStages>; rebuildsPerSecond: number; rebuilds: number } {
    const t = this.now();
    return { sceneRebuildMs: summarizeStages(this.rebuildMs.map((v) => ({ sceneRebuildMs: v })), ["sceneRebuildMs"]), rebuildsPerSecond: this.rebuildStamps.filter((x) => t - x <= 1000).length, rebuilds: this.rebuildMs.length };
  }
  /** a clock read for callers that time a step themselves */
  stamp(): number { return this.now(); }

  summary(): { guest: ReturnType<typeof summarizeStages>; host: ReturnType<typeof summarizeStages> } {
    return { guest: summarizeStages(this.guest, GUEST_KEYS), host: summarizeStages(this.host, HOST_KEYS) };
  }
  /** console tables: the last rows and the median / p95 / max of each stage */
  table(): void {
    if (this.guest.length) { console.table(this.guest.slice(-30)); console.table(this.summary().guest); }
    if (this.host.length) { console.table(this.host.slice(-30)); console.table(this.summary().host); }
    if (!this.guest.length && !this.host.length) console.info("[mp-timing] no finished intents yet");
  }
  private exposed = false;
  private expose(): void {
    if (this.exposed || typeof window === "undefined") return;
    this.exposed = true;
    (window as unknown as { __mpTimings?: unknown }).__mpTimings = { guest: this.guest, host: this.host, summary: () => this.summary(), render: () => this.renderStats(), table: () => this.table() };
  }
}

/** The page-wide probe (the guest hook, the table and the host hook all feed this one). */
export const latencyProbe = new LatencyProbe();
