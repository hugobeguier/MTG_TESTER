// Read-only evaluation of the schema's closed vocabularies against a game state: object filters, quantities,
// predicates, player/object references. Unknown vocabulary throws Unsupported (never silently false/true).

import type { Cmp, ObjectFilter, Predicate, Quantity, PlayerRef, Zone } from "../schema";
import { linkedObjs } from "./links";
import { alive, apnap, attackerEntry, chars, defenderPlayer, isAttacking, isBlocking, isSummoningSick, manaCostOf, obj, opponentsOf, player, tryObj, Unsupported, type Run } from "./core";
import { hostOf, withCharsEpoch } from "./layers";
import { isAttachedToCreature, isEnchanted } from "./enchanted";
import { lookedLive, resultOf, savedObjs } from "./saved";
import type { CastInfo, LogEntry, ObjId, PlayerId } from "./types";
import { isObjId } from "./types";

/** What references resolve against. `Env` (interpreter) and trigger/timing contexts are all structurally compatible. */
export interface QCtx {
  controller: PlayerId;
  source?: ObjId;
  x?: number;
  targets?: Record<string, string[]>;
  chosen?: Record<string, string[]>;
  done?: string[];
  doneBy?: Record<string, string[]>;
  created?: string[];
  iterated?: string;
  eventObj?: string;
  eventPlayer?: PlayerId;
  /** cards this resolution exiled with a link: linked_exile means only these while it is set */
  linkedNow?: string[];
  /** attack batch: defenders attacked (attacked_defender) */
  defenders?: string[];
  amount?: number;
  lastLifeLost?: number;
  item?: { cast?: CastInfo; trigger?: import("./types").TriggerContext };
  cast?: CastInfo;
  /** the player being tested by players_count */
  thatPlayer?: PlayerId;
  /** who: "opponent" with several opponents: the one the controller chose (steps.ts __pick_opponent) */
  chosenOpponent?: PlayerId;
  /** saved-choice bookkeeping (saved.ts) */
  savedTs?: Record<string, number>;
  lastChosen?: string;
  looked?: string[];
  sacrificed?: string[];
}

export const SUPPORTED_FILTER_KEYS: ReadonlySet<string> = new Set([
  "types", "notTypes", "subtypes", "supertypes", "notSupertypes", "colors", "notColors", "controller", "owner", "zone", "colored",
  "another", "token", "tapped", "hasCounter", "mv", "mvParity", "power", "toughness", "named", "with", "anyOf", "notSubtypes", "without", "isCommander",
  "attacking", "unblocked", "blocking", "attackingYou", "attackingOpponent", "chosenType", "hasBasicLandType", "enteredThisTurn", "chosenColor", "sameNameAs", "sharesCreatureTypeWith", "sharesCardTypeWith", "manaCost", "sameName", "controllerDealtDamageBy", "attachedToCreature", "drawnThisTurn", "attachedTo", "withAttached", "targetsYouOrYourCreatures"
]);

export function cmp(a: number, c: Cmp, r: Run, q: QCtx): boolean {
  const b = evalQuantity(r, c.value, q);
  switch (c.op) { case "<": return a < b; case "<=": return a <= b; case "=": return a === b; case ">=": return a >= b; case ">": return a > b; }
}

const countersLeft = (c: Record<string, number> | undefined, kind: string): number => (kind === "any" ? Object.values(c ?? {}).reduce((a, b) => a + b, 0) : (c ?? {})[kind] ?? 0);

