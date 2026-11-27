// ATTACK PLANNING of the kernel AI (pure, deterministic, no lookahead budget needed: a heuristic over the visible board). Replaces "every attacker that cannot be killed goes
// at the weakest player". Three decisions, in this order:
//   1. WHOM  (attackTargetScores): threat first (threat.ts: the leader is the attractive target, a player who is behind is not, even at a low life total), plus a bounded
//      grudge toward whoever hurt this seat (table.ts), minus attack pressure the table already put on a player (piling on), plus a kill bonus ONLY when lethal is really
//      achievable this turn through the blockers and killing the player does not just hand the game to the leader. Low life alone LOWERS the score a little.
//   2. WHETHER (planAttack): each attacker is only sent when its expected gain (damage worth more against a dangerous player) beats the risk (blockers that would kill it)
//      and a personality / turn dependent threshold; otherwise it stays home and builds. Partial attacks are normal.
//   3. WHAT IS LEFT HOME: creatures that do not vigilance-attack are tapped on the opponents' turns, so if the attack would leave the seat dead-on-board to the others'
//      counter-attack, the least valuable attackers are called back.
// The attackers of one declaration coordinate: each attacker added to a defender makes it less attractive for the next (except the leader and a kill).
import { effectiveViews, type LegalAction, type ObjectView } from "../engine/legal";
import type { EngineContext, GameState, ObjId, PlayerId } from "../engine/types";
import { permanentValue } from "./evaluate";
import { hash01, personalityOf, type Personality } from "./personality";
import type { DeckProfile } from "./profile";
import { attackPressure, grudgeAmount, GRUDGE_CAP, type TableLedger } from "./table";
import { threatTable, type ThreatTable } from "./threat";

/** tuning constants (see the report of the stage-1 change for why) */
export const ATTACK = {
  /** gain an attacker needs before it goes (scaled by personality, turn and position) */
  threshold: 0.7,
  /** value of one damage point against a player of relative threat 0 / 1 */
  dmgLow: 0.105, dmgHigh: 0.375,
  /** grudge bonus at the cap, attack-pressure penalty per attacker, its cap, kill bonuses, low-life malus */
  grudge: 0.25, pressure: 0.07, pressureCap: 0.5, kill: 0.7, nearKill: 0.15, lowLife: 0.12,
  /** how much of the target preference counts next to the attacker's own gain, and the penalty per attacker already sent at a defender */
  preferWeight: 0.8, spreadStep: 0.15,
  /** the seat keeps blockers home when the others' expected counter-attack would take this share of its life */
  danger: 0.7
} as const;

interface Att { id: ObjId; v: ObjectView; power: number; toughness: number; value: number; flying: boolean; unblockable: boolean; menace: boolean; trample: boolean; vigilance: boolean }
interface Blk { v: ObjectView; power: number; toughness: number; flying: boolean; deathtouch: boolean; value: number }

const has = (v: ObjectView, k: string): boolean => v.keywords.includes(k);

function toAtt(id: ObjId, v: ObjectView): Att {
  const dbl = has(v, "double strike") ? 2 : 1;
  return {
    id, v, power: Math.max(0, Number(v.power ?? 0)) * dbl, toughness: Math.max(0, Number(v.toughness ?? 0)), value: permanentValue(v),
    flying: has(v, "flying"), unblockable: has(v, "can't be blocked") || has(v, "unblockable"), menace: has(v, "menace"), trample: has(v, "trample"), vigilance: has(v, "vigilance")
  };
}

function canBlock(a: Att, b: Blk): boolean { return !a.unblockable && (!a.flying || b.flying); }

/** the untapped creatures `who` could block with (public) */
function blockersOf(state: GameState, views: Record<ObjId, ObjectView>, who: PlayerId): Blk[] {
  const out: Blk[] = [];
  for (const id of state.battlefield) {
    const o = state.objects[id], v = views[id];
    if (!o || !v || o.controller !== who || o.tapped || !v.types.includes("creature") || v.cantBlock) continue;
    out.push({ v, power: Math.max(0, Number(v.power ?? 0)), toughness: Math.max(0, Number(v.toughness ?? 0)), flying: has(v, "flying") || has(v, "reach"), deathtouch: has(v, "deathtouch"), value: permanentValue(v) });
  }
  return out;
}

