// Local-first helpers for a FRIEND's table (pure; the stateful side is components/game/remoteKernelOptimistic.ts). Only cheap, safe, host-reversible things are
// shown before the host answers: tapping / un-tapping a permanent for plain mana, picking attackers and blockers before Confirm, the token-stack counter, and the
// stop / yield toggles. Everything else (casting, abilities, passing priority, answering decisions) waits for the host. Every local value is an OVERLAY on the last
// snapshot: it ends when the host's answer to that click (the snapshot's ack >= the click's clientSeq) arrives, when the snapshot already shows it, or after a
// short timeout; whatever the snapshot says then is the truth, so a refused click simply snaps back (and the existing refusal toast says why).
import { stopKey, type PriorityStopSettings } from "@/lib/priorityStops";
import type { TableState } from "@/kernel/integration/tableState";
import type { GameSession, ManaColor, ManaPool, VisibleCard } from "@/lib/types";

/** A local value is dropped this long after the click if the host never answered (lost POST, host paused, ...). */
export const OPTIMISTIC_TTL_MS = 3000;

export interface Pending { seq?: number; at: number }

/** Has the host answered the click this overlay belongs to? (ack is "the last intent the host processed"; clicks run in order) */
export function answered(p: Pending, ackSeq: number | undefined): boolean { return p.seq !== undefined && ackSeq !== undefined && ackSeq >= p.seq; }
export function timedOut(p: Pending, now: number, ttlMs = OPTIMISTIC_TTL_MS): boolean { return now - p.at > ttlMs; }

// ---------------------------------------------------------------------------------------------------------------- mana taps

export interface WireAction { id: string; kind: string; label: string; objectId?: string; isMana?: boolean; manaOptions?: string[] }
const PURE_TAP = /^[^:]+: \(?\{T\}: Add ((?:\{[WUBRGC]\})+)\.?\)?$/i; // "Swamp: ({T}: Add {B}.)" (basic lands carry their rules text in parentheses)

/**
 * The mana a PLAIN "{T}: Add {G}." permanent makes, read from the snapshot's legal actions: exactly one legal mana ability for that card, one way to use it
 * (no colour to choose), nothing else in its text (no damage / life / sacrifice / counters). undefined = not safe to show locally.
 */
export function pureManaColors(actions: readonly WireAction[], cardId: string): ManaColor[] | undefined {
  const mine = actions.filter((a) => a.objectId === cardId && a.kind === "activateAbility" && a.isMana);
  if (mine.length !== 1) return undefined;
  const [a] = mine;
  if (a.manaOptions && a.manaOptions.length > 1) return undefined;
  const m = PURE_TAP.exec(a.label.trim());
  if (!m) return undefined;
  return [...m[1].matchAll(/\{([WUBRGC])\}/gi)].map((x) => x[1].toUpperCase() as ManaColor);
}

export interface ManaTapEntry extends Pending { kind: "tap" | "untap"; colors: ManaColor[] }
export type ManaOverlay = Record<string, ManaTapEntry>;

export function applyManaOverlay(table: TableState, seatId: string, overlay: ManaOverlay): TableState {
  const ids = Object.keys(overlay);
  if (!ids.length) return table;
  const pool: ManaPool = { ...(table.manaPools[seatId] ?? { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }) };
  let any = false;
  const seats = table.session.seats.map((seat) => {
    if (seat.id !== seatId || !seat.board.battlefield.some((c) => overlay[c.id])) return seat;
    return { ...seat, board: { ...seat.board, battlefield: seat.board.battlefield.map((c) => {
      const e = overlay[c.id];
      if (!e) return c;
      const tapped = e.kind === "tap";
      if (!!c.tapped === tapped) return c; // the snapshot already shows it: no change, and no double counting in the pool
      any = true;
      for (const color of e.colors) pool[color] = Math.max(0, (pool[color] ?? 0) + (tapped ? 1 : -1));
      return { ...c, tapped };
    }) } };
  });
  if (!any) return table;
  return { ...table, session: { ...table.session, seats }, manaPools: { ...table.manaPools, [seatId]: pool } };
}

/** The entries still needed after a snapshot: the card is gone / the host answered / the snapshot shows the target state / timed out end an entry. */
export function pruneManaOverlay(overlay: ManaOverlay, session: GameSession, seatId: string, ackSeq: number | undefined, now: number): ManaOverlay {
  const bf = session.seats.find((s) => s.id === seatId)?.board.battlefield ?? [];
  const next: ManaOverlay = {};
  for (const [id, e] of Object.entries(overlay)) {
    const card = bf.find((c) => c.id === id);
    if (!card || answered(e, ackSeq) || timedOut(e, now)) continue;
    if (e.seq === undefined && !!card.tapped === (e.kind === "tap")) continue;
    next[id] = e;
  }
  return Object.keys(next).length === Object.keys(overlay).length ? overlay : next;
}

// ---------------------------------------------------------------------------------------------------------------- attackers

export interface AttackEntry extends Pending { /** "" = take the creature out of the attack */ target: string }
export type AttackOverlay = Record<string, AttackEntry>;