export function matchesFilter(r: Run, id: string, f: ObjectFilter, q: QCtx): boolean {
  for (const k of Object.keys(f)) if (!SUPPORTED_FILTER_KEYS.has(k)) throw new Unsupported(`filter:${k}`);
  if (f.anyOf && !f.anyOf.some((sub) => matchesFilter(r, id, sub, q))) return false;
  const o = tryObj(r, id);
  // last-known information: a permanent that left the battlefield (a token no longer exists) is judged on what it had ("if it had counters on it")
  if ((!o || o.zone !== "battlefield") && r.s.lki[id] && Object.keys(f).length === 1 && f.hasCounter) return countersLeft(r.s.lki[id].counters, f.hasCounter) > 0;
  if (!o) return false;
  // plain-field rejections first (they are repeated below): a sweep over a huge board then runs the layer pass only for the permanents that can still match
  if (f.zone && f.zone !== "any" && o.zone !== f.zone) return false;
  if (f.controller === "you" && o.controller !== q.controller) return false;
  if (f.controller === "opponent" && o.controller === q.controller) return false;
  if (f.owner === "you" && o.owner !== q.controller) return false;
  if (f.owner === "opponent" && o.owner === q.controller) return false;
  if (f.token !== undefined && !!o.token !== f.token) return false;
  const c = chars(r, id);
  const lcAll = (a: string[]) => a.map((x) => x.toLowerCase());
  if (f.zone && f.zone !== "any" && o.zone !== f.zone) return false;
  if (f.types) {
    for (const t of lcAll(f.types)) {
      if (t === "spell") { if (o.zone !== "stack") return false; }
      else if (t === "permanent") { if (o.zone !== "battlefield" && !(f.zone && f.zone !== "battlefield" && ["artifact", "creature", "enchantment", "land", "planeswalker", "battle"].some((x) => c.types.includes(x)))) return false; }
      else if (t === "card") { /* any card */ }
      else if (!c.types.includes(t)) return false;
    }
  }
  if (f.notTypes && lcAll(f.notTypes).some((t) => c.types.includes(t))) return false;
  // changeling: every creature type
  const changeling = c.keywords.includes("changeling") && c.types.includes("creature");
  const isCreatureType = (t: string) => (r.db ? r.db.creatureTypes().some((x) => x.toLowerCase() === t) : !["aura", "equipment", "vehicle", "saga", "food", "clue", "treasure", "forest", "island", "plains", "swamp", "mountain"].includes(t));
  if (f.subtypes && !lcAll(f.subtypes).every((t) => lcAll(c.subtypes).includes(t) || (changeling && isCreatureType(t)))) return false;
  if (f.notSubtypes && lcAll(f.notSubtypes).some((t) => lcAll(c.subtypes).includes(t))) return false;
  if (f.supertypes && !lcAll(f.supertypes).every((t) => c.supertypes.includes(t))) return false;
  if (f.notSupertypes && lcAll(f.notSupertypes).some((t) => c.supertypes.includes(t))) return false;
  const colorName: Record<string, string> = { W: "white", U: "blue", B: "black", R: "red", G: "green" };
  const hasColor = (x: string) => x.toLowerCase() === "colorless" ? c.colors.length === 0 : c.colors.some((k) => k === x || colorName[k] === x.toLowerCase() || k.toLowerCase() === x.toLowerCase());
  if (f.colors && !f.colors.every(hasColor)) return false;
  if (f.notColors && f.notColors.some(hasColor)) return false;
  if (f.colored !== undefined && (c.colors.length > 0) !== f.colored) return false;
  // "whose controller was dealt combat damage by this creature this turn" (Steel Hellkite): turnLog records combat damage dealt to players
  if (f.controllerDealtDamageBy !== undefined) {
    if (f.controllerDealtDamageBy !== "self") throw new Unsupported("filter:controllerDealtDamageBy=" + String(f.controllerDealtDamageBy));
    if (!r.s.turnLog.some((e) => e.type === "combat_damage_to_player" && e.player === o.controller && e.id === q.source)) return false;
  }
  if (f.controller === "you" && o.controller !== q.controller) return false;
  if (f.controller === "opponent" && o.controller === q.controller) return false;
  if (f.controller === "that_player") { const tp = q.thatPlayer ?? q.eventPlayer; if (!tp) throw new Unsupported("player_ref:that_player_missing"); if (o.controller !== tp) return false; } // "the player of the enclosing loop / event"
  if (f.controller === "active_player" && o.controller !== r.s.turn.active) return false;
  if (f.controller === "defending_player") { // "creatures defending player controls": the player the source creature attacks
    const at = q.source ? attackerEntry(r, q.source) : undefined;
    if (!at) return false; // outside combat there is no defending player: nothing matches
    if (o.controller !== defenderPlayer(r, at.defender)) return false;
  }
  if (f.controller === "enchanted_player") { const ap = q.source ? tryObj(r, q.source)?.attachedPlayer : undefined; if (!ap || o.controller !== ap) return false; } // "creatures enchanted player controls"
  if (f.owner === "you" && o.owner !== q.controller) return false;
  if (f.owner === "opponent" && o.owner === q.controller) return false;
  if (f.another && id === q.source) return false;
  if (f.token !== undefined && !!o.token !== f.token) return false;
  if (f.tapped !== undefined && o.tapped !== f.tapped) return false;
  if (f.hasCounter && !((f.hasCounter === "any" ? Object.values(o.counters).reduce((a, b) => a + b, 0) : o.counters[f.hasCounter]) > 0)) return false;
  if (f.isCommander !== undefined && !!o.isCommander !== f.isCommander) return false;
  if (f.hasBasicLandType !== undefined && c.subtypes.some((s) => ["plains", "island", "swamp", "mountain", "forest"].includes(s.toLowerCase())) !== f.hasBasicLandType) return false;
  if (f.enteredThisTurn !== undefined && r.s.turnLog.some((e) => e.type === "etb" && e.id === id) !== f.enteredThisTurn) return false;
  if (f.chosenColor) { const col = q.source ? tryObj(r, q.source)?.chosen?.color : undefined; const key = col ? ({ white: "W", blue: "U", black: "B", red: "R", green: "G" } as Record<string, string>)[col.toLowerCase()] ?? col.toUpperCase() : undefined; if (!key || !c.colors.some((x) => x === key || x.toLowerCase() === (col ?? "").toLowerCase())) return false; }
  if (f.sameNameAs) { const ref = resolveObjs(r, f.sameNameAs as string, q)[0]; const rn = ref ? (r.s.lki[ref]?.name ?? (tryObj(r, ref) ? chars(r, ref).name : undefined)) : undefined; if (!rn || rn !== c.name) return false; }
  if (f.sharesCreatureTypeWith) { const rs = resolveObjs(r, f.sharesCreatureTypeWith as string, q).flatMap((ref) => r.s.lki[ref]?.subtypes ?? (tryObj(r, ref) ? chars(r, ref).subtypes : [])); if (!c.subtypes.some((x) => rs.includes(x))) return false; }
  if (f.named && c.name.toLowerCase() !== f.named.toLowerCase()) return false;
  if (f.mv && !cmp(c.mv, f.mv, r, q)) return false;
  if (f.manaCost && !f.manaCost.includes(manaCostOf(r, o))) return false;
  if (f.sharesCardTypeWith) { const rs = resolveObjs(r, f.sharesCardTypeWith as string, q).flatMap((ref) => r.s.lki[ref]?.types ?? (tryObj(r, ref) ? chars(r, ref).types : [])); if (!c.types.some((x) => rs.includes(x))) return false; }
  if (f.mvParity && (c.mv % 2 === 1) !== (f.mvParity === "odd")) return false;
  if (f.power && (c.power === undefined || !cmp(c.power, f.power, r, q))) return false;
  if (f.toughness && (c.toughness === undefined || !cmp(c.toughness, f.toughness, r, q))) return false;
  if (f.attacking !== undefined && isAttacking(r, id) !== f.attacking) return false;
  if (f.blocking !== undefined && isBlocking(r, id) !== f.blocking) return false;
  if (f.unblocked !== undefined) { const at = attackerEntry(r, id); if (!at || (!at.blocked && at.blockers.length === 0 && r.s.turn.phase !== "declare_attackers") !== f.unblocked) return false; } // "unblocked attacker" (ninjutsu): attacking and never blocked
  if (f.attackingYou !== undefined || f.attackingOpponent !== undefined) {
    const dp = attackerEntry(r, id) ? defenderPlayer(r, attackerEntry(r, id)!.defender) : undefined;
    if (f.attackingYou !== undefined && (dp === q.controller) !== f.attackingYou) return false;
    if (f.attackingOpponent !== undefined && (dp !== undefined && dp !== q.controller) !== f.attackingOpponent) return false;
  }
  if (f.chosenType) {
    // "creature spells of the chosen type": the type remembered by the source (a permanent that chose it as it entered)
    const chosen = q.source ? tryObj(r, q.source)?.chosen?.type : undefined;
    if (!chosen || !lcAll(c.subtypes).includes(chosen.toLowerCase())) return false;
  }
  if (f.drawnThisTurn !== undefined && r.s.turnLog.some((e) => e.type === "draw" && e.id === id && (e.ts as number) >= o.timestamp) !== f.drawnThisTurn) return false; // still the same card object that was drawn (a later zone change gives it a newer timestamp)
  if (f.attachedToCreature !== undefined && isAttachedToCreature(r, id) !== f.attachedToCreature) return false;
  if (f.attachedTo !== undefined) { const me = tryObj(r, id); const h = me && hostOf(r, me); if (!h || !resolveObjs(r, f.attachedTo, q).includes(h.id)) return false; } // "Aura and Equipment attached to it"
  if (f.withAttached) { const wa = f.withAttached; if (!r.s.battlefield.some((aid) => { const a = r.s.objects[aid]; const ah = a && hostOf(r, a); return !!ah && ah.id === id && !(wa.another && aid === q.source) && matchesFilter(r, aid, { ...wa, another: undefined }, q); })) return false; } // "creature with another Aura attached to it"
  if (f.with && !lcAll(f.with).every((k) => (k === "modified" ? isModified(r, id) : k === "enchanted" ? isEnchanted(r, id) : k === "mana ability" ? c.abilities.some((a) => a.kind === "mana") : c.keywords.includes(k)))) return false;
  if (f.without && lcAll(f.without).some((k) => (k === "modified" ? isModified(r, id) : k === "enchanted" ? isEnchanted(r, id) : c.keywords.includes(k)))) return false;
  return true;
}

