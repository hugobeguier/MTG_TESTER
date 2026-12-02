// A friend's side of a kernel multiplayer game: the KernelTableSource (kernelTableSource.ts) behind their table. It holds the latest KernelSeatSnapshot the host
// published and answers every question the table asks from that plain data; every click becomes a named intent for the host (lib/multiplayer/kernelIntentSpecs.ts),
// which runs it on this seat's controller and publishes the next snapshot. A spectator gets the same object with a send that does nothing.
// Selection / inspection are shown at once (a local overlay) and cleared by the next snapshot, which carries the host's authoritative value.
import type { KernelBoardPick, StackFeedEntry } from "@/components/ThreeGameTable";
import { DEFAULT_STOP_SETTINGS, type PriorityStopSettings } from "@/lib/priorityStops";
import { KERNEL_INTENT_NAMES, kernelIntentArity } from "@/lib/multiplayer/kernelIntentSpecs";
import type { KernelSeatSnapshot } from "@/lib/multiplayer/kernelSnapshot";
import { relabelForGuest } from "@/lib/multiplayer/view";
import { shareSessionSeats } from "@/lib/structuralShare";
import { applyDragOverlay, DRAG_OVERLAY_TTL_MS, pruneDragOverlay, recordDrag, samePos, type DragOverlay } from "@/lib/multiplayer/dragOverlay";
import type { Choice } from "@/kernel/engine/types";
import { STOP_INTENTS } from "@/lib/multiplayer/optimisticTable";
import { OptimisticLayer } from "./remoteKernelOptimistic";
import { canConfirm, confirmLabel, selectionHint } from "./kernelDecisionView";
import type { TableState } from "@/kernel/integration/tableState";
import type { VisibleCard } from "@/lib/types";
import type { CardAction, KernelTableSource } from "./kernelTableSource";
import type { PriorityExplain } from "./priorityExplain";

/** may return a Promise resolving to an error text when the intent could not be delivered to the host; the table toasts it instead of swallowing the click */
export type KernelIntentSend = (name: string, args: unknown[]) => unknown;

/** Every snapshot arrives as freshly parsed JSON, so every card is a new object. Reuse the previous snapshot's seats / cards that did not change (structuralShare.ts): the table's memoised parts and render keys then see the same references. */
export function shareSnapshot(prev: KernelSeatSnapshot, next: KernelSeatSnapshot): KernelSeatSnapshot {
  try {
    const before = next.view.table.session;
    const session = shareSessionSeats(prev.view.table.session, before);
    if (session === before) return next;
    return { ...next, view: { ...next.view, table: { ...next.view.table, session } } };
  } catch { return next; }
}

const idOf = (value: unknown): unknown => (typeof value === "object" && value !== null ? (value as { id?: unknown }).id : value);

export class RemoteKernelSource implements KernelTableSource {
  private snap: KernelSeatSnapshot;
  private ver = 0;
  private listeners = new Set<() => void>();
  private overlay: { selected?: { v: string | undefined }; inspected?: { v: VisibleCard | undefined } } = {};
  private props?: Record<string, unknown>;
  readonly pacing = undefined;

  /** `lastSeq`: the clientSeq of the intent `send` was just called with (read synchronously after the call); lets a dropped card's overlay end when the host answered that drop */
  constructor(snapshot: KernelSeatSnapshot, private send: KernelIntentSend, private lastSeq?: () => number) { this.snap = snapshot; }

