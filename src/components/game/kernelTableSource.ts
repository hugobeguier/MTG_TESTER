// What KernelGameTable needs from "the thing behind the table", as an interface, so the same presentational table can be fed by
//   - a KernelGameController (the host's own seat, and one headless controller per friend seat on the host), or
//   - a RemoteKernelSource (a friend's browser: it only holds the JSON-safe KernelSeatUi the host sent, and forwards every click as an intent).
// The host serialises a controller with buildSeatUi(); the friend's RemoteKernelSource turns it back into the same calls the table makes.
// Nothing in KernelSeatUi is executable: callbacks stay on the host and are named (pickToggleCard, ...), see lib/multiplayer/kernelIntentSpecs.ts.
import type { PacingClock } from "./kernelPacing";
import type { KernelBoardPick, StackFeedEntry } from "@/components/ThreeGameTable";
import type { TableState } from "@/kernel/integration/tableState";
import type { StackLogView } from "@/kernel/integration/stackLog";
import type { Choice } from "@/kernel/engine/types";
import type { PriorityStopSettings } from "@/lib/priorityStops";
import type { VisibleCard } from "@/lib/types";
import type { KernelGameController } from "./kernelController";
import type { PriorityExplain } from "./priorityExplain";

export type CardAction = { id: string; label: string; title?: string };

export interface KernelTableSource {
  readonly human: string;
  readonly pacing?: PacingClock;
  selectedCardId: string | undefined;
  inspectedCard: VisibleCard | undefined;
  /** the latest refused action (the table toasts it) */
  readonly refusal?: { id: number; message: string };
  subscribe(fn: () => void): () => void;
  getVersion(): number;
  table(): TableState;
  thinkingSeat(): string | undefined;
  degradedWhy(): string | undefined;
  turnPhase(): string;
  boardPick(): KernelBoardPick | undefined;
  handHints(): { castable: string[]; reasons: Record<string, string> };
  paying(): boolean;
  stackFeed(): StackFeedEntry[];
  /** the "L" stack / trigger log as this seat may see it (the host's live builder, or a friend's read-only copy); undefined when there is none */
  stackLogView(): StackLogView | undefined;
  stops(): PriorityStopSettings;
  priorityExplain(): PriorityExplain | undefined;
  isYielding(): boolean;
  isHoldArmed(): boolean;
  manaChoice(): { cardName: string; choices: never[]; hints: Record<string, string> } | undefined;
  commanderCast(): { castable: boolean; cardId?: string; reason?: string };
  cardActions(cardId: string): CardAction[];
  doOption(id: string): boolean;
  selectedCanRespond(): boolean;
  tableProps(): Record<string, unknown>;
  combatProps(): Record<string, unknown>;
  decisionSourceArt(): string | undefined;
  showList(decisionId: string, list: boolean): void;
  answer(decisionId: string, choice: Choice): boolean;
  closeInspect(): void;
  isPacing(): boolean;
  skipPacing(): void;
}

/** a board pick without its callbacks: the host keeps them, the friend's table gets proxies that send pickToggleCard / pickToggleSeat / pickConfirm / pickCancel / pickList */
export type WireBoardPick = Omit<KernelBoardPick, "onToggleCard" | "onToggleSeat" | "onConfirm" | "onCancel" | "onList"> & { hasCancel: boolean; hasList: boolean };

/** everything the friend's table asks its controller for, as plain data (one per seat, rebuilt on every change) */
export interface KernelSeatUi {
  human: string;
  thinking?: string;
  degraded?: string;
  phase: string;
  boardPick?: WireBoardPick;
  handHints: { castable: string[]; reasons: Record<string, string> };
  paying: boolean;
  stackFeed: StackFeedEntry[];
  stops: PriorityStopSettings;
  yielding: boolean;
  holdArmed: boolean;
  /** why the seat is stopped at a priority window and what it can respond with */
  priorityExplain?: PriorityExplain;
  manaChoice?: { cardName: string; choices: never[]; hints: Record<string, string> };
  commanderCast: { castable: boolean; cardId?: string; reason?: string };
  cardActions: Record<string, CardAction[]>;
  /** my mana taps that can still be taken back right now (a click on that permanent untaps it): lets the friend's table show the untap at once */
  takeBack?: Array<{ cardId: string; colors: string[] }>;
  selectedCanRespond: boolean;
  selectedCardId?: string;
  inspectedCard?: VisibleCard;
  /** the attack target list / block modal data / token-stack counter, exactly as combatProps() builds them (callbacks excluded: inspectedStack carries count + chosen only) */
  combat: Record<string, unknown>;
  sourceArt?: string;
  refusal?: { id: number; message: string };
}

/** Serialise one seat's controller. Reads only what that seat may see (the controller is bound to that seat). */
export function buildSeatUi(c: KernelGameController, host?: { thinking?: string }): KernelSeatUi {
  const table = c.table();
  const pick = c.boardPick();
  let boardPick: WireBoardPick | undefined;
  if (pick) {
    const { onToggleCard: _a, onToggleSeat: _b, onConfirm: _c, onCancel, onList, ...data } = pick;
    boardPick = { ...data, hasCancel: !!onCancel, hasList: !!onList };
  }
  const own = table.session.seats.find((s) => s.id === c.human);
  const cardActions: Record<string, CardAction[]> = {};
  if (own) {
    for (const zone of Object.values(own.board) as unknown[]) {
      if (!Array.isArray(zone)) continue;
      for (const card of zone as VisibleCard[]) {
        if (!card || typeof card.id !== "string") continue;
        const acts = c.cardActions(card.id);
        if (acts.length) cardActions[card.id] = acts;
      }
    }
  }
  const combat = { ...c.combatProps() };
  const stack = combat.inspectedStack as { count: number; chosen: number | undefined } | undefined;
  if (stack) combat.inspectedStack = { count: stack.count, chosen: stack.chosen };
  const thinking = host?.thinking ?? c.thinkingSeat();
  const mana = c.manaChoice();
  const degraded = c.degradedWhy();
  const art = c.decisionSourceArt();
  const explain = c.priorityExplain();
  const takeBack = c.ks.takeBackTaps(c.human);
  return {
    ...(explain ? { priorityExplain: explain } : {}),
    human: c.human, ...(thinking ? { thinking } : {}), ...(degraded ? { degraded } : {}), phase: c.turnPhase(),
    ...(boardPick ? { boardPick } : {}), handHints: c.handHints(), paying: c.paying(), stackFeed: c.stackFeed(), stops: c.stops(),
    yielding: c.isYielding(), holdArmed: c.isHoldArmed(), ...(mana ? { manaChoice: mana } : {}), commanderCast: c.commanderCast(), cardActions,
    selectedCanRespond: c.selectedCanRespond(), ...(c.selectedCardId ? { selectedCardId: c.selectedCardId } : {}), ...(c.inspectedCard ? { inspectedCard: c.inspectedCard } : {}),
    combat, ...(art ? { sourceArt: art } : {}), ...(takeBack.length ? { takeBack } : {})
  };
}