/** "Modified" (CR 700.9): a permanent with a counter on it, that is equipped, or that is enchanted by an Aura its controller controls. */
export function isModified(r: Run, id: ObjId): boolean {
  const o = tryObj(r, id);
  if (!o || o.zone !== "battlefield") return false;
  if (Object.values(o.counters).some((n) => n > 0)) return true;
  return r.s.battlefield.some((aid) => {
    const a = r.s.objects[aid];
    if (!a || a.attachedTo !== id) return false;
    const subs = chars(r, aid).subtypes.map((s) => s.toLowerCase());
    return subs.includes("equipment") || (subs.includes("aura") && a.controller === o.controller);
  });
}

/** Ids of objects in `zone` (battlefield by default) matching the filter. Library/hand/etc. span every player unless owner is set. */
export function objectsMatching(r: Run, f: ObjectFilter, q: QCtx, zoneDefault: Zone = "battlefield"): ObjId[] {
  // alternatives that name different zones ("a Dragon you control or a Dragon card in your hand"): each one is searched in its own zone
  if (f.anyOf?.some((s) => s.zone) && !f.zone) {
    const { anyOf, ...rest } = f;
    const seen = new Set<ObjId>();
    for (const sub of anyOf) for (const id of objectsMatching(r, { ...rest, ...sub }, q, zoneDefault)) seen.add(id);
    return [...seen];
  }
  const zone = f.zone && f.zone !== "any" ? f.zone : zoneDefault;
  let pool: ObjId[];
  if (f.zone === "any") pool = Object.keys(r.s.objects);
  else if (zone === "battlefield") pool = r.s.battlefield;
  else if (zone === "stack") pool = r.s.stack.map((i) => i.objectId).filter((x): x is string => !!x);
  else pool = r.s.players.flatMap((p) => p[zone as "hand" | "library" | "graveyard" | "exile" | "command"]);
  // one shared characteristics memo for the whole sweep: with N objects on the table each matchesFilter would otherwise open its own epoch (and a nested static such as "+1/+1 for each enchantment" would re-read all N objects every time: N x N)
  const ff = { ...f, zone: f.zone === "any" ? undefined : zone };
  return withCharsEpoch(r, () => pool.filter((id) => matchesFilter(r, id, ff, q)));
}

