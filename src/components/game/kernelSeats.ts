// KernelSeatGroup: one kernel game with several human seats (the host's + friends'), run in the HOST's browser (host-authoritative, like the legacy multiplayer).
//   - the host keeps its KernelGameController (it also drives the AI seats); every friend seat gets its own headless controller bound to that seat on the SAME
//     KernelSession. A friend's controller holds everything a table needs for that seat (stops / yield, payment, picks, declarations) so the friend's browser only
//     renders KernelSeatUi (kernelTableSource.ts) and sends named intents (lib/multiplayer/kernelIntentSpecs.ts). Controllers refresh each other (link).
//   - snapshotFor(slot): the per-guest KernelSeatSnapshot (bridge.view(seat) + seat ui + ack + timer); a spectator gets bridge.view(SPECTATOR) only.
//   - handleIntent(slot, ...): validates, forces the acting seat to the slot's seat, runs it on that seat's controller, records the ack.
//   - tick(now) / startDrivers(): the friend seats' own automatic passes (their own stop settings, never the host's), the decision timer (decisionTimer.ts)
//     and disconnected friends (their seat waits; the timer still runs).
import type { KernelSession } from "@/kernel/integration/kernelSession";
import { SPECTATOR } from "@/kernel/integration/kernelSession";
import { stackLogWire } from "@/kernel/integration/stackLog";
import { KernelMultiplayerBridge } from "@/kernel/integration/kernelMultiplayer";
import { BUILD_ID } from "@/lib/buildInfo";
import { DEFAULT_STOP_SETTINGS } from "@/lib/priorityStops";
import { KERNEL_SNAPSHOT_VERSION, type KernelSeatSnapshot } from "@/lib/multiplayer/kernelSnapshot";
import { checkKernelIntent } from "@/lib/multiplayer/kernelIntentSpecs";
import { stepTimer, timerExpired, timerWire, type TimerModel, type WaitInfo } from "@/lib/multiplayer/decisionTimer";
import type { VisibleCard } from "@/lib/types";
import { DEBUG_ACTION_PREFIX } from "./kernelDebug";
import { KernelGameController, type ControllerOptions } from "./kernelController";
import { buildSeatUi } from "./kernelTableSource";

export interface RemoteSeatSpec { seatId: string; slot: string }
export type IntentOutcome = { ok: true } | { ok: false; reason: string };

export class KernelSeatGroup {
  readonly host: KernelGameController;
  readonly bridge: KernelMultiplayerBridge;
  private readonly seats = new Map<string, KernelGameController>();
  private readonly slotSeat = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private readonly acks = new Map<string, { seq: number; error?: string }>();
  private connected: ReadonlySet<string> | undefined;
  private timer: TimerModel | undefined;
  private readonly now: () => number;

  constructor(readonly ks: KernelSession, o: { hostSeat: string; remote: RemoteSeatSpec[]; base: Omit<ControllerOptions, "human">; now?: () => number }) {
    this.now = o.now ?? (() => Date.now());
    this.bridge = new KernelMultiplayerBridge(ks);
    const remoteIds = o.remote.map((r) => r.seatId);
    const positions = new Map<string, { x: number; z: number; seatId: string }>(); // dragged battlefield positions, one store for every seat's controller
    const everyone = (): KernelGameController[] => [this.host, ...this.seats.values()];
    const link = (from: KernelGameController): void => {
      for (const c of everyone()) if (c !== from) c.externalChange();
      this.notify();
    };
    const othersAhead = (self: () => KernelGameController | undefined) => (): boolean => everyone().some((c) => c !== self() && c.wouldStopAhead());
    this.host = new KernelGameController(ks, { ...o.base, human: o.hostSeat, remoteSeats: remoteIds, link, positions, othersAhead: othersAhead(() => this.host) });
    for (const r of o.remote) {
      this.slotSeat.set(r.slot, r.seatId);
      // a friend uses THEIR OWN stop settings (the defaults, never the host's) and nothing saves them
      const c: KernelGameController = new KernelGameController(ks, { ...o.base, human: r.seatId, stops: { ...DEFAULT_STOP_SETTINGS, fullControl: false }, saveStops: undefined, selfOnly: true, link, positions, othersAhead: othersAhead(() => c) });
      this.seats.set(r.seatId, c);
    }
  }

