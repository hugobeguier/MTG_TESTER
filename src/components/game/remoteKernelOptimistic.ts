// The stateful side of the friend's local-first table (rules and pure helpers: lib/multiplayer/optimisticTable.ts). RemoteKernelSource owns one OptimisticLayer; it asks
// the layer to show a click at once, sends the intent anyway (the host's own state stays authoritative: it needs the same picks at Confirm), then tags the layer's new
// entries with the clientSeq of that intent. A snapshot (prune) ends every entry the host has answered. Only cheap, reversible things live here (see the pure file).
import type { KernelSeatSnapshot } from "@/lib/multiplayer/kernelSnapshot";
import {
  OPTIMISTIC_TTL_MS, answered, applyAttackOverlay, applyManaOverlay, applyStopIntent, plainBlockerIds, pruneAttackOverlay, pruneManaOverlay, pureManaColors, timedOut, toggleId,
  type AttackEntry, type AttackOverlay, type BlockEntry, type ManaOverlay, type ManaTapEntry, type Pending, type StackChosenEntry, type StopsEntry, type WireAction
} from "@/lib/multiplayer/optimisticTable";
import type { PriorityStopSettings } from "@/lib/priorityStops";
import type { TableState } from "@/kernel/integration/tableState";
import type { GameSession, VisibleCard } from "@/lib/types";


export class OptimisticLayer {
  mana: ManaOverlay = {};
  attacks: AttackOverlay = {};
  blocks?: BlockEntry;
  stackChosen?: StackChosenEntry;
  stops?: StopsEntry;
  /** bumped on every change: the source's table cache keys on it */
  ver = 0;
  private fresh: Pending[] = [];

  get active(): boolean { return Object.keys(this.mana).length > 0 || Object.keys(this.attacks).length > 0 || !!this.blocks || !!this.stackChosen || !!this.stops; }

  /** a new entry; tag() gives it the clientSeq of the click that made it */
  private mk<T extends Pending>(e: Omit<T, "at"> & { at?: number }, now: number): T { const p = { ...e, at: now } as T; this.fresh.push(p); return p; }

  // ---------------------------------------------------------------------------------------------------- showing a click

  /** Show "this permanent is now tapped for its plain mana" (and the pool going up). false = not safe / not possible, nothing shown. */
  tapMana(snap: KernelSeatSnapshot, human: string, cardId: string, now: number): boolean {
    const card = this.ownCard(snap, human, cardId);
    if (!card || card.tapped || this.mana[cardId] || this.busy(snap)) return false;
    if ((card.stackCount ?? 1) > 1) return false;
    const colors = pureManaColors(snap.view.actions as WireAction[], cardId);
    if (!colors?.length) return false;
    this.mana = { ...this.mana, [cardId]: this.mk<ManaTapEntry>({ kind: "tap", colors }, now) };
    this.ver++;
    return true;
  }

  /** Show the take-back of an unspent mana tap (the host listed it in the snapshot: ui.takeBack). */
  untapMana(snap: KernelSeatSnapshot, human: string, cardId: string, now: number): boolean {
    const card = this.ownCard(snap, human, cardId);
    const entry = snap.ui?.takeBack?.find((t) => t.cardId === cardId);
    if (!card || !card.tapped || !entry || this.mana[cardId] || this.busy(snap)) return false;
    if ((card.stackCount ?? 1) > 1) return false;
    this.mana = { ...this.mana, [cardId]: this.mk<ManaTapEntry>({ kind: "untap", colors: entry.colors as never }, now) };
    this.ver++;
    return true;
  }

  /** "Attack X" / "Do not attack" for the opened creature (only the targets the host offered). */
  attack(snap: KernelSeatSnapshot, human: string, cardId: string, target: string, now: number): boolean {
    const card = this.ownCard(snap, human, cardId);
    const offered = (snap.ui?.combat.humanAttackTargets as Array<{ targetId: string }> | undefined) ?? [];
    if (!card || (card.stackCount ?? 1) > 1 || !offered.some((t) => t.targetId === target)) return false;
    if (!target && !card.attacking && !this.attacks[cardId]?.target) return false;
    this.attacks = { ...this.attacks, [cardId]: this.mk<AttackEntry>({ target }, now) };
    this.ver++;
    return true;
  }

  /** Toggle a creature in the open block question (plain cards only). */
  toggleBlocker(snap: KernelSeatSnapshot, cardId: string, now: number): boolean {
    const bc = snap.ui?.combat.blockChoice as { attackingCard?: { id: string }; blockers?: VisibleCard[] } | undefined;
    const shown = snap.ui?.combat.selectedBlockerIds as string[] | undefined;
    if (!bc?.attackingCard || !bc.blockers || !shown || !plainBlockerIds(bc.blockers).has(cardId)) return false;
    const attackerId = bc.attackingCard.id;
    const cur = this.blocks?.attackerId === attackerId ? this.blocks.ids : shown;
    this.blocks = this.mk<BlockEntry>({ attackerId, ids: toggleId(cur, cardId) }, now);
    this.ver++;
    return true;
  }

  /** The token-stack counter of the open stack. */
  setStackChosen(snap: KernelSeatSnapshot, n: number | undefined, now: number): boolean {
    if (!snap.ui?.combat.inspectedStack) return false;
    this.stackChosen = this.mk<StackChosenEntry>({ v: n }, now);
    this.ver++;
    return true;
  }