// ---------------------------------------------------------------- references

export function resolvePlayers(r: Run, ref: PlayerRef | undefined, q: QCtx): PlayerId[] {
  switch (ref ?? "you") {
    case "you": return [q.controller];
    case "each_player": return apnap(r).map((p) => p.id);
    case "each_opponent": return apnap(r).filter((p) => p.id !== q.controller).map((p) => p.id);
    case "opponent": {
      const o = opponentsOf(r, q.controller);
      if (q.chosenOpponent) return o.some((p) => p.id === q.chosenOpponent) ? [q.chosenOpponent] : []; // chosen earlier in this resolution; gone since: nobody
      if (o.length !== 1) throw new Unsupported("player_ref:opponent_multiplayer", '"opponent" is ambiguous with more than one opponent');
      return [o[0].id];
    }
    case "target_player": {
      const ids = Object.values(q.targets ?? {}).flat().filter((t) => !isObjId(t));
      if (!ids.length) throw new Unsupported("player_ref:target_player_missing", "no player target chosen");
      // A target slot may contain several players (Scheming Symmetry, Priest of Forgotten Gods).
      // Steps whose `who` is target_player apply to each selected player, in target order.
      return [...new Set(ids)];
    }
    case "controller_of_target":
    case "owner_of_target": {
      // no target slot: an Aura's ability says "its controller" about the permanent it is attached to ("Whenever enchanted land is tapped for mana, its controller adds ...")
      const t = Object.values(q.targets ?? {}).flat().find((x) => isObjId(x)) ?? (q.source ? tryObj(r, q.source)?.attachedTo : undefined) ?? q.eventObj; // no target and nothing attached: the object of the triggering event (Edric: "its controller may draw")
      if (!t) throw new Unsupported("player_ref:target_missing");
      const lk = r.s.lki[t];
      if (lk) return [ref === "controller_of_target" ? lk.controller : lk.owner];
      const o = tryObj(r, t);
      if (!o) return []; // target gone
      return [ref === "controller_of_target" ? o.controller : o.owner];
    }
    case "owner_of_linked_exile": { const own = resolveObjs(r, "linked_exile", q).map((id) => tryObj(r, id)?.owner).filter((x): x is string => !!x); return [...new Set(own)]; }
    case "gift_recipient": {
      const g = (q.cast ?? q.item?.cast ?? (q.source ? tryObj(r, q.source)?.cast : undefined))?.giftTo; // a permanent keeps how it was cast
      return g && alive(r).some((p) => p.id === g) ? [g] : [];
    }
    case "that_player":
      if (q.thatPlayer) return [q.thatPlayer];
      if (q.eventPlayer) return [q.eventPlayer];
      throw new Unsupported("player_ref:that_player_missing");
  }
}

export function resolveObjs(r: Run, ref: string | undefined, q: QCtx): string[] {
  if (!ref) return [];
  if (ref === "__c" && q.item?.trigger?.delayedObjectTs) return (q.targets?.__c ?? []).filter(id => tryObj(r, id)?.timestamp === q.item!.trigger!.delayedObjectTs![id]);
  if (/^(t\d+|__c|__e)$/.test(ref)) return q.targets?.[ref] ?? [];
  switch (ref) {
    case "self": return q.source ? [q.source] : [];
    case "commander": return Object.values(r.s.objects).filter((o) => o.isCommander && o.owner === q.controller).map((o) => o.id);
    case "enchanted":
    case "equipped": { const so = q.source ? tryObj(r, q.source) : undefined; const h = so && hostOf(r, so); if (h) return [h.id]; const bound = so?.auraTarget ?? (q.source ? r.s.lki[q.source]?.attachedTo : undefined); return bound && tryObj(r, bound) ? [bound] : []; }
    case "chosen": return savedObjs(r, { ...q, chosen: q.chosen ?? {} }, "chosen");
    case "sacrificed": return q.sacrificed ?? [];
    case "looked_cards":
    case "rest_of_looked_cards": return lookedLive(r, { ...q, chosen: q.chosen ?? {} });
    case "linked_exile": {
      const trigger = q.item?.trigger;
      if (trigger?.lki && trigger.eventObj === q.source) return (trigger.lki.linkedExile ?? []).filter(entry => tryObj(r, entry.id)?.zone === "exile" && tryObj(r, entry.id)?.timestamp === entry.ts).map(entry => entry.id);
      const all = linkedObjs(r, q.source); return q.linkedNow === undefined ? all : all.filter((id) => q.linkedNow!.includes(id)); }
    case "event_object": return q.eventObj ? [q.eventObj] : [];
    case "vote_winners": return q.chosen && "vote_winners" in q.chosen ? savedObjs(r, { ...q, chosen: q.chosen }, "vote_winners") : [];
    case "created": return q.created ?? [];
    case "iterated": return q.iterated ? [q.iterated] : [];
    default:
      if (q.chosen && ref in q.chosen) return savedObjs(r, { ...q, chosen: q.chosen }, ref);
      throw new Unsupported(`ref:${ref}`);
  }
}

// ---------------------------------------------------------------- quantities