/** damage that gets through when `atts` all attack a player with these blockers (each blocker stops the biggest attacker it can; trample keeps the excess) */
export function damageThrough(atts: Att[], blockers: Blk[]): number {
  const free = [...blockers].sort((x, y) => x.value - y.value);
  let dmg = 0;
  for (const a of [...atts].sort((x, y) => y.power - x.power)) {
    const need = a.menace ? 2 : 1;
    const elig = free.filter((b) => canBlock(a, b));
    if (elig.length < need) { dmg += a.power; continue; }
    const used = elig.slice(0, need);
    for (const u of used) free.splice(free.indexOf(u), 1);
    dmg += a.trample ? Math.max(0, a.power - used.reduce((n, b) => n + b.toughness, 0)) : 0;
  }
  return dmg;
}

/** killing `target` hands the game to the leader: the leader towers over everyone else including this seat, and the target is the one real counterweight to it */
export function killHandsToLeader(table: ThreatTable, target: PlayerId): boolean {
  const lead = table.leader;
  if (!lead || lead === target) return false;
  const L = table.byPlayer[lead]?.threat ?? 0, T = table.byPlayer[target]?.threat ?? 0;
  return L >= 1.5 * table.mine && T >= 0.6 * L && L >= THREAT_DOMINANT;
}
const THREAT_DOMINANT = 14;

function view(views: Record<ObjId, ObjectView>, id: ObjId): ObjectView | undefined { return views[id]; }

export interface TargetOpts {
  ledger?: TableLedger;
  profile?: DeckProfile;
  /** creatures that would attack (default: every untapped creature of the seat that is not summoning sick) */
  attackers?: ObjId[];
  threat?: ThreatTable;
  personality?: Personality;
  views?: Record<ObjId, ObjectView>;
}

function viewsOf(state: GameState, ctx: EngineContext, given?: Record<ObjId, ObjectView>): Record<ObjId, ObjectView> {
  if (given) return given;
  try { return effectiveViews(state, ctx, state.battlefield); } catch { return {}; }
}

function myAttackers(state: GameState, views: Record<ObjId, ObjectView>, seat: PlayerId): ObjId[] {
  return state.battlefield.filter((id) => { const o = state.objects[id], v = views[id]; return !!o && !!v && o.controller === seat && !o.tapped && v.types.includes("creature") && !v.summoningSick && !v.cantAttack && !has(v, "defender"); });
}

/**
 * How attractive each opponent is to attack for `seat` (higher = better): relative threat (the leader ~1, a player who is behind ~0.2), a bounded grudge, minus the attack pressure
 * already on them, plus a kill bonus when lethal is achievable through their blockers (not when that only helps the leader), minus a small malus for a low life total. The last
 * term is a tiny hash of (turn, seat, opponent) so exact ties rotate between turns and seats instead of always going to the first opponent in the list.
 */
export function attackTargetScores(state: GameState, ctx: EngineContext, seat: PlayerId, opts: TargetOpts = {}): Record<PlayerId, number> {
  const views = viewsOf(state, ctx, opts.views);
  const table = opts.threat ?? threatTable(state, ctx, seat, opts.profile);
  const pers = opts.personality ?? personalityOf(state, seat);
  const turn = state.turn.number;
  const mine = (opts.attackers ?? myAttackers(state, views, seat)).map((id) => views[id] && toAtt(id, views[id])).filter((x): x is Att => !!x);
  const out: Record<PlayerId, number> = {};
  for (const p of state.players) {
    if (p.id === seat || p.hasLost) continue;
    const t = table.byPlayer[p.id];
    const blockers = blockersOf(state, views, p.id);
    const through = damageThrough(mine, blockers);
    const lethal = through >= p.life && mine.length > 0;
    const near = !lethal && through >= 0.7 * p.life && mine.length > 0;
    const kills = (lethal || near) && !killHandsToLeader(table, p.id);
    const isLeader = table.leader === p.id && table.dominant;
    let s = t?.rel ?? 0;
    s += ATTACK.grudge * pers.grudge * Math.min(1, grudgeAmount(opts.ledger, seat, p.id, turn) / GRUDGE_CAP);
    if (!isLeader && !(lethal && kills)) s -= Math.min(ATTACK.pressureCap, ATTACK.pressure * pers.spread * attackPressure(opts.ledger, p.id, turn, seat));
    else if (isLeader) s -= 0.5 * Math.min(ATTACK.pressureCap, ATTACK.pressure * pers.spread * attackPressure(opts.ledger, p.id, turn, seat));
    if (lethal && kills) s += ATTACK.kill * pers.kill;
    else if (near && kills) s += ATTACK.nearKill * pers.kill;
    else s -= ATTACK.lowLife * Math.max(0, 20 - p.life) / 20; // being low on life is no attraction by itself: they are not a threat
    s += pers.weakDefence * Math.max(0, 1 - blockers.length / 3);
    out[p.id] = s + 0.01 * hash01(`${turn}:${seat}:${p.id}`);
  }
  return out;
}