  // Optimistic card drag (lib/multiplayer/dragOverlay.ts): while the friend drags one of their permanents, and until the host's snapshot shows it there, the table
  // shows the card at the local position. Only the DROP is sent (one intent), never every mouse move.
  private drag: DragOverlay = {};
  private dragTimer?: ReturnType<typeof setTimeout>;
  private armDragTimer(): void {
    if (this.dragTimer) clearTimeout(this.dragTimer);
    this.dragTimer = Object.keys(this.drag).length ? setTimeout(() => { this.dragTimer = undefined; this.pruneDrag(); this.touch(); }, DRAG_OVERLAY_TTL_MS + 50) : undefined;
  }
  private pruneDrag(): void {
    if (!Object.keys(this.drag).length) return;
    this.drag = pruneDragOverlay(this.drag, this.snap.view.table.session, this.human, this.snap.ack?.seq, Date.now());
    this.armDragTimer();
  }
  private moveCard(seatId: unknown, cardId: unknown, position: unknown, phase: unknown): void {
    const pos = position as { x?: unknown; z?: unknown } | undefined;
    if (this.spectator || seatId !== this.human || typeof cardId !== "string" || typeof pos?.x !== "number" || typeof pos?.z !== "number") return;
    const p = { x: pos.x, z: pos.z };
    if (phase !== "drop") { // dragging: local only
      if (samePos(this.drag[cardId]?.pos, p)) return;
      this.drag = recordDrag(this.drag, cardId, p, false, Date.now());
      this.touch();
      return;
    }
    this.drag = recordDrag(this.drag, cardId, p, true, Date.now());
    this.armDragTimer();
    this.emit("onMoveBattlefieldCard", [seatId, cardId, p]);
    const seq = this.lastSeq?.();
    if (seq !== undefined && this.drag[cardId]?.dropped && samePos(this.drag[cardId].pos, p) && this.drag[cardId].seq === undefined) this.drag = { ...this.drag, [cardId]: { ...this.drag[cardId], seq } }; // (a host that answered synchronously already released it)
    this.touch();
  }

  // Local-first taps / attacker + blocker picks / stack counter / stop toggles (remoteKernelOptimistic.ts): shown at once, ended by the host's answer, snap back on refusal.
  private opt = new OptimisticLayer();
  private optTimer?: ReturnType<typeof setTimeout>;
  private armOpt(): void {
    if (this.optTimer) clearTimeout(this.optTimer);
    const ms = this.opt.nextExpiryMs(Date.now());
    this.optTimer = ms === undefined ? undefined : setTimeout(() => { this.optTimer = undefined; this.opt.prune(this.snap, this.human, Date.now()); this.armOpt(); this.touch(); }, ms);
  }
  /** show the click locally (`show`), send it as usual, then tie what was shown to the clientSeq it was sent with */
  private local(show: () => boolean, name: string, args: unknown[]): void {
    let shown = false;
    try { shown = show(); } catch { shown = false; }
    try { this.emit(name, args); } finally { if (shown) { this.opt.tag(this.lastSeq?.(), this.snap.ack?.seq); this.armOpt(); } else this.opt.discardFresh(); }
    this.touch();
  }

  /** the host published a newer snapshot (or the sender changed): show it */
  apply(snapshot: KernelSeatSnapshot): void {
    const keepPick = this.pickOverlay && (this.pickInFlight > 0 || snapshot.ack?.seq === this.pickOverlay.ackAtClick);
    this.snap = shareSnapshot(this.snap, snapshot);
    snapshot = this.snap;
    this.overlay = {};
    this.pruneDrag();
    this.opt.prune(snapshot, this.human, Date.now());
    this.armOpt();
    if (!keepPick) this.dropOverlay();
    if (this.localRefusal && snapshot.ack && snapshot.ack.seq > 0) this.localRefusal = undefined; // a newer host answer replaces a delivery failure
    this.ver++;
    for (const l of [...this.listeners]) l();
  }
  setSend(send: KernelIntentSend): void { this.send = send; }

  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = (): number => this.ver;

  private get ui() { return this.snap.ui; }
  private localRefusal?: { id: number; message: string };
  private failures = 0;
  private emit(name: string, args: unknown[], done?: () => void): void {
    if (this.spectator) { done?.(); return; }
    const failed = (why: string | undefined): void => { if (!why) return; this.localRefusal = { id: -(++this.failures), message: `Not sent to the host: ${why}` }; this.touch(); };
    try {
      const out = this.send(name, Array.from({ length: kernelIntentArity(name) }, (_, i) => args[i]));
      if (out && typeof (out as Promise<unknown>).then === "function") void (out as Promise<string | undefined>).then((why) => { done?.(); failed(why); }, () => { done?.(); failed("the connection failed"); });
      else done?.();
    } catch { done?.(); failed("the connection failed"); }
  }