export function evalQuantity(r: Run, qy: Quantity, q: QCtx): number {
  if (typeof qy === "number") return qy;
  if ("math" in qy) {
    const a = qy.args.map((x) => evalQuantity(r, x, q));
    switch (qy.math) {
      case "+": return a.reduce((x, y) => x + y, 0);
      case "-": return a.slice(1).reduce((x, y) => x - y, a[0] ?? 0);
      case "*": return a.reduce((x, y) => x * y, 1);
      case "min": return Math.min(...a);
      case "max": return Math.max(...a);
      case "div_down": return Math.floor(a[0] / a[1]);
      case "div_up": return Math.ceil(a[0] / a[1]);
    }
  }
  switch (qy.ref) {
    case "X": return q.x ?? 0;
    case "count": return objectsMatching(r, qy.of, q).length;
    case "damage_taken_this_turn": { const who = resolvePlayers(r, qy.who, q)[0]; return r.s.turnLog.filter((e) => e.type === "damage_to_player" && e.player === who).reduce((n, e) => n + (e.amount ?? 0), 0); }
    case "saved_count": { // cards of a saved list (or the copy a delayed trigger kept) that are still in the zone
      const ids = q.chosen?.[qy.list] ?? q.targets?.["__l_" + qy.list] ?? [];
      return ids.filter((id) => isObjId(id) && tryObj(r, id)?.zone === (qy.zone ?? "exile")).length;
    }
    case "stat": {
      const ids = resolveObjs(r, qy.of, q);
      if (!ids.length) return 0;
      const lk = r.s.lki[ids[0]];
      if (lk && tryObj(r, ids[0])?.zone !== "battlefield") return qy.stat === "power" ? lk.power ?? 0 : qy.stat === "toughness" ? lk.toughness ?? 0 : lk.mv;
      if (!tryObj(r, ids[0])) return 0;
      const c = chars(r, ids[0]);
      return qy.stat === "power" ? c.power ?? 0 : qy.stat === "toughness" ? c.toughness ?? 0 : c.mv;
    }
    case "counters": {
      { const gone = typeof qy.on === "string" && /^(event_object|sacrificed|self)$/.test(qy.on) ? resolveObjs(r, qy.on, q)[0] : undefined; const l = gone ? r.s.lki[gone] : undefined; const cur = gone ? tryObj(r, gone) : undefined; if (l && cur?.zone !== "battlefield" && !(cur && (cur.counters[qy.kind] ?? 0) > 0)) return countersLeft(l.counters, qy.kind); }
      if (["you", "opponent", "each_opponent", "each_player", "target_player", "controller_of_target", "owner_of_target", "that_player"].includes(qy.on as string)) {
        // counters on a player (experience): the total over the players the reference names
        return resolvePlayers(r, qy.on as PlayerRef, q).reduce((n, pid) => n + (qy.kind === "any" ? Object.values(player(r, pid).counters ?? {}).reduce((a, b) => a + b, 0) : player(r, pid).counters?.[qy.kind] ?? 0), 0);
      }
      const ids = resolveObjs(r, qy.on, q);
      const o = ids[0] ? tryObj(r, ids[0]) : undefined;
      if (!o) return 0;
      return qy.kind === "any" ? Object.values(o.counters).reduce((a, b) => a + b, 0) : o.counters[qy.kind] ?? 0;
    }
    case "life_lost_this_way": return q.lastLifeLost ?? 0;
    case "step_result": { const n = resultOf({ chosen: q.chosen ?? {} }, qy.step); if (n === undefined) throw new Unsupported("quantity:step_result", `step ${qy.step} left no numeric result`); return n; }
    case "event_amount": return q.amount ?? 0;
    case "life_total": return player(r, resolvePlayers(r, qy.who, q)[0]).life;
    case "starting_life": return 40;
    case "life_gained_this_turn": { const who = resolvePlayers(r, qy.who, q); return r.s.turnLog.filter((e) => e.type === "gain_life" && e.player !== undefined && who.includes(e.player)).reduce((a, e) => a + (e.amount ?? 0), 0); }
    case "count_this_turn": return countLog(r, qy.event, q, qy.filter, qy.actor).length;
    case "greatest":
    case "sum": {
      const vals = objectsMatching(r, qy.of, q).map((id) => { const c = chars(r, id); return qy.stat === "power" ? c.power ?? 0 : qy.stat === "toughness" ? c.toughness ?? 0 : qy.stat === "mana_value" ? c.mv : (() => { throw new Unsupported(`quantity:${qy.ref}.${qy.stat}`); })(); });
      return qy.ref === "sum" ? vals.reduce((a, b) => a + b, 0) : Math.max(0, ...vals);
    }
    case "players_count": {
      // "the number of opponents who ...": each player of `who` is tested with `where` read as "that player"
      const w = (qy as unknown as { where?: Predicate }).where;
      return resolvePlayers(r, (qy as unknown as { who: PlayerRef }).who, q).filter((pid) => !w || evalPredicate(r, w, { ...q, thatPlayer: pid })).length;
    }
    case "opponents_count": return opponentsOf(r, q.controller).length;
    // Karn deck: lands with different names; the mana spent to cast a spell; the clones of a multikicker option that were paid (castopts.castOptionsOf)
    case "distinct_names": return new Set(objectsMatching(r, qy.of, q).map((id) => chars(r, id).name)).size;
    case "mana_spent": { const o = resolveObjs(r, qy.of, q)[0]; const cast = o ? (tryObj(r, o)?.cast ?? q.cast) : q.cast; return cast?.spent?.length ?? 0; }
    case "times_kicked": { const cast = q.cast ?? q.item?.cast; return (cast?.paid ?? []).filter((t) => t.includes("~")).length; }
    case "commander_colors": return player(r, q.controller).colorIdentity.filter((c) => "WUBRG".includes(c)).length;
    case "devotion": {
      // mana symbols of the given colors among the mana costs of permanents you control (hybrid symbols count for each color they show)
      const colors = ([] as string[]).concat((qy as unknown as { color: string | string[] }).color).map((c) => c.toUpperCase());
      let n = 0;
      for (const id of r.s.battlefield) {
        const o = r.s.objects[id];
        if (o.controller !== q.controller) continue;
        for (const sym of manaCostOf(r, o).matchAll(/{([^}]*)}/g)) if (sym[1].split("/").some((part) => colors.includes(part))) n++;
      }
      return n;
    }
    default: throw new Unsupported(`quantity:${(qy as { ref: string }).ref}`);
  }
}