/** gain of sending `a` at a player with relative threat `rel` and these blockers: expected damage worth more against a dangerous player, minus the expected loss of the attacker */
function gainOf(a: Att, blockers: Blk[], rel: number): number {
  const elig = blockers.filter((b) => canBlock(a, b) && (!a.menace || blockers.length >= 2));
  const dv = ATTACK.dmgLow + (ATTACK.dmgHigh - ATTACK.dmgLow) * rel;
  if (!elig.length) return a.power * dv; // nothing can block it
  const killers = elig.filter((b) => b.deathtouch || b.power >= a.toughness);
  const pBlock = 0.6;
  const maxT = Math.max(...elig.map((b) => b.toughness));
  const dmg = a.power * (1 - pBlock) + (a.trample ? Math.max(0, a.power - maxT) * pBlock : 0);
  let loss = 0;
  if (killers.length) {
    const best = killers.reduce((x, y) => (y.value > x.value ? y : x));
    const trade = a.power >= best.toughness || a.v.keywords.includes("deathtouch"); // it takes the blocker with it
    loss = 0.7 * Math.max(0, a.value - (trade ? 0.8 * best.value : 0));
  }
  return dmg * dv - loss;
}

/** the seat's expected exposure at home: damage the opponents could bring through the blockers it leaves untapped (the leader at full strength, the others at 0.6) */
function exposure(state: GameState, views: Record<ObjId, ObjectView>, seat: PlayerId, home: Blk[], skip: PlayerId | undefined, leader: PlayerId | undefined): number {
  const items: Array<{ p: number; evasive: boolean }> = [];
  for (const o of state.players) {
    if (o.id === seat || o.hasLost || o.id === skip) continue;
    const f = o.id === leader ? 1 : 0.6;
    for (const id of state.battlefield) {
      const ob = state.objects[id], v = views[id];
      if (!ob || !v || ob.controller !== o.id || !v.types.includes("creature") || has(v, "defender")) continue;
      const a = toAtt(id, v);
      items.push({ p: f * a.power, evasive: a.flying || a.unblockable });
    }
  }
  items.sort((x, y) => y.p - x.p);
  const blockers = [...home].sort((x, y) => y.toughness - x.toughness);
  for (const b of blockers) {
    const i = items.findIndex((it) => !it.evasive || b.flying);
    if (i >= 0) items.splice(i, 1);
  }
  return items.reduce((n, it) => n + it.p, 0);
}

export interface AttackPlan { attackers: Array<{ id: ObjId; defender: string }>; /** why: for tests and telemetry */ notes: string[] }

