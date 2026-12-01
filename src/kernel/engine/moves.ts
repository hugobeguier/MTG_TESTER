// step:move_card_zone, the general "put cards from anywhere to anywhere" step. Sources (first match wins):
//   target       object refs (t1, self, event_object, chosen...), as before
//   what         a saved list ("chosen", "found", ...), "rest_of_looked_cards" / "looked_cards", "top_of_library", "all" (a whole zone),
//                "graveyard_of_tN" (the graveyard of a targeted player) or "choose" (the player picks one matching `filter`)
//   moveFrom|from + who (+ moveCount | all)   the top N cards of those players' library / their whole graveyard, exile...
// Every move goes through moveObject: replacement effects (dies, leaves, enters, would-be-put-into-zone), zone-change events, a
// fresh timestamp (a card that changes zone is a new object). Cards put into a library: `position` top / bottom; `ordered:
// "any_order"` asks the controller for the order, `order: "random"` uses the seeded RNG. Only imported by steps.ts.

import type { ObjectFilter, Step, Zone } from "../schema";
import { chars, emit, label, moveObject, obj, player, shuffleInPlace, tryObj, Unsupported, type Run } from "./core";
import { evalQuantity, matchesFilter, resolveObjs, resolvePlayers } from "./query";
import { liveIds, saveList, setResult } from "./saved";
import { addLink } from "./links";
import { withForcedAuraHost } from "./aurahost";
import { attachTo } from "./attach";
import { placementSpec, readPlacement } from "./placement";
import { faceNames, defOf } from "./core";
import { revealUntil } from "./reveal7";
import { decide, type AskSpec, type StepResult, type StepSpec } from "./steps";
import type { Env, ObjId, PlayerId } from "./types";
import { isObjId } from "./types";

export const MOVE_FIELDS = ["target", "moveTo", "moveFrom", "from", "position", "tapped", "what", "who", "filter", "ordered", "order", "all", "moveCount", "saveAs", "shuffle", "withCounters", "entryCountersByType", "underControlOf", "faceDown", "faceUp", "linkExile", "transformed", "attackingAs", "excludeLatest", "reflexive", "until", "saveHitAs", "nthFromTop", "attachTo", "exileIfLeaves"];
/** `what` values the engine understands besides a saved-choice name. */
export const MOVE_WHAT_KINDS = ["choose", "all", "top_of_library", "rest_of_looked_cards", "looked_cards", "rest_of_revealed_cards", "revealed_cards", "chosen", "found"];
export const isMoveWhatSupported = (w: string): boolean => MOVE_WHAT_KINDS.includes(w) || /^graveyard_of_t\d+$/.test(w);

const ZONES = ["hand", "graveyard", "exile", "library", "battlefield", "command"] as const;

function zoneCards(r: Run, pid: PlayerId, zone: Zone): ObjId[] {
  if (zone === "battlefield") return r.s.battlefield.filter((id) => r.s.objects[id].controller === pid);
  if (!(ZONES as readonly string[]).includes(zone)) throw new Unsupported(`field:move_card_zone.from=${zone}`);
  return [...player(r, pid)[zone as "hand" | "graveyard" | "exile" | "library" | "command"]];
}

function targetPlayers(r: Run, env: Env, tid: string): PlayerId[] {
  return (env.targets[tid] ?? []).filter((x) => !isObjId(x));
}