// ---------------------------------------------------------------- turn log

export const EVENT_TO_LOG: Record<string, string> = { gain_life: "gain_life", lose_life: "lose_life", token_created: "token_created", cast: "cast", etb: "etb", dies: "dies", draw: "draw", discard: "discard", sacrifice: "sacrifice", mill: "mill", excess_damage: "excess_damage" };

export function countLog(r: Run, event: string, q: QCtx, filter?: ObjectFilter, actor?: PlayerRef): LogEntry[] {
  const type = EVENT_TO_LOG[event];
  if (!type) throw new Unsupported(`event:${event}`, `the engine does not log "${event}" events`);
  const actors = actor ? (actor === "opponent" ? opponentsOf(r, q.controller).map((p) => p.id) : resolvePlayers(r, actor, q)) : undefined; // "an opponent" as the actor of a past event: any opponent
  return r.s.turnLog.filter((e) => {
    if (e.type !== type) return false;
    if (actors && (!e.player || !actors.includes(e.player))) return false;
    if (filter) {
      const f = filter;
      if (f.types && !f.types.every((t) => (e.types ?? []).includes(t.toLowerCase()))) return false;
      if (f.notTypes && f.notTypes.some((t) => (e.types ?? []).includes(t.toLowerCase()))) return false;
      if (f.token !== undefined && !!e.token !== f.token) return false;
      // the entry's player is the controller of the object when it entered / died ("under your control")
      if (f.controller === "you" && e.player !== q.controller) return false;
      if (f.controller === "opponent" && (e.player === undefined || e.player === q.controller)) return false;
      const extra = Object.keys(f).filter((k) => !["types", "notTypes", "token", "controller"].includes(k) || (k === "controller" && f.controller !== "you" && f.controller !== "opponent"));
      if (extra.length) throw new Unsupported(`filter:${extra[0]}@turn_log`);
    }
    return true;
  });
}

// ---------------------------------------------------------------- predicates

const MAIN_PHASES = ["precombat_main", "postcombat_main"];