  get human(): string { return this.ui?.human ?? this.snap.view.table.session.seats[0]?.id ?? ""; }
  /** a spectator is not seated: nothing they click is sent */
  get spectator(): boolean { return !this.ui; }
  get selectedCardId(): string | undefined { return this.overlay.selected ? this.overlay.selected.v : this.ui?.selectedCardId; }
  set selectedCardId(v: string | undefined) { this.overlay.selected = { v }; }
  get inspectedCard(): VisibleCard | undefined { return this.overlay.inspected ? this.overlay.inspected.v : this.ui?.inspectedCard; }
  set inspectedCard(v: VisibleCard | undefined) { this.overlay.inspected = { v }; }
  get refusal(): { id: number; message: string } | undefined { return this.localRefusal ?? (this.snap.ack?.error ? { id: this.snap.ack.seq, message: this.snap.ack.error } : this.ui?.refusal); }

  private shown?: { snap: KernelSeatSnapshot; drag: DragOverlay; optVer: number; table: TableState };
  /** the table UI treats the first human seat as "me": relabel so that is this friend's seat (a spectator watches from the first human's chair, hand hidden), as the legacy guest does */
  table = (): TableState => {
    if (this.shown?.snap === this.snap && this.shown.drag === this.drag && this.shown.optVer === this.opt.ver) return this.shown.table;
    const t = this.snap.view.table;
    const me = this.human;
    const dragged = me ? applyDragOverlay(t.session, me, this.drag) : t.session;
    const local = me && this.opt.active ? this.opt.applyTable(dragged === t.session ? t : { ...t, session: dragged }, me) : dragged === t.session ? t : { ...t, session: dragged };
    const base = local.session;
    const table = me && base.seats.some((seat) => seat.id === me) ? { ...local, session: relabelForGuest(base, me) } : local;
    this.shown = { snap: this.snap, drag: this.drag, optVer: this.opt.ver, table };
    return table;
  };
  thinkingSeat = (): string | undefined => this.ui?.thinking;
  degradedWhy = (): string | undefined => this.ui?.degraded;
  turnPhase = (): string => this.ui?.phase ?? "";
  handHints = (): { castable: string[]; reasons: Record<string, string> } => this.ui?.handHints ?? { castable: [], reasons: {} };
  paying = (): boolean => this.ui?.paying ?? false;
  stackFeed = (): StackFeedEntry[] => this.ui?.stackFeed ?? [];
  stackLogView = () => this.snap.stackLog;
  private stopsBase = () => ({ settings: this.ui?.stops ?? DEFAULT_STOP_SETTINGS, yielding: this.ui?.yielding ?? false, holdArmed: this.ui?.holdArmed ?? false });
  stops = (): PriorityStopSettings => this.opt.stopsView(this.stopsBase()).settings;
  priorityExplain = (): PriorityExplain | undefined => this.ui?.priorityExplain;
  isYielding = (): boolean => this.opt.stopsView(this.stopsBase()).yielding;
  isHoldArmed = (): boolean => this.opt.stopsView(this.stopsBase()).holdArmed;
  manaChoice = () => this.ui?.manaChoice;
  commanderCast = (): { castable: boolean; cardId?: string; reason?: string } => this.ui?.commanderCast ?? { castable: false };
  cardActions = (cardId: string): CardAction[] => this.ui?.cardActions[cardId] ?? [];
  selectedCanRespond = (): boolean => this.ui?.selectedCanRespond ?? false;
  decisionSourceArt = (): string | undefined => this.ui?.sourceArt;
  isPacing = (): boolean => false;
  skipPacing = (): void => undefined;