  /** A stop setting, Full Control, Yield or Stop Next toggle. */
  stopIntent(snap: KernelSeatSnapshot, name: string, args: readonly unknown[], now: number): boolean {
    if (!snap.ui) return false;
    const cur = this.stops ?? { settings: snap.ui.stops, yielding: snap.ui.yielding, holdArmed: snap.ui.holdArmed };
    const next = applyStopIntent(cur, name, args);
    if (!next) return false;
    this.stops = this.mk<StopsEntry>({ ...next }, now);
    this.ver++;
    return true;
  }

  // ---------------------------------------------------------------------------------------------------- reconciling

  /** The intent that came with the click(s) above was sent as `seq`; `ackSeq` = the newest ack already known (a host that answered synchronously). */
  tag(seq: number | undefined, ackSeq: number | undefined): void {
    const fresh = this.fresh;
    this.fresh = [];
    if (seq === undefined) return;
    for (const p of fresh) p.seq = seq;
    this.release(ackSeq);
  }
  /** Fresh entries whose click was never sent (cannot happen, but a throw must not leave an untagged overlay behind): they time out like the rest. */
  discardFresh(): void { this.fresh = []; }

  private release(ackSeq: number | undefined): void {
    let changed = false;
    for (const [id, e] of Object.entries(this.mana)) if (answered(e, ackSeq)) { const { [id]: _x, ...rest } = this.mana; void _x; this.mana = rest; changed = true; }
    for (const [id, e] of Object.entries(this.attacks)) if (answered(e, ackSeq)) { const { [id]: _x, ...rest } = this.attacks; void _x; this.attacks = rest; changed = true; }
    if (this.blocks && answered(this.blocks, ackSeq)) { this.blocks = undefined; changed = true; }
    if (this.stackChosen && answered(this.stackChosen, ackSeq)) { this.stackChosen = undefined; changed = true; }
    if (this.stops && answered(this.stops, ackSeq)) { this.stops = undefined; changed = true; }
    if (changed) this.ver++;
  }

  /** A snapshot arrived (or the timeout fired): drop what the host answered / what the snapshot already shows / what timed out. Returns true when something changed. */
  prune(snap: KernelSeatSnapshot, human: string, now: number): boolean {
    const before = this.ver;
    const ack = snap.ack?.seq;
    const session = snap.view.table.session;
    const mana = pruneManaOverlay(this.mana, session, human, ack, now);
    if (mana !== this.mana) { this.mana = mana; this.ver++; }
    const attacks = pruneAttackOverlay(this.attacks, session, human, ack, now);
    if (attacks !== this.attacks) { this.attacks = attacks; this.ver++; }
    this.release(ack);
    for (const key of ["blocks", "stackChosen", "stops"] as const) if (this[key] && timedOut(this[key]!, now)) { this[key] = undefined; this.ver++; }
    return this.ver !== before;
  }

  /** the next time something here expires (ms from now), for the source's timer */
  nextExpiryMs(now: number): number | undefined {
    const all: Pending[] = [...Object.values(this.mana), ...Object.values(this.attacks), ...[this.blocks, this.stackChosen, this.stops].filter((x): x is NonNullable<typeof x> => !!x)];
    if (!all.length) return undefined;
    return Math.max(50, Math.min(...all.map((p) => p.at + OPTIMISTIC_TTL_MS - now)) + 50);
  }

  // ---------------------------------------------------------------------------------------------------- reading

  /** the table with the local taps (permanents + pool) and attackers applied */
  applyTable(table: TableState, human: string): TableState {
    const withMana = applyManaOverlay(table, human, this.mana);
    const session: GameSession = applyAttackOverlay(withMana.session, human, this.attacks);
    return session === withMana.session ? withMana : { ...withMana, session };
  }
  stopsView(base: { settings: PriorityStopSettings; yielding: boolean; holdArmed: boolean }): { settings: PriorityStopSettings; yielding: boolean; holdArmed: boolean } {
    return this.stops ? { settings: this.stops.settings, yielding: this.stops.yielding, holdArmed: this.stops.holdArmed } : base;
  }
  /** combat props with the local blocker picks and stack counter */
  applyCombat(combat: Record<string, unknown>): Record<string, unknown> {
    let out = combat;
    const bc = combat.blockChoice as { attackingCard?: { id: string } } | undefined;
    if (this.blocks && bc?.attackingCard?.id === this.blocks.attackerId && Array.isArray(combat.selectedBlockerIds)) out = { ...out, selectedBlockerIds: this.blocks.ids };
    const stack = combat.inspectedStack as { count: number; chosen: number | undefined } | undefined;
    if (this.stackChosen && stack) out = { ...out, inspectedStack: { ...stack, chosen: this.stackChosen.v } };
    return out;
  }

  // ---------------------------------------------------------------------------------------------------- guards
  private ownCard(snap: KernelSeatSnapshot, human: string, cardId: string): VisibleCard | undefined {
    if (!snap.ui) return undefined;
    return snap.view.table.session.seats.find((s) => s.id === human)?.board.battlefield.find((c) => c.id === cardId);
  }
  /** a payment, a mana colour box, a decision or a board pick is open: a tap there means something else (pays, answers), so it waits for the host */
  private busy(snap: KernelSeatSnapshot): boolean {
    return !!(snap.ui?.paying || snap.ui?.manaChoice || snap.ui?.boardPick || snap.view.table.decision);
  }
}