/** The cards a source-form step moves (nothing is moved yet), or an ask for "choose". */
function sourceCards(r: Run, env: Env, step: Step): ObjId[] {
  const what = ((step.what === "rest_of_revealed_cards" ? "rest_of_looked_cards" : step.what === "revealed_cards" ? "looked_cards" : step.what) as string | undefined);
  const from = (step.from ?? step.moveFrom) as Zone | undefined;
  const filter = step.filter as ObjectFilter | undefined;
  const fits = (id: ObjId, owner: PlayerId) => !filter || matchesFilter(r, id, { ...filter, zone: undefined, owner: undefined, controller: undefined }, { ...env, controller: owner });

  if (step.target) { const t = resolveObjs(r, step.target as string, env).filter((id) => !from || tryObj(r, id)?.zone === from); return step.excludeLatest ? t.slice(0, -1) : t; }
  if (what && /^graveyard_of_t\d+$/.test(what)) {
    return targetPlayers(r, env, what.slice("graveyard_of_".length)).flatMap((p) => zoneCards(r, p, "graveyard"));
  }
  if (what === "top_of_library") return resolvePlayers(r, step.who ?? "you", env).flatMap((p) => player(r, p).library.slice(0, 1));
  if (what && what !== "all" && what !== "choose") {
    if (!isMoveWhatSupported(what) && !(what in env.chosen) && what !== "__c" && what !== "__e") throw new Unsupported(`field:move_card_zone.what=${what}`);
    const ids = resolveObjs(r, what, env).filter((id) => fits(id, tryObj(r, id)?.owner ?? env.controller));
    return from ? ids.filter((id) => tryObj(r, id)?.zone === from) : ids;
  }
  // zone form: a zone of some players (+ optional count from the top of a library)
  if (!from) throw new Unsupported("field:move_card_zone.from", "move_card_zone needs a source (target, what, or from + who)");
  const out: ObjId[] = [];
  for (const pid of resolvePlayers(r, step.who ?? "you", env)) {
    let cards = zoneCards(r, pid, from).filter((id) => fits(id, pid));
    if (step.until !== undefined) { // "exile cards from the top of your library until you exile a nonland card": the top cards down to and including the first match
      if (from !== "library") throw new Unsupported("field:move_card_zone.until", "until is only supported for a library");
      out.push(...revealUntil(r, env, step, pid));
      continue;
    }
    const all = what === "all" || step.all === true || step.moveCount === "all";
    if (!all && (from === "library" || step.moveCount !== undefined)) {
      const n = step.moveCount === undefined ? 1 : evalQuantity(r, step.moveCount as never, env);
      if (from !== "library") throw new Unsupported("field:move_card_zone.moveCount", "a count is only supported for a library (top cards)");
      cards = (step.position === "bottom" && step.moveTo !== "library" ? cards.slice(-n) : cards.slice(0, n));
    }
    out.push(...cards);
  }
  return out;
}