  // Optimistic board pick: a click shows at once (selection, "Selected n (choose k)", Confirm enabled) and is cleared when the host's snapshot that carries its answer arrives.
  // The overlay survives snapshots that were published before the host ran the click (their ack is still the one seen at click time) and times out if the host never answers.
  private pickOverlay?: { decisionKey: string; cards: string[]; seats: string[]; ackAtClick: number | undefined; timer?: ReturnType<typeof setTimeout> };
  private pickInFlight = 0;
  private dropOverlay(): void { if (this.pickOverlay?.timer) clearTimeout(this.pickOverlay.timer); this.pickOverlay = undefined; }
  private pickKey(p: { legalCardIds: string[]; legalSeatIds: string[]; title: string }): string { return `${this.snap.view.table.decision?.id ?? ""}|${p.title}|${p.legalCardIds.join(",")}|${p.legalSeatIds.join(",")}`; }

  boardPick = (): KernelBoardPick | undefined => {
    const p = this.ui?.boardPick;
    if (!p) return undefined;
    const { hasCancel, hasList, ...data } = p;
    const key = this.pickKey(p);
    const ov = this.pickOverlay?.decisionKey === key ? this.pickOverlay : undefined;
    const local = ov && data.max !== undefined && data.min !== undefined;
    const cards = local ? ov!.cards : data.selectedCardIds, seats = local ? ov!.seats : data.selectedSeatIds;
    const n = cards.length + seats.length;
    const range = { min: data.min ?? 0, max: data.max ?? 0, repeatable: false };
    const shown = local ? { selectedCardIds: cards, selectedSeatIds: seats, summary: selectionHint(range, new Array(n).fill("")), canConfirm: canConfirm(range, new Array(n).fill("")), confirmLabel: confirmLabel(range, new Array(n).fill("")) } : {};
    const toggle = (kind: "cards" | "seats", id: string, legal: string[]): void => {
      if (data.max === undefined || data.min === undefined || !legal.includes(id)) return;
      // a token STACK is one card on the table: each click adds one more member (the host knows which), so it cannot be toggled locally; wait for the host's answer
      if (kind === "cards" && this.table().session.seats.some((seat) => seat.board.battlefield.some((c) => c.id === id && (c.stackCount ?? 1) > 1))) { this.dropOverlay(); return; }
      const cur = this.pickOverlay?.decisionKey === key ? this.pickOverlay : { decisionKey: key, cards: [...data.selectedCardIds], seats: [...data.selectedSeatIds], ackAtClick: this.snap.ack?.seq };
      const all = [...cur.cards.map((c) => ["cards", c] as const), ...cur.seats.map((c) => ["seats", c] as const)];
      const has = all.some(([k, x]) => k === kind && x === id);
      let next = all;
      if (has) next = all.filter(([k, x]) => !(k === kind && x === id));
      else if (data.max === 1) next = [[kind, id]];
      else if (all.length < data.max) next = [...all, [kind, id]];
      if (cur.timer) clearTimeout(cur.timer);
      this.pickOverlay = { decisionKey: key, cards: next.filter(([k]) => k === "cards").map(([, x]) => x), seats: next.filter(([k]) => k === "seats").map(([, x]) => x), ackAtClick: cur.ackAtClick, timer: setTimeout(() => { this.dropOverlay(); this.touch(); }, 4000) };
      this.touch();
    };
    return {
      ...data, ...shown,
      onToggleCard: (cardId) => { toggle("cards", cardId, data.legalCardIds); this.emitPick("pickToggleCard", [cardId]); },
      onToggleSeat: (seatId) => { toggle("seats", seatId, data.legalSeatIds); this.emitPick("pickToggleSeat", [seatId]); },
      onConfirm: () => { if (!(local ? canConfirm(range, new Array(n).fill("")) : data.canConfirm)) return; this.emit("pickConfirm", []); }, // the button is disabled then; Enter must not send either
      ...(hasCancel ? { onCancel: () => this.emit("pickCancel", []) } : {}),
      ...(hasList ? { onList: () => this.emit("pickList", []) } : {})
    };
  };
  private emitPick(name: string, args: unknown[]): void {
    this.pickInFlight++;
    this.emit(name, args, () => { this.pickInFlight = Math.max(0, this.pickInFlight - 1); });
  }