  /** the friend seats' controllers (tests and the driver hook read them) */
  controllers(): KernelGameController[] { return [...this.seats.values()]; }
  controllerOfSeat(seatId: string): KernelGameController | undefined { return seatId === this.host.human ? this.host : this.seats.get(seatId); }
  seatOfSlot(slot: string): string | undefined { return this.slotSeat.get(slot); }

  /** any change of the shared game or of a seat's own table state (publish on it) */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    const subs = [this.host, ...this.seats.values()].map((c) => c.subscribe(fn));
    return () => { this.listeners.delete(fn); for (const u of subs) u(); };
  }
  private notify(): void { for (const l of [...this.listeners]) { try { l(); } catch { /* a broken subscriber must not break the game */ } } }

  /** which guest slots are connected right now: a seat whose friend is gone stops auto-passing and waits (the timer still applies) */
  setConnectedSlots(slots: Iterable<string>): void {
    this.connected = new Set(slots);
    for (const [slot, seat] of this.slotSeat) this.seats.get(seat)?.setPaused(!this.connected.has(slot));
    this.notify();
  }
  absentNames(): string[] {
    if (!this.connected) return [];
    const names = new Map(this.ks.state.players.map((p) => [p.id, p.name]));
    return [...this.slotSeat].filter(([slot, seat]) => !this.connected!.has(slot) && !this.ks.state.players.find((p) => p.id === seat)?.hasLost).map(([, seat]) => names.get(seat) ?? seat);
  }

  // ------------------------------------------------------------------ publishing

  /** the public countdown (undefined when nobody is waited for) */
  timerWire(now = this.now()) { return timerWire(this.timer, now); }
  /** the seats with a clock plate on the board: the host's seat and every friend's (AI seats have none) */
  timerSeats(): string[] { return [this.host.human, ...this.seats.keys()]; }
  /** changes whenever the timer starts, restarts or is extended (the publish gate fingerprints it instead of the ticking remaining time) */
  timerKey(): string { return this.timer ? `${this.timer.wait.seat}|${this.timer.wait.id}|${this.timer.deadline}` : ""; }

  snapshotFor(slot: string): Omit<KernelSeatSnapshot, "rev"> {
    const seat = this.slotSeat.get(slot);
    const c = seat ? this.seats.get(seat) : undefined;
    const timer = this.timerWire();
    const absent = this.absentNames();
    const stackLog = stackLogWire(this.ks.stackLog(seat && c ? seat : SPECTATOR)); // that seat's own (event-filtered) log, never the host's
    const common = { v: KERNEL_SNAPSHOT_VERSION, engine: "kernel-mp" as const, hostBuild: BUILD_ID, stackLog, timerSeats: this.timerSeats(), ...(timer ? { timer } : {}), ...(absent.length ? { absent } : {}) };
    if (!c || !seat) {
      const view = this.bridge.view(SPECTATOR);
      const session = this.host.withPositions(view.table.session); // spectators see the same dragged positions
      return { ...common, view: session === view.table.session ? view : { ...view, table: { ...view.table, session } } };
    }
    const ack = this.acks.get(slot);
    return { ...common, view: this.bridge.view(seat, { table: c.table(), legal: c.legalNow() }), ui: buildSeatUi(c, { thinking: this.host.thinkingSeat() }), ...(ack ? { ack } : {}) };
  }

  // ------------------------------------------------------------------ intents

  /** Run one friend intent as the seat of `slot`. Never throws; the outcome is recorded as that guest's ack. */
  handleIntent(slot: string, name: string, args: unknown, clientSeq: number): IntentOutcome {
    const out = this.run(slot, name, args);
    this.acks.set(slot, { seq: clientSeq, ...(out.ok ? {} : { error: out.reason }) });
    this.notify();
    return out;
  }

  private run(slot: string, name: string, rawArgs: unknown): IntentOutcome {
    const seat = this.slotSeat.get(slot);
    const c = seat ? this.seats.get(seat) : undefined;
    if (!seat || !c) return { ok: false, reason: "this guest holds no seat" };
    if (this.ks.state.gameOver) return { ok: false, reason: "the game is over" };
    const checked = checkKernelIntent(name, rawArgs, seat);
    if (!checked.ok) return checked;
    const a = checked.args;
    try {
      switch (name) {
        case "legalAction": {
          const id = String(a[0]);
          if (id.startsWith(DEBUG_ACTION_PREFIX)) return { ok: false, reason: "debug actions are for the host only" };
          return c.doOption(id) ? { ok: true } : { ok: false, reason: "that action is no longer legal" };
        }
        case "answerDecision": {
          const d = c.table().decision;
          if (!d || d.id !== a[0]) return { ok: false, reason: "that decision is no longer waiting for you" };
          return c.answer(String(a[0]), a[1] as never) ? { ok: true } : { ok: false, reason: "that choice was refused" };
        }
        case "pickToggleCard": c.boardPick()?.onToggleCard(String(a[0])); return { ok: true };
        case "pickToggleSeat": c.boardPick()?.onToggleSeat(String(a[0])); return { ok: true };
        case "pickConfirm": c.boardPick()?.onConfirm(); return { ok: true };
        case "pickCancel": c.boardPick()?.onCancel?.(); return { ok: true };
        case "pickList": c.boardPick()?.onList?.(); return { ok: true };
        case "showList": c.showList(String(a[0]), a[1] === true); return { ok: true };
        case "setStackChosen": c.setStackChosen(a[0] as number | undefined); return { ok: true };
        case "onSelectHandCard": c.selectHandCard({ id: String(a[0]) } as VisibleCard); return { ok: true };
        case "onInspectCard": { const card = c.findCard(String(a[0])); if (!card) return { ok: false, reason: "that card is not visible to you" }; c.inspectCard(card); return { ok: true }; }
        default: {
          const fn = c.tableProps()[name];
          if (typeof fn !== "function") return { ok: false, reason: `unknown intent ${name}` };
          (fn as (...x: unknown[]) => unknown)(...a);
          return { ok: true };
        }
      }
    } catch {
      return { ok: false, reason: `${name} failed on the host` };
    }
  }

  // ------------------------------------------------------------------ the decision timer + friend drivers

  private waitInfo(): WaitInfo | undefined {
    const s = this.ks.state;
    const actor = s.gameOver ? undefined : this.ks.actor;
    // every human seat of a multiplayer game has a timer, the host's included (a group always has a friend seat); AI seats have none
    const c = actor ? this.controllerOfSeat(actor) : undefined;
    if (!actor || !c || this.seats.size === 0 || c.needsStep()) return undefined; // a seat whose controller is about to auto-pass (or is pacing) is not "thinking"
    if (s.pending) return { seat: actor, kind: "decision", id: c.table().decision?.id ?? `pending-${this.ks.version}`, stackSize: s.stack.length };
    if (s.combat?.expect) return { seat: actor, kind: "declaration", id: `${s.turn.number}:${String(s.turn.phase)}:${s.combat.expect.kind}`, stackSize: s.stack.length };
    return { seat: actor, kind: "priority", id: `${s.turn.number}:${String(s.turn.phase)}:${s.stack.length ? "stack" : "empty"}`, stackSize: s.stack.length };
  }

  /** advance the timer one tick: start / extend / clear it, and when it ran out make the waiting seat's default move. Returns true when it moved the game. */
  tick(now = this.now()): boolean {
    const before = this.timerKey();
    let model = stepTimer(this.timer, this.waitInfo(), now);
    let moved = false;
    if (model && timerExpired(model, now)) {
      moved = this.controllerOfSeat(model.wait.seat)?.autoAdvance() ?? false;
      model = stepTimer(undefined, this.waitInfo(), now); // the next wait (even if the move was refused) starts a fresh clock
    }
    this.timer = model;
    if (this.timerKey() !== before) this.notify();
    return moved;
  }

  /** start the friend seats' drivers and the 1 s timer loop; returns the stop function (the host table mounts it) */
  startDrivers(timers: { setT: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>; clearT: (h: ReturnType<typeof setTimeout>) => void } = { setT: (fn, ms) => setTimeout(fn, ms), clearT: (h) => clearTimeout(h) }): () => void {
    const stops = [...this.seats.values()].map((c) => c.startDriver(timers.setT, timers.clearT));
    // the 1 s loop is a chain of timeouts on the given timers (the host passes background-safe ones: a hidden tab must not slow the decision timer)
    let stopped = false; let id: ReturnType<typeof setTimeout> | undefined;
    const loop = (): void => { if (stopped) return; this.tick(); id = timers.setT(loop, 1000); };
    const unsub = this.subscribe(() => { this.tick(); });
    loop();
    return () => { stopped = true; if (id !== undefined) timers.clearT(id); unsub(); for (const s of stops) s(); };
  }
}
