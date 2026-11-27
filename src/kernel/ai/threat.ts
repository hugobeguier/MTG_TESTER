// THREAT MODEL of the kernel AI (pure, deterministic): how dangerous is each player to the AI seat and to the table, from PUBLIC information only (battlefield, graveyard,
// exile, command zone, life, hand SIZE, mana sources) - never a hidden hand or library. Built on the same permanent values and ability shapes as evaluate.ts.
// A player who is behind (little mana, a small board, few cards) scores LOW even at a low life total: life only adds a small position term. `leader` is the
// strongest opponent. Used by attack.ts (whom to attack, whether to attack), plan.ts (removal / bounce targets) and counter.ts (whose spells to counter).
import { effectiveViews, type ObjectView } from "../engine/legal";
import type { EngineContext, GameState, ObjId, PlayerId } from "../engine/types";
import { hash01 } from "./personality";
import { permanentValue } from "./evaluate";
import type { DeckProfile } from "./profile";
import { shapeOf } from "./shape";

export interface PlayerThreat {
  id: PlayerId;
  /** absolute threat (about: board value + engines + mana + cards + pressure on the seat) */
  threat: number;
  /** threat relative to the strongest opponent of the seat (never below the floor, so a quiet early table has no real leader): 0..1 */
  rel: number;
  /** threat + a small life term: who is ahead overall */
  position: number;
  parts: { board: number; engines: number; mana: number; hand: number; commander: number; pressure: number; life: number };
}

export interface ThreatTable {
  seat: PlayerId;
  byPlayer: Record<PlayerId, PlayerThreat>;
  /** the opponent with the best position (undefined: no living opponent) */
  leader?: PlayerId;
  /** the living opponents, strongest first */
  ranking: PlayerId[];
  /** the seat's own threat (public information only), to tell whether the seat is itself the leader */
  mine: number;
  /** the seat is ahead of every opponent */
  iLead: boolean;
  /** the leader clearly stands out (at least a quarter more threat than the next opponent, or the only opponent): only then is it "the leader" for spreading attacks and for the kill rule */
  dominant: boolean;
}

/** below this a table has no real leader yet (turn-1 boards): relative threat is measured against max(strongest opponent, FLOOR) */
export const THREAT_FLOOR = 10;

const lifeTerm = (life: number): number => 0.06 * Math.max(0, Math.min(life, 40));

function hasMana(v: ObjectView): boolean { return v.abilities.some((a) => a.kind === "mana"); }