/** The declaration for `seat` from the legal declareAttackers action: who attacks whom, possibly nobody. */
export function planAttack(a: LegalAction, state: GameState, ctx: EngineContext, seat: PlayerId, opts: { ledger?: TableLedger; profile?: DeckProfile } = {}): AttackPlan {
  const notes: string[] = [];
  const views = viewsOf(state, ctx);
  const me = state.players.find((p) => p.id === seat);
  const table = threatTable(state, ctx, seat, opts.profile);
  const pers = personalityOf(state, seat);
  const must = new Set(a.mustAttack ?? []);
  const cands = (a.attackers ?? []).map((c) => { const v = view(views, c.id); return v && c.defenders.length ? { c, att: toAtt(c.id, v) } : undefined; }).filter((x): x is { c: { id: ObjId; defenders: string[] }; att: Att } => !!x);
  if (!cands.length || !me) return { attackers: [], notes };
  const scores = attackTargetScores(state, ctx, seat, { ...opts, attackers: cands.map((x) => x.att.id), threat: table, personality: pers, views });
  const opponents = state.players.filter((p) => p.id !== seat && !p.hasLost);
  const lone = opponents.length === 1;
  const turn = state.turn.number;
  let threshold = ATTACK.threshold * pers.attackThreshold;
  if (turn > 6) threshold *= Math.max(0.55, 1 - 0.035 * (turn - 6)); // a table must not sit still forever
  if (table.iLead) threshold *= 0.75;
  if (lone) threshold *= 0.6;
  const relOf = (d: string): number => (lone ? 1 : table.byPlayer[d]?.rel ?? 0.3);
  const blockerCache: Record<string, Blk[]> = {};
  const blocks = (d: string): Blk[] => (blockerCache[d] ??= blockersOf(state, views, d));
  const chosen = new Map<ObjId, { defender: string; gain: number; locked: boolean }>();
  const sent: Record<string, number> = {};
  const playerDefenders = (c: { defenders: string[] }): string[] => { const pl = c.defenders.filter((d) => !d.startsWith("#")); return pl.length ? pl : c.defenders; };

  // 1. a kill: the best defender whose life the whole table of my attackers can take through its blockers (and whose death does not hand the game to the leader)
  const killable = opponents.filter((p) => scores[p.id] !== undefined).map((p) => ({ p, att: cands.filter((x) => x.c.defenders.includes(p.id)).map((x) => x.att) })).filter(({ p, att }) => att.length && damageThrough(att, blocks(p.id)) >= p.life && !killHandsToLeader(table, p.id)).sort((x, y) => scores[y.p.id] - scores[x.p.id]);
  let killed: PlayerId | undefined;
  if (killable.length) {
    const { p, att } = killable[0];
    const group: Att[] = [];
    for (const x of [...att].sort((u, v) => v.power - u.power)) { group.push(x); if (damageThrough(group, blocks(p.id)) >= p.life) break; }
    if (damageThrough(group, blocks(p.id)) >= p.life) {
      for (const g of group) chosen.set(g.id, { defender: p.id, gain: Infinity, locked: true });
      killed = p.id; sent[p.id] = group.length; notes.push(`kill ${p.id} with ${group.length}`);
    }
  }

  // 2. everyone else: the defender that is best for the attacker (its own gain + the preference for the player, less a step per attacker already sent), if the gain clears the bar
  const rest = cands.filter((x) => !chosen.has(x.att.id)).sort((x, y) => y.att.power - x.att.power);
  for (const { c, att } of rest) {
    let best: { d: string; gain: number; total: number } | undefined;
    for (const d of playerDefenders(c)) {
      const isPlayer = !d.startsWith("#");
      const gain = isPlayer ? gainOf(att, blocks(d), relOf(d)) : 0;
      const pref = isPlayer ? (scores[d] ?? 0) - (table.leader === d && table.dominant ? 0 : ATTACK.spreadStep * pers.spread * (sent[d] ?? 0)) : -1;
      const total = gain + ATTACK.preferWeight * pref * 2; // the preference is on a 0..1.5 scale, the gain on a "cards" scale
      if (!best || total > best.total + 1e-9) best = { d, gain, total };
    }
    if (!best) continue;
    if (best.gain >= threshold || must.has(att.id)) { chosen.set(att.id, { defender: best.d, gain: best.gain, locked: false }); sent[best.d] = (sent[best.d] ?? 0) + 1; }
    else notes.push(`${att.id} stays: gain ${best.gain.toFixed(2)} < ${threshold.toFixed(2)}`);
  }

  // 3. do not leave the seat open to the counter-attack: call back the least valuable attackers while the exposure at home is too high
  const attacking = (): ObjId[] => [...chosen.keys()];
  const homeBlockers = (): Blk[] => {
    const going = new Set(attacking().filter((id) => !cands.find((x) => x.att.id === id)?.att.vigilance));
    return blockersOf(state, views, seat).filter((b) => !going.has(b.v.id));
  };
  // blockersOf skips tapped creatures: the attackers are still untapped now, so it lists every untapped creature of the seat; the ones that go (without vigilance) are removed above
  const limit = ATTACK.danger * Math.max(1, me.life);
  const base = exposure(state, views, seat, blockersOf(state, views, seat), killed, table.leader);
  for (;;) {
    const expo = exposure(state, views, seat, homeBlockers(), killed, table.leader);
    if (expo < limit || expo <= base) break;
    const drop = [...chosen.entries()].filter(([id, x]) => !x.locked && !must.has(id)).sort((x, y) => x[1].gain - y[1].gain)[0];
    if (!drop) break;
    chosen.delete(drop[0]); notes.push(`${drop[0]} called back: exposure ${expo.toFixed(1)} >= ${limit.toFixed(1)}`);
  }
  return { attackers: attacking().map((id) => ({ id, defender: chosen.get(id)!.defender })), notes };
}