  combatProps = (): Record<string, unknown> => {
    const combat = { ...(this.ui?.combat ?? {}) };
    const stack = combat.inspectedStack as { count: number; chosen: number | undefined } | undefined;
    if (stack) combat.inspectedStack = { ...stack, onChange: (n: number | undefined) => this.local(() => this.opt.setStackChosen(this.snap, n, Date.now()), "setStackChosen", [n]) };
    return this.opt.active ? this.opt.applyCombat(combat) : combat;
  };

  doOption = (id: string): boolean => { this.closeInspect(); this.emit("legalAction", [id]); return true; };
  answer = (decisionId: string, choice: Choice): boolean => { this.emit("answerDecision", [decisionId, choice]); return true; };
  showList = (decisionId: string, list: boolean): void => this.emit("showList", [decisionId, list]);
  closeInspect = (): void => { this.inspectedCard = undefined; this.touch(); this.emit("onCloseInspectCard", []); };
  private touch(): void { this.ver++; for (const l of [...this.listeners]) l(); }

  /** ThreeGameTable's callbacks: each `on*` name the host allows becomes "send this intent"; the rest stay inert (a spectator gets only no-ops) */
  tableProps = (): Record<string, unknown> => {
    if (this.props) return this.props;
    const props: Record<string, unknown> = { testTools: false, onDropIgnored: () => undefined };
    for (const name of KERNEL_INTENT_NAMES) {
      if (!name.startsWith("on")) continue;
      props[name] = (...args: unknown[]) => {
        if (this.spectator) return;
        if (name === "onSelectHandCard") { const id = String(idOf(args[0])); this.selectedCardId = this.selectedCardId === id ? undefined : id; this.touch(); this.emit(name, [id]); return; }
        const now = Date.now();
        if (STOP_INTENTS.has(name)) { this.local(() => this.opt.stopIntent(this.snap, name, args, now), name, args); return; }
        if (name === "onTapForMana" && args[0] === this.human) { const id = String(args[1]); this.local(() => this.opt.tapMana(this.snap, this.human, id, now), name, args); return; }
        if (name === "onToggleTapCard" && args[0] === this.human) { const id = String(args[1]); this.local(() => this.opt.tapMana(this.snap, this.human, id, now) || this.opt.untapMana(this.snap, this.human, id, now), name, args); return; }
        if (name === "onDeclareAttack") { const id = String(args[0]); this.local(() => { const ok = this.opt.attack(this.snap, this.human, id, String(args[1] ?? ""), now); if (ok) this.inspectedCard = undefined; return ok; }, name, args); return; }
        if (name === "onToggleBlocker") { const id = String(args[0]); this.local(() => this.opt.toggleBlocker(this.snap, id, now), name, args); return; }
        if (name === "onInspectCard" && args[0] && typeof args[0] === "object") { // a click on my own permanent whose mana tap can be taken back untaps it on the host instead of inspecting it
          const id = String(idOf(args[0]));
          if (this.snap.ui?.takeBack?.some((t) => t.cardId === id)) { this.local(() => this.opt.untapMana(this.snap, this.human, id, now), name, [id]); return; }
        }
        if (name === "onInspectCard") { this.inspectedCard = args[0] as VisibleCard; this.touch(); this.emit(name, [idOf(args[0])]); return; }
        if (name === "onCloseInspectCard") { this.closeInspect(); return; }
        if (name === "onMoveBattlefieldCard") { this.moveCard(args[0], args[1], args[2], args[3]); return; }
        this.emit(name, args);
      };
    }
    this.props = props;
    return props;
  };
}