export function evalPredicate(r: Run, p: Predicate, q: QCtx): boolean {
  if ("all" in p) return p.all.every((x) => evalPredicate(r, x, q));
  if ("any" in p) return p.any.some((x) => evalPredicate(r, x, q));
  if ("not" in p) return !evalPredicate(r, p.not, q);
  if ("unsupported" in p) throw new Unsupported("predicate:unsupported", `unsupported predicate: ${p.unsupported}`);
  const cast = q.cast ?? q.item?.cast ?? (q.source ? tryObj(r, q.source)?.cast : undefined);
  switch (p.check) {
    case "cast_during": {
      if (!cast) throw new Unsupported("predicate:cast_during", "cast_during evaluated on something that was not cast");
      // "your_main" = "during your main phase": a main phase of the caster's OWN turn (every Addendum card reads this way);
      // "main" = "a main phase" of any player's turn
      const own = cast.activePlayer === cast.caster;
      switch (p.phase) {
        case "main": return MAIN_PHASES.includes(cast.phase);
        case "your_main": return MAIN_PHASES.includes(cast.phase) && own;
        case "combat": return ["beginning_of_combat", "combat", "declare_attackers", "declare_blockers", "first_strike_damage", "combat_damage", "end_of_combat"].includes(cast.phase);
        case "your_turn": return own;
        case "opponent_turn": return !own;
        case "end_step": return cast.phase === "end_step";
      }
      return false;
    }
    case "kicked":
    case "paid_additional_cost":
    case "cast_with": {
      if (!cast) return false; // something that was not cast (a token copy, a reanimated creature) was not kicked / cast with anything: "if it was kicked" is false for it (Thieving Skydiver copied by Extravagant Replication)
      const paid = cast.paid ?? [];
      const opt = (p as { option?: string }).option;
      if (opt !== undefined) return paid.includes(opt);
      if (p.check === "kicked") return paid.includes("kicker");
      return ["additional", "kicker", "gift"].some((k) => paid.includes(k));
    }
    case "mana_spent": {
      if (!cast) throw new Unsupported("predicate:mana_spent", "mana_spent evaluated on something that was not cast");
      const n = (cast.spent ?? []).filter((c) => c === p.color).length;
      return p.cmp ? cmp(n, p.cmp, r, q) : n >= 1;
    }
    case "cast_same_name_before": { // this resolving spell's own cast is in the record, so "another" means two or more
      const nm = q.source ? (tryObj(r, q.source) ? chars(r, q.source).name : r.s.lki[q.source]?.name) : undefined;
      return !!nm && (r.s.castNames?.[q.controller] ?? []).filter((n) => n === nm).length >= 2;
    }
    case "cast_from": if (!cast) throw new Unsupported("predicate:cast_from"); return cast.from === p.zone;
    case "turn_is": return (r.s.turn.active === q.controller) === (p.whose === "yours");
    case "phase_is": return p.phase === "main" as string ? MAIN_PHASES.includes(r.s.turn.phase) : r.s.turn.phase === p.phase;
    case "controls": {
      const ids = objectsMatching(r, { ...p.filter, controller: p.filter.controller ?? "you" }, q);
      // sameName: the objects must share one name ("three lands with the same name"): the size of the biggest group counts
      const n = p.filter.sameName ? Math.max(0, ...Object.values(ids.reduce<Record<string, number>>((m, i) => { const nm = chars(r, i).name; m[nm] = (m[nm] ?? 0) + 1; return m; }, {}))) : ids.length;
      return p.count ? cmp(n, p.count, r, q) : n >= 1;
    }
    case "life": { if (p.who === "opponent") return opponentsOf(r, q.controller).some((o) => cmp(o.life, p.cmp, r, q)); const ps = resolvePlayers(r, p.who, q); return ps.length > 0 && ps.every((id) => cmp(player(r, id).life, p.cmp, r, q)); }
    case "zone_count": {
      const z = p.zone;
      const countOf = (id: PlayerId): number => z === "battlefield" ? objectsMatching(r, { ...p.filter, controller: id === q.controller ? "you" : "that_player" }, { ...q, thatPlayer: id }).length : (player(r, id)[z as "hand"] as ObjId[]).filter((o) => !p.filter || matchesFilter(r, o, p.filter, q)).length;
      if (p.who === "opponent") return opponentsOf(r, q.controller).some((o) => cmp(countOf(o.id), p.cmp, r, q)); // "an opponent has eight or more cards in their graveyard": any one opponent
      let n = 0;
      for (const id of resolvePlayers(r, p.who, q)) n += countOf(id);
      return cmp(n, p.cmp, r, q);
    }
    case "did_this_turn": { const n = countLog(r, p.event, q, undefined, p.actor).length; return p.cmp ? cmp(n, p.cmp, r, q) : n >= 1; }
    case "nth_this_turn": return countLog(r, p.event, q, p.filter, p.actor).length === p.n;
    case "compare": return cmp(evalQuantity(r, p.left, q), p.cmp, r, q);
    case "stat": {
      const ids = resolveObjs(r, p.of, q);
      if (!ids[0] || !tryObj(r, ids[0])) return false;
      { const m = /^([a-z]+)_counters$/.exec(p.stat); if (m) return cmp(tryObj(r, ids[0])!.counters[m[1]] ?? 0, p.cmp, r, q); }
      if (p.stat === "class_level") return cmp(tryObj(r, ids[0])!.classLevel ?? 1, p.cmp, r, q); // a Class's level (CR 716)
      if (p.stat === "city_blessing") return cmp(r.s.players.find((x) => x.id === tryObj(r, ids[0])!.controller)?.citysBlessing ? 1 : 0, p.cmp, r, q); // "unless you have the city's blessing" (Wayward Swordtooth)
      if (p.stat === "monarch_exists") return cmp(r.s.monarch !== undefined ? 1 : 0, p.cmp, r, q); // "if there is no monarch" (Crown of Gondor)
      if (p.stat === "controller_is_monarch") return cmp(r.s.monarch !== undefined && r.s.monarch === tryObj(r, ids[0])!.controller ? 1 : 0, p.cmp, r, q);
      if (p.stat === "power" || p.stat === "toughness" || p.stat === "mana_value") return cmp(evalQuantity(r, { ref: "stat", of: p.of, stat: p.stat }, q), p.cmp, r, q);
      if (p.stat === "was_cast") return cmp(tryObj(r, ids[0])!.cast ? 1 : 0, p.cmp, r, q); // "if you cast it" (Tiamat): the permanent keeps how it was cast
      if (p.stat === "entered_this_turn") return cmp(r.s.turnLog.some((e) => e.type === "etb" && e.id === ids[0]) ? 1 : 0, p.cmp, r, q); // "as long as it entered this turn" (Zurgo and Ojutai), the same turn-log test as the enteredThisTurn filter
      if (p.stat === "card_types_in_your_graveyard") { // delirium (CR 702.131): the number of card types among the cards in the controller's graveyard
        const types = new Set<string>(); for (const id of r.s.players.find((x) => x.id === q.controller)?.graveyard ?? []) for (const t of chars(r, id).types) types.add(t === "tribal" ? "kindred" : t);
        return cmp(types.size, p.cmp, r, q);
      }
      throw new Unsupported(`predicate:stat.${p.stat}`);
    }
    case "matches": { const ids = resolveObjs(r, p.obj, q); const flt = p.filter.zone || !p.filter.types?.includes("permanent") ? p.filter : { ...p.filter, zone: "any" as const }; /* a named object is judged where it is: "if it is a permanent card" for a revealed library card (Chaos Warp) */
      return ids.length > 0 && ids.every((id) => matchesFilter(r, id, flt, q)); }
    case "source_state": {
      const o = q.source ? tryObj(r, q.source) : undefined;
      if (p.state === "on_battlefield") return !!o && o.zone === "battlefield";
      if (p.state === "tapped") return !!o && o.tapped;
      if (p.state === "attacking") return !!o && isAttacking(r, o.id);
      if (p.state === "equipped") return !!o && o.zone === "battlefield" && isAttachedToCreature(r, o.id); // The Aetherspark: "as long as it is attached to a creature" (the source is the Equipment itself)
      throw new Unsupported(`predicate:source_state.${p.state}`);
    }
    case "turn_number": {
      // "your Nth turn of the game" is judged during your own turns only ("you can't cast this during your first, second, or third turns")
      if (p.scope === "yours") return r.s.turn.active === q.controller && cmp(turnsTakenBy(r, q.controller), p.cmp, r, q);
      return cmp(r.s.turn.number, p.cmp, r, q);
    }
    case "attacked_opponent_has_more_life": {
      if (!q.defenders) throw new Unsupported("predicate:attacked_opponent_has_more_life", "outside an attack trigger");
      const opps = opponentsOf(r, q.controller);
      return q.defenders.some((d) => { const o = opps.find((x) => x.id === d); return !!o && opps.some((x) => x.id !== o.id && x.life < o.life); });
    }
    case "attacked_defender": {
      const ds = q.defenders;
      if (!ds) throw new Unsupported("predicate:attacked_defender", "attacked_defender outside an attack trigger");
      const mine = (d: string): boolean => d === q.controller || (p.defender === "you_or_your_planeswalkers" && isObjId(d) && tryObj(r, d)?.controller === q.controller);
      return p.who === "all" ? ds.every(mine) : p.who === "none" ? !ds.some(mine) : ds.some(mine);
    }
    case "chosen_is": {
      const so = q.source ? tryObj(r, q.source) : undefined;
      const ch = so?.chosen;
      const v = p.kind === "color" ? ch?.color : p.kind === "mode" ? ch?.mode : p.kind === "creature_type" ? ch?.type : p.kind === "card_type" ? ch?.cardType : p.kind === "basic_land_type" ? ch?.landType : ch?.name;
      return v !== undefined && v.toLowerCase() === p.value.toLowerCase();
    }
    case "step_done": {
      if (p.who !== undefined) { const who = resolvePlayers(r, p.who, q)[0]; return !!who && (q.doneBy?.[p.step] ?? []).includes(who); } // per-player loops: did THAT player do it
      return (q.done ?? []).includes(p.step);
    }
    case "name_matches": {
      // "has the same name as another creature you control or a creature card in your graveyard" (Guardian Project): the object itself never counts as its own match
      const subj = resolveObjs(r, p.obj, q)[0];
      if (!subj) return false;
      const nm = tryObj(r, subj) ? chars(r, subj).name : r.s.lki[subj]?.name;
      if (!nm) return false;
      return p.among.some((f) => objectsMatching(r, f, q).some((id) => id !== subj && chars(r, id).name === nm));
    }
    case "most_life": { const ps = resolvePlayers(r, p.who, q); const max = Math.max(...alive(r).map((x) => x.life)); return ps.every((id) => player(r, id).life === max); }
    default: throw new Unsupported(`predicate:${(p as { check: string }).check}`);
  }
}