/** The own creatures chosen for the attack look like declared attackers (attacking, tapped unless vigilance, pointing at their target), as the host's table shows them. */
export function applyAttackOverlay(session: GameSession, seatId: string, overlay: AttackOverlay): GameSession {
  if (!Object.keys(overlay).length) return session;
  let changed = false;
  const seats = session.seats.map((seat) => {
    if (seat.id !== seatId) return seat;
    return { ...seat, board: { ...seat.board, battlefield: seat.board.battlefield.map((c) => {
      const e = overlay[c.id];
      if (!e) return c;
      const vigilant = /\bvigilance\b/i.test(c.oracleText ?? "");
      if (e.target) {
        if (c.attacking && c.attackTargetId === e.target) return c;
        changed = true;
        return { ...c, attacking: true, attackTargetId: e.target, tapped: c.tapped || !vigilant };
      }
      if (!c.attacking) return c;
      changed = true;
      return { ...c, attacking: false, attackTargetId: undefined, tapped: vigilant ? c.tapped : false };
    }) } };
  });
  return changed ? { ...session, seats } : session;
}

export function pruneAttackOverlay(overlay: AttackOverlay, session: GameSession, seatId: string, ackSeq: number | undefined, now: number): AttackOverlay {
  const bf = session.seats.find((s) => s.id === seatId)?.board.battlefield ?? [];
  const next: AttackOverlay = {};
  for (const [id, e] of Object.entries(overlay)) {
    const card = bf.find((c) => c.id === id);
    if (!card || answered(e, ackSeq) || timedOut(e, now)) continue;
    if (e.seq === undefined && (e.target ? card.attacking && card.attackTargetId === e.target : !card.attacking)) continue;
    next[id] = e;
  }
  return Object.keys(next).length === Object.keys(overlay).length ? overlay : next;
}

// ---------------------------------------------------------------------------------------------------------------- blockers, stack counter

/** Toggle one creature in a blocker pick (damage order = pick order): the same rule as the host's toggleBlocker for a plain card. */
export function toggleId(ids: readonly string[], id: string): string[] { return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]; }

export interface BlockEntry extends Pending { attackerId: string; ids: string[] }
export interface StackChosenEntry extends Pending { v: number | undefined }

/** The blocker entries of the open block question that are plain cards (a token STACK adds one member per click, which only the host knows). */
export function plainBlockerIds(blockers: readonly Pick<VisibleCard, "id" | "stackCount">[]): Set<string> {
  return new Set(blockers.filter((c) => (c.stackCount ?? 1) <= 1).map((c) => c.id));
}

// ---------------------------------------------------------------------------------------------------------------- stop settings, yield, stop next

export interface StopsEntry extends Pending { settings: PriorityStopSettings; yielding: boolean; holdArmed: boolean }

export const STOP_INTENTS: ReadonlySet<string> = new Set([
  "onTogglePhaseStop", "onToggleStopOnStackResponse", "onToggleStopOnAttacked", "onToggleStopOnTargeted", "onToggleStopOnChoicePrompt", "onToggleStopOnOwnTrigger",
  "onToggleFullControl", "onToggleYield", "onStopNext"
]);

/** What the toggle will show once the host ran it (mirrors KernelGameController's togglePhaseStop / toggleStopOn* / toggleFullControl / toggleYieldIntent / stopNext). */
export function applyStopIntent(cur: { settings: PriorityStopSettings; yielding: boolean; holdArmed: boolean }, name: string, args: readonly unknown[]): { settings: PriorityStopSettings; yielding: boolean; holdArmed: boolean } | undefined {
  const s = cur.settings;
  switch (name) {
    case "onTogglePhaseStop": {
      if (typeof args[0] !== "string" || typeof args[1] !== "number") return undefined;
      const key = stopKey(args[0], args[1]);
      const stops = { ...s.phaseStops };
      if (stops[key]) delete stops[key]; else stops[key] = true;
      return { ...cur, settings: { ...s, phaseStops: stops } };
    }
    case "onToggleStopOnStackResponse": return { ...cur, settings: { ...s, stopOnStackResponse: !s.stopOnStackResponse } };
    case "onToggleStopOnAttacked": return { ...cur, settings: { ...s, stopOnAttacked: !s.stopOnAttacked } };
    case "onToggleStopOnTargeted": return { ...cur, settings: { ...s, stopOnTargeted: !s.stopOnTargeted } };
    case "onToggleStopOnChoicePrompt": return { ...cur, settings: { ...s, stopOnChoicePrompt: s.stopOnChoicePrompt === false } };
    case "onToggleStopOnOwnTrigger": return { ...cur, settings: { ...s, stopOnOwnTrigger: !s.stopOnOwnTrigger } };
    case "onToggleFullControl": { const fullControl = !s.fullControl; return { ...cur, settings: { ...s, fullControl }, yielding: fullControl ? false : cur.yielding }; }
    case "onToggleYield": return { ...cur, yielding: !cur.yielding };
    case "onStopNext": return { ...cur, holdArmed: true };
    default: return undefined;
  }
}