/** threat of every living player toward `seat`; `profile` = the seat's OWN deck profile (engine pieces of its own deck, which it knows) */
export function threatTable(state: GameState, ctx: EngineContext, seat: PlayerId, profile?: DeckProfile): ThreatTable {
  let views: Record<ObjId, ObjectView> = {};
  try { views = effectiveViews(state, ctx, state.battlefield); } catch { views = {}; }
  const me = state.players.find((p) => p.id === seat);
  const myLife = Math.max(1, me?.life ?? 20);
  const ownEngines = new Set(profile?.engines ?? []);
  const raw: Record<PlayerId, PlayerThreat> = {};
  for (const p of state.players) {
    if (p.hasLost) continue;
    let board = 0, engines = 0, lands = 0, manaPerm = 0, power = 0, evasive = 0, commander = 0, pressure = 0;
    for (const id of state.battlefield) {
      const o = state.objects[id], v = views[id];
      if (!o || !v || o.controller !== p.id) continue;
      const isLand = v.types.includes("land");
      if (isLand) lands++;
      if (!isLand || v.types.includes("creature")) board += permanentValue(v);
      if (!isLand && hasMana(v)) manaPerm++;
      const sh = shapeOf(ctx.cards(o.cardName));
      if (sh.drawEngine) engines += 1.5;
      if (sh.tokenMaker) engines += 1;
      if (sh.recursionEngine) engines += 1.5;
      if (sh.deathPayoff) engines += 1;
      if (sh.castPayoff) engines += 0.8;
      if (p.id === seat && ownEngines.has(o.cardName)) engines += 0.8;
      if (v.types.includes("planeswalker")) engines += 0.15 * (v.loyalty ?? 0);
      if (v.types.includes("creature") && !v.keywords.includes("defender")) {
        const pw = Math.max(0, Number(v.power ?? 0));
        power += pw;
        if (v.keywords.includes("flying") || v.keywords.includes("can't be blocked") || v.keywords.includes("unblockable")) evasive += pw;
        else if (v.keywords.includes("menace") || v.keywords.includes("trample")) evasive += 0.5 * pw;
      }
      if (o.isCommander) commander += 0.5 + 0.15 * Math.max(0, Number(v.power ?? 0));
    }
    for (const id of p.command) if (state.objects[id]?.isCommander) commander += 1; // a commander that can be (re)cast
    for (const [cid, n] of Object.entries(state.commanderDamage?.[seat] ?? {})) if (state.objects[cid]?.owner === p.id) commander += 0.25 * n;
    // a recursion engine with a graveyard to bring back (the graveyard is public)
    if (p.graveyard.length && state.battlefield.some((id) => { const o = state.objects[id]; return !!o && o.controller === p.id && shapeOf(ctx.cards(o.cardName)).recursionEngine; })) engines += 1;
    const mana = 0.7 * lands + 0.9 * manaPerm;
    const hand = 0.45 * Math.min(p.hand.length, 7) + 0.1 * Math.max(0, p.hand.length - 7);
    if (p.id !== seat) pressure = 6 * (power + evasive) / Math.max(8, myLife);
    const life = lifeTerm(p.life);
    const threat = 0.55 * board + engines + mana + hand + commander + pressure;
    raw[p.id] = { id: p.id, threat, rel: 0, position: threat + life, parts: { board: 0.55 * board, engines, mana, hand, commander, pressure, life } };
  }
  const opps = state.players.filter((p) => p.id !== seat && !p.hasLost);
  const maxOpp = Math.max(0, ...opps.map((p) => raw[p.id].threat));
  const denom = Math.max(maxOpp, THREAT_FLOOR);
  for (const p of opps) raw[p.id].rel = Math.min(1, raw[p.id].threat / denom);
  if (opps.length === 1) raw[opps[0].id].rel = 1; // a single living opponent is always "the" opponent
  const tie = (id: PlayerId): number => 0.001 * hash01(`${state.turn.number}:${seat}:${id}`);
  const ranking = opps.map((p) => p.id).sort((a, b) => raw[b].position + tie(b) - (raw[a].position + tie(a)));
  const mine = raw[seat]?.threat ?? 0;
  const dominant = ranking.length === 1 || (ranking.length > 1 && raw[ranking[0]].threat >= 1.25 * raw[ranking[1]].threat);
  return { seat, byPlayer: raw, ...(ranking.length ? { leader: ranking[0] } : {}), ranking, mine, dominant, iLead: !!ranking.length && (raw[seat]?.position ?? 0) >= raw[ranking[0]].position };
}

/**
 * Weight of each opponent in the seat's evaluation (evaluate.ts `opp` argument): damage or removal against a dangerous opponent is worth more, a benefit to one is worse.
 * Mean about 1 over the living opponents, clamped; undefined with a single opponent (nothing to tell apart: the evaluation stays exactly as it was).
 */
export function opponentWeights(table: ThreatTable): Record<PlayerId, number> | undefined {
  const ids = table.ranking;
  if (ids.length < 2) return undefined;
  const rels = ids.map((id) => Math.max(table.byPlayer[id].rel, 0.05));
  const mean = rels.reduce((a, b) => a + b, 0) / rels.length;
  const out: Record<PlayerId, number> = {};
  ids.forEach((id, i) => { out[id] = Math.max(0.4, Math.min(1.8, rels[i] / mean)); });
  return out;
}