/** How many turns this player has begun (the first turn of the game counts for its player). */
export function turnsTakenBy(r: Run, pid: PlayerId): number { return Math.max(r.s.turnsTaken?.[pid] ?? 0, r.s.turn.active === pid ? 1 : 0); }

export function isSick(r: Run, id: ObjId): boolean { return isSummoningSick(r, obj(r, id)); }

/** One side of a failed numeric condition, for the log: how many of what a player has ("p2 controls 4 lands"). */
export interface ConditionSide { n: number; player?: PlayerId; what?: string }
export interface ConditionFacts { op: string; left: ConditionSide; right: ConditionSide }

const sideOf = (r: Run, qy: Quantity, q: QCtx): ConditionSide => {
  const n = evalQuantity(r, qy, q);
  if (typeof qy === "object" && !("math" in qy) && qy.ref === "count") {
    const c = qy.of?.controller;
    const player = c === "you" ? q.controller : c === "that_player" ? (q.thatPlayer ?? q.eventPlayer) : undefined;
    const t = qy.of?.types?.[0]?.toLowerCase();
    return { n, ...(player ? { player } : {}), what: t ? (t === "spell" || t.endsWith("s") ? t : `${t}s`) : "permanents" };
  }
  return { n };
};

/** The numbers behind a "compare" condition (the intervening "if" of a trigger), to word WHY it is no longer true; undefined for any other predicate. */
export function conditionFacts(r: Run, p: Predicate, q: QCtx): ConditionFacts | undefined {
  if ("all" in p) { for (const sub of p.all) { try { if (!evalPredicate(r, sub, q)) return conditionFacts(r, sub, q); } catch { return undefined; } } return undefined; }
  if (!("check" in p) || p.check !== "compare") return undefined;
  try { return { op: p.cmp.op, left: sideOf(r, p.left, q), right: sideOf(r, p.cmp.value, q) }; } catch { return undefined; }
}
