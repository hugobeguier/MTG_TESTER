// TABLE LEDGER of the kernel AI (pure data + pure functions, plain JSON so it travels in AiMemory to the AI worker and back): what the players did to each other.
//   attacks   per turn and attacker -> defender: how many creatures were declared, how much combat damage landed   (attack pressure, telemetry)
//   events    "victim was attacked / targeted by actor" with a weight                                               (grudges: a bounded, decaying bonus toward the actor)
//   totals    per "from>to" counters over the whole game                                                           (telemetry for scripts and the debug panel)
// The engine's turnLog only holds the current turn, so the ledger is fed by `observeTable(ledger, state)`, which the AI calls at the start of every decision (and the
// controller after every step): it reads the combat in progress, this turn's combat damage and the stack, and remembers each fact once (`seen`).
import type { GameState, ObjId, PlayerId } from "../engine/types";

export interface AttackRec { turn: number; from: PlayerId; to: PlayerId; n: number; dmg: number }
export type GrudgeKind = "attacked" | "targeted";
export interface GrudgeEvent { turn: number; victim: PlayerId; actor: PlayerId; w: number; kind: GrudgeKind }

export interface TableLedger {
  attacks: AttackRec[];
  events: GrudgeEvent[];
  totals: { attackers: Record<string, number>; damage: Record<string, number>; targeted: Record<string, number> };
  /** facts already recorded ("kind:turn:..."); pruned by turn */
  seen: Record<string, 1>;
}

/** decay of a grudge per turn (half-life of about four turns: one trip round a four-player table) */
export const GRUDGE_DECAY = 0.84;
/** the summed weight of the events against one actor that counts at most (bound of `grudgeAmount`) */
export const GRUDGE_CAP = 2;
const KEEP_TURNS = 8;
const MAX_ATTACKS = 48, MAX_EVENTS = 64;

export function freshLedger(): TableLedger { return { attacks: [], events: [], totals: { attackers: {}, damage: {}, targeted: {} }, seen: {} }; }

const bump = (m: Record<string, number>, k: string, n: number): void => { m[k] = (m[k] ?? 0) + n; };

function attackRec(l: TableLedger, turn: number, from: PlayerId, to: PlayerId): AttackRec {
  let r = l.attacks.find((x) => x.turn === turn && x.from === from && x.to === to);
  if (!r) { r = { turn, from, to, n: 0, dmg: 0 }; l.attacks.push(r); }
  return r;
}

/** the player a defender id stands for (a player, or the controller of the planeswalker / battle being attacked) */
function defendingPlayer(state: GameState, defender: string): PlayerId | undefined {
  if (state.players.some((p) => p.id === defender)) return defender;
  return state.objects[defender as ObjId]?.controller;
}

/** the player a target id belongs to (a player; a permanent's controller; a spell's controller) and whether it is a spell */
function targetOwner(state: GameState, id: string): PlayerId | undefined {
  if (state.players.some((p) => p.id === id)) return id;
  const o = state.objects[id as ObjId];
  return o?.controller ?? o?.owner;
}

/** Record what happened since the last call (idempotent: every fact is stored once). Never throws. */
export function observeTable(l: TableLedger, state: GameState): void {
  try {
    const turn = state.turn.number;
    // 1. creatures declared as attackers (the combat state lives from the declaration to the end of combat)
    const decl: Record<string, number> = {};
    for (const a of state.combat?.attackers ?? []) {
      const key = `a:${turn}:${state.extraCombats}:${a.id}`;
      if (l.seen[key]) continue;
      l.seen[key] = 1;
      const from = state.objects[a.id]?.controller, to = defendingPlayer(state, a.defender);
      if (!from || !to || from === to) continue;
      attackRec(l, turn, from, to).n++;
      bump(l.totals.attackers, `${from}>${to}`, 1);
      decl[`${from}>${to}`] = (decl[`${from}>${to}`] ?? 0) + 1;
    }
    for (const [k, n] of Object.entries(decl)) { const [actor, victim] = k.split(">"); l.events.push({ turn, victim, actor, w: Math.min(1, 0.3 + 0.1 * n), kind: "attacked" }); }
    // 2. combat damage that reached a player this turn
    for (const e of state.turnLog) {
      if (e.type !== "combat_damage_to_player" || !e.player || !e.id || !e.amount) continue;
      const key = `d:${turn}:${e.ts}:${e.id}`;
      if (l.seen[key]) continue;
      l.seen[key] = 1;
      const from = state.objects[e.id]?.controller;
      if (!from || from === e.player) continue;
      attackRec(l, turn, from, e.player).dmg += e.amount;
      bump(l.totals.damage, `${from}>${e.player}`, e.amount);
    }
    // 3. spells / abilities on the stack that target another player or one of their permanents or spells (removal, bounce, steal, counterspells ...)
    for (const it of state.stack) {
      const key = `s:${turn}:${it.id}`;
      if (l.seen[key]) continue;
      l.seen[key] = 1;
      const victims = new Set<PlayerId>();
      for (const part of it.parts) for (const ids of Object.values(part.targets ?? {})) for (const id of ids) { const v = targetOwner(state, id); if (v && v !== it.controller) victims.add(v); }
      for (const victim of victims) {
        l.events.push({ turn, victim, actor: it.controller, w: it.kind === "spell" ? 0.8 : 0.5, kind: "targeted" });
        bump(l.totals.targeted, `${it.controller}>${victim}`, 1);
      }
    }
    // keep the ledger small
    if (l.attacks.length > MAX_ATTACKS) l.attacks = l.attacks.slice(-MAX_ATTACKS);
    if (l.events.length > MAX_EVENTS) l.events = l.events.slice(-MAX_EVENTS);
    for (const k of Object.keys(l.seen)) { const t = Number(k.split(":")[1]); if (t < turn - KEEP_TURNS) delete l.seen[k]; }
  } catch { /* the ledger never stops the AI */ }
}

/** Attack pressure on `defender` now: creatures declared at it in the last turns, older ones counting less (0.8 per turn of age, a round of four turns is still felt). */
export function attackPressure(l: TableLedger | undefined, defender: PlayerId, turn: number, excludeFrom?: PlayerId): number {
  if (!l) return 0;
  let p = 0;
  for (const r of l.attacks) {
    if (r.to !== defender || (excludeFrom && r.from === excludeFrom)) continue;
    const age = turn - r.turn;
    if (age < 0 || age > 5) continue;
    p += r.n * Math.pow(0.8, age);
  }
  return p;
}

/** The grudge `victim` holds against `actor`: the decayed weight of what `actor` did to it, bounded by GRUDGE_CAP (so 0..GRUDGE_CAP). */
export function grudgeAmount(l: TableLedger | undefined, victim: PlayerId, actor: PlayerId, turn: number): number {
  if (!l) return 0;
  let g = 0;
  for (const e of l.events) {
    if (e.victim !== victim || e.actor !== actor) continue;
    const age = turn - e.turn;
    if (age < 0) continue;
    g += e.w * Math.pow(GRUDGE_DECAY, age);
  }
  return Math.min(GRUDGE_CAP, g);
}