export const moveStep: StepSpec = {
  fields: MOVE_FIELDS,
  run: (r, ex, step, answer): StepResult => {
    const env = ex.env;
    const to = step.moveTo as Zone | undefined;
    if (!to || !(ZONES as readonly string[]).includes(to)) throw new Unsupported(`field:move_card_zone.moveTo=${String(to)}`);
    if (step.reflexive && typeof step.target === "string") {
      // "When you do, return target creature card ...": the reflexive trigger chooses its target NOW (after the earlier steps were done), not when the ability was put on the stack
      const spec = env.item.parts.flatMap((p) => p.specs).find((sp) => sp.id === step.target);
      if (spec) return { push: [{ ...step, target: undefined, reflexive: undefined, what: "choose", filter: spec.filter, moveFrom: spec.filter?.zone, who: "you" } as Step] };
    }
    if (step.what === "choose") {
      // "return a creature card from your graveyard": the player picks one matching the filter, then it moves
      const key = "__move_choice";
      return { push: [
        { kind: "choose", from: { ...(step.filter ?? {}), zone: step.filter?.zone ?? step.from ?? step.moveFrom }, count: 1, saveAs: key, who: step.who } as Step,
        { ...step, what: key, filter: undefined, who: step.who } as Step
      ] };
    }
    if (step.linkExile && to === "exile") env.linkedNow ??= [];
    let ids = liveIds(r, env, sourceCards(r, env, step)).filter((id) => { const o = tryObj(r, id); return !!o && (o.zone !== "stack" || ((to === "exile" || to === "library") && env.item.kind === "spell" && env.item.objectId === id)); }); // the resolving spell may exile ITSELF ("Exile Perch Protection") or put itself into a library (Approach of the Second Sun)

    // honest log lines instead of "No visible effect": the graveyard being exiled is empty (Bojuka Bog), or the saved card a delayed effect follows already left (Hellkite Courser)
    if (ids.length === 0) {
      const gy = typeof step.what === "string" ? /^graveyard_of_(t\d+)$/.exec(step.what) : null;
      if (gy) { for (const p of targetPlayers(r, env, gy[1])) emit(r, { type: "move_none", why: "empty_zone", player: p, zone: "graveyard", to }); }
      else if (!step.what && !step.target && step.who && step.all === true && (step.from ?? step.moveFrom) === "graveyard") { for (const p of resolvePlayers(r, step.who, env)) emit(r, { type: "move_none", why: "empty_zone", player: p, zone: "graveyard", to }); } // the zone form ("exile target player's graveyard": who + from + all), Angel of Finality
      else if (step.what === "__c" || step.target === "__c") emit(r, { type: "move_none", why: "gone", ids: (env.targets.__c ?? []).filter((id) => !!tryObj(r, id)), from: (step.from ?? step.moveFrom) as string | undefined });
      else { const tk = (typeof step.what === "string" && /^t\d+$/.test(step.what) ? step.what : typeof step.target === "string" && /^t\d+$/.test(step.target) ? step.target : undefined); if (tk) emit(r, { type: "move_none", why: "gone", targeted: true, ids: (env.targets[tk] ?? []).filter((id) => !!tryObj(r, id)) }); } // a chosen target that left / was put elsewhere (Parting Gust after the commander rule)
    }

    // ---- order of cards going to a library
    if (to === "library" && ids.length > 1) {
      if (step.ordered === "any_order" || step.order === "chosen") {
        const bottom = step.position === "bottom";
        const spec = placementSpec(env.controller,
          step.prompt ?? { title: `${label(r, env.source)}: order the cards`, instruction: bottom ? "Put the cards on the bottom of your library in the order you want (first = closest to the top of the bottom group)." : "Put the cards back on top of your library in the order you want (first = the next card you draw)." },
          ids.map((id) => ({ id, label: label(r, id) })), { to: "none", stack: bottom ? "bottom" : "top" });
        if (!answer) return { ask: spec };
        ids = readPlacement(spec, answer).top;
      } else if (step.order === "random") ids = shuffleInPlace(r, [...ids]);
    }

    // ---- who controls what enters the battlefield
    let controller = env.controller;
    if (to === "battlefield") {
      const zoneForm = !step.target && !!(step.what === "all" || step.what === "top_of_library" || step.moveFrom || step.from);
      if (step.underControlOf === "owner" || step.who === "owner_of_target") controller = "" as PlayerId; // "under its owner's control": each card enters under ITS owner (also when the card is not a target slot: "target": "self", a saved object)
      else if (typeof step.what === "string" && step.what in env.chosen && step.who && resolvePlayers(r, step.who, env).length > 1) controller = "" as PlayerId;
      else if (!zoneForm && step.who) { const ws = resolvePlayers(r, step.who, env); controller = ws.length > 1 ? ("" as PlayerId) : ws[0] ?? env.controller; } // "each player puts all cards they exiled this way onto the battlefield": each card enters under its owner's control (Living Death)
    }
    const counters = step.withCounters ? { [(step.withCounters as { kind: string }).kind]: evalQuantity(r, (step.withCounters as { count: never }).count, env) } : undefined;

    // the cards go to the library in order: first listed ends up on top (so top-bound cards are placed last-first)
    const placing = to === "library" && step.position !== "bottom" ? [...ids].reverse() : ids;
    const moved: ObjId[] = [];
    const shuffleOwners = new Set(ids.map((id) => obj(r, id).owner)); // read before the move: a token put into a library ceases to exist, but its owner still shuffles
    for (const id of placing) {
      const o = tryObj(r, id);
      if (!o || (o.zone === "stack" && !((to === "exile" || to === "library") && env.item.kind === "spell" && env.item.objectId === id))) continue;
      const names = step.transformed && !o.token ? faceNames(defOf(r, o)!) : [];
      if (step.transformed && to === "battlefield" && names.length < 2) continue; // only a double-faced card can enter transformed
      const fromZone = o.zone, wasToken = !!o.token;
      const entryCounters = { ...counters };
      for (const [type, kind] of Object.entries((step.entryCountersByType ?? {}) as Record<string, string>)) {
        if (chars(r, id).types.includes(type)) entryCounters[kind] = (entryCounters[kind] ?? 0) + 1;
      }
      const doMove = () => moveObject(r, id, to, { position: step.position as "top" | "bottom" | undefined, nthFromTop: step.nthFromTop as number | undefined, controller: to === "battlefield" ? (controller || o.owner) : undefined, tapped: !!step.tapped, counters: entryCounters, ...(names.length > 1 && to === "battlefield" ? { face: names[1] } : {}) });
      const attachHost = to === "battlefield" && typeof step.attachTo === "string" ? resolveObjs(r, step.attachTo, env)[0] : undefined; // "put onto the battlefield attached to enchanted creature"
      if (attachHost) withForcedAuraHost(attachHost, doMove); else doMove();
      const after = tryObj(r, id);
      if (attachHost && after?.zone === "battlefield" && !after.attachedTo) { const h = tryObj(r, attachHost); if (h) attachTo(r, after, h); } // an Equipment enters unattached and is then attached (an Aura was attached as it entered)
      if (after?.zone === to) {
        moved.push(id);
        // "return a land you control to its owner's hand": the same public line as the bounce step (no other event says a permanent went back to a hand)
        if (to === "hand" && fromZone === "battlefield" && !wasToken) emit(r, { type: "bounced", id });
        // "put one of them into your hand" (look at the top three): public that a card moved, not which (a "No visible effect" otherwise)
        if (to === "hand" && fromZone === "library") emit(r, { type: "put_in_hand", player: o.owner });
        // imprint: a card exiled from a hand (Prototype Portal, Semblance Anvil, Ugin's Labyrinth): public once it is in exile
        if (to === "exile" && fromZone === "hand" && !step.faceDown) emit(r, { type: "exiled_from_hand", id, player: o.owner });
        // ninjutsu: "tapped and attacking" the player / planeswalker the returned attacker was attacking (enters attacking, never declared: no attack triggers)
        if (step.attackingAs === "returned_attacker" && to === "battlefield" && r.s.combat && o.ninjutsuDefender) r.s.combat.attackers.push({ id, ts: after.timestamp, defender: o.ninjutsuDefender, blockers: [], blocked: false });
        if (step.faceDown && to === "exile") after.faceDown = true;
        if (to === "exile") for (const [k, n] of Object.entries(counters ?? {})) if (n > 0) after.counters[k] = (after.counters[k] ?? 0) + n; // "exile the other with a silver counter on it" (Karn, Scion of Urza)
        if (step.exileIfLeaves && to === "battlefield") after.exileOnLeave = true; // unearth: if it would leave the battlefield, exile it instead
        if (step.linkExile && to === "exile") { addLink(r, env.source, id, env.item.trigger?.sourceTs); (env.linkedNow ??= []).push(id); }
      }
    }
    if (to === "library" && step.shuffle) for (const p of shuffleOwners) { shuffleInPlace(r, player(r, p).library); emit(r, { type: "shuffle", player: p }); }
    const order = to === "library" && step.position !== "bottom" ? [...moved].reverse() : moved;
    if (step.saveAs) saveList(r, env, String(step.saveAs), order);
    else if (to === "battlefield") {
      // "put it onto the battlefield. It gains haste": the saved card that just entered stays "it" for the steps that follow (Hellkite Courser), even though it is a new object
      const ref = typeof step.target === "string" ? step.target : typeof step.what === "string" ? step.what : undefined;
      const key = ref === "chosen" ? env.lastChosen : ref;
      const saved = key ? env.chosen[key] : undefined;
      if (saved) { const ts = (env.savedTs ??= {}); for (const id of moved) if (saved.includes(id)) ts[id] = obj(r, id).timestamp; }
    }
    if (typeof step.saveHitAs === "string" && step.until) { // the card that ended an "until": the last card moved, when it satisfies the condition
      const hit = order.filter((id) => matchesFilter(r, id, { ...(step.until as ObjectFilter), zone: undefined, owner: undefined, controller: undefined } as ObjectFilter, env));
      saveList(r, env, step.saveHitAs, hit.slice(-1));
    }
    if (step.id && !step.saveAs) setResult(env, step.id, moved.length);
    return "done";
  }
};

