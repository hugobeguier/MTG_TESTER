// A friend's side of a kernel multiplayer game: the KernelTableSource (kernelTableSource.ts) behind their table. It holds the latest KernelSeatSnapshot the host
// published and answers every question the table asks from that plain data; every click becomes a named intent for the host (lib/multiplayer/kernelIntentSpecs.ts),
// which runs it on this seat's controller and publishes the next snapshot. A spectator gets the same object with a send that does nothing.
// Selection / inspection are shown at once (a local overlay) and cleared by the next snapshot, which carries the host's authoritative value.
import type { KernelBoardPick, StackFeedEntry } from "@/components/ThreeGameTable";
import { DEFAULT_STOP_SETTINGS, type PriorityStopSettings } from "@/lib/priorityStops";
import { KERNEL_INTENT_NAMES, kernelIntentArity } from "@/lib/multiplayer/kernelIntentSpecs";
import type { KernelSeatSnapshot } from "@/lib/multiplayer/kernelSnapshot";
import { relabelForGuest } from "@/lib/multiplayer/view";
import type { Choice } from "@/kernel/engine/types";
import type { TableState } from "@/kernel/integration/tableState";
import type { VisibleCard } from "@/lib/types";
import type { CardAction, KernelTableSource } from "./kernelTableSource";

export type KernelIntentSend = (name: string, args: unknown[]) => void;

const idOf = (value: unknown): unknown => (typeof value === "object" && value !== null ? (value as { id?: unknown }).id : value);

export class RemoteKernelSource implements KernelTableSource {
  private snap: KernelSeatSnapshot;
  private ver = 0;
  private listeners = new Set<() => void>();
  private overlay: { selected?: { v: string | undefined }; inspected?: { v: VisibleCard | undefined } } = {};
  private props?: Record<string, unknown>;
  readonly pacing = undefined;

  constructor(snapshot: KernelSeatSnapshot, private send: KernelIntentSend) { this.snap = snapshot; }

  /** the host published a newer snapshot (or the sender changed): show it */
  apply(snapshot: KernelSeatSnapshot): void {
    this.snap = snapshot;
    this.overlay = {};
    this.ver++;
    for (const l of [...this.listeners]) l();
  }
  setSend(send: KernelIntentSend): void { this.send = send; }

  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = (): number => this.ver;

  private get ui() { return this.snap.ui; }
  private emit(name: string, args: unknown[]): void { if (this.spectator) return; this.send(name, Array.from({ length: kernelIntentArity(name) }, (_, i) => args[i])); }

  get human(): string { return this.ui?.human ?? this.snap.view.table.session.seats[0]?.id ?? ""; }
  /** a spectator is not seated: nothing they click is sent */
  get spectator(): boolean { return !this.ui; }
  get selectedCardId(): string | undefined { return this.overlay.selected ? this.overlay.selected.v : this.ui?.selectedCardId; }
  set selectedCardId(v: string | undefined) { this.overlay.selected = { v }; }
  get inspectedCard(): VisibleCard | undefined { return this.overlay.inspected ? this.overlay.inspected.v : this.ui?.inspectedCard; }
  set inspectedCard(v: VisibleCard | undefined) { this.overlay.inspected = { v }; }
  get refusal(): { id: number; message: string } | undefined { return this.snap.ack?.error ? { id: this.snap.ack.seq, message: this.snap.ack.error } : this.ui?.refusal; }

  private shown?: { snap: KernelSeatSnapshot; table: TableState };
  /** the table UI treats the first human seat as "me": relabel so that is this friend's seat (a spectator watches from the first human's chair, hand hidden), as the legacy guest does */
  table = (): TableState => {
    if (this.shown?.snap === this.snap) return this.shown.table;
    const t = this.snap.view.table;
    const me = this.human;
    const table = me && t.session.seats.some((seat) => seat.id === me) ? { ...t, session: relabelForGuest(t.session, me) } : t;
    this.shown = { snap: this.snap, table };
    return table;
  };
  thinkingSeat = (): string | undefined => this.ui?.thinking;
  degradedWhy = (): string | undefined => this.ui?.degraded;
  turnPhase = (): string => this.ui?.phase ?? "";
  handHints = (): { castable: string[]; reasons: Record<string, string> } => this.ui?.handHints ?? { castable: [], reasons: {} };
  paying = (): boolean => this.ui?.paying ?? false;
  stackFeed = (): StackFeedEntry[] => this.ui?.stackFeed ?? [];
  stackLogView = () => this.snap.stackLog;
  stops = (): PriorityStopSettings => this.ui?.stops ?? DEFAULT_STOP_SETTINGS;
  isYielding = (): boolean => this.ui?.yielding ?? false;
  isHoldArmed = (): boolean => this.ui?.holdArmed ?? false;
  manaChoice = () => this.ui?.manaChoice;
  commanderCast = (): { castable: boolean; cardId?: string; reason?: string } => this.ui?.commanderCast ?? { castable: false };
  cardActions = (cardId: string): CardAction[] => this.ui?.cardActions[cardId] ?? [];
  selectedCanRespond = (): boolean => this.ui?.selectedCanRespond ?? false;
  decisionSourceArt = (): string | undefined => this.ui?.sourceArt;
  isPacing = (): boolean => false;
  skipPacing = (): void => undefined;

  boardPick = (): KernelBoardPick | undefined => {
    const p = this.ui?.boardPick;
    if (!p) return undefined;
    const { hasCancel, hasList, ...data } = p;
    return {
      ...data,
      onToggleCard: (cardId) => this.emit("pickToggleCard", [cardId]),
      onToggleSeat: (seatId) => this.emit("pickToggleSeat", [seatId]),
      onConfirm: () => this.emit("pickConfirm", []),
      ...(hasCancel ? { onCancel: () => this.emit("pickCancel", []) } : {}),
      ...(hasList ? { onList: () => this.emit("pickList", []) } : {})
    };
  };

  combatProps = (): Record<string, unknown> => {
    const combat = { ...(this.ui?.combat ?? {}) };
    const stack = combat.inspectedStack as { count: number; chosen: number | undefined } | undefined;
    if (stack) combat.inspectedStack = { ...stack, onChange: (n: number | undefined) => this.emit("setStackChosen", [n]) };
    return combat;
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
        if (name === "onInspectCard") { this.inspectedCard = args[0] as VisibleCard; this.touch(); this.emit(name, [idOf(args[0])]); return; }
        if (name === "onCloseInspectCard") { this.closeInspect(); return; }
        this.emit(name, args);
      };
    }
    this.props = props;
    return props;
  };
}
