// Soak-test state invariants: cheap structural checks of a GameState that must hold at EVERY action boundary (state-based actions have run, nobody is mid-resolution
// in a way the zone lists could not describe). Pure: used by scripts/kernel-soak.ts after every dispatched action and by the unit test. A violation is always an
// engine bug (or a bad card draft that corrupts the state), never an AI limitation.
import type { GameState, ObjId } from "../engine/types";

export interface Violation {
  /** stable short code (also the dedupe key together with `card`) */
  code: string;
  /** one line, ids included */
  message: string;
  /** card name the violation is about ("(game)" when it is about no single card) */
  card: string;
  severity: "error" | "suspicious";
}

export interface InvariantOptions {
  /** per-owner count of real (non-token, non-copy) cards at the start of the game: when given, card conservation is checked */
  cardCounts?: Record<string, number>;
}

const COUNTED_ZONES = ["hand", "library", "graveyard", "exile", "command"] as const;

/** the number of real cards each player owns (tokens and spell copies are not cards): constant for the whole game */
export function countCards(s: GameState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of s.players) out[p.id] = 0;
  for (const o of Object.values(s.objects)) if (!o.token && !o.isCopy && o.owner in out) out[o.owner]++;
  return out;
}

export function checkInvariants(s: GameState, opts: InvariantOptions = {}): Violation[] {
  const v: Violation[] = [];
  const name = (id: ObjId): string => { const o = s.objects[id]; return o ? (o.token?.name ?? o.cardName) : "(missing object)"; };
  const add = (code: string, message: string, card: string, severity: Violation["severity"] = "error"): void => { v.push({ code, message, card, severity }); };
  const players = new Set(s.players.map((p) => p.id));
  // state-based actions have not run while a decision is open in the middle of a resolution: the checks they would repair wait until it is answered
  const midResolution = !!s.pending;

  // 1. every list entry exists, sits in exactly ONE list, and the object agrees about where it is
  const home = new Map<ObjId, string>();
  const place = (id: ObjId, list: string, zone: string, owner?: string): void => {
    const o = s.objects[id];
    if (!o) { add("id_missing", `${list} lists ${id}, which is not in objects`, "(missing object)"); return; }
    const prev = home.get(id);
    if (prev) add("in_two_lists", `${name(id)} (${id}) is in both ${prev} and ${list}`, name(id));
    else home.set(id, list);
    if (o.zone !== zone) add("zone_mismatch", `${name(id)} (${id}) is in ${list} but its zone says ${o.zone}`, name(id));
    if (owner && o.owner !== owner) add("owner_mismatch", `${name(id)} (${id}) is in ${list} but is owned by ${o.owner}`, name(id));
  };
  for (const p of s.players) for (const z of COUNTED_ZONES) for (const id of p[z]) place(id, `${p.id}.${z}`, z, p.id);
  for (const id of s.battlefield) place(id, "battlefield", "battlefield");
  for (const ph of s.phased ?? []) place(ph.id, "phased", "battlefield");
  for (const it of s.stack) if (it.kind === "spell" && it.objectId) place(it.objectId, `stack:${it.id}`, "stack");

  // 2. objects that claim a zone but are in no list (a card owned by nobody / lost)
  for (const [id, o] of Object.entries(s.objects)) {
    if (o.id !== id) add("duplicate_id", `objects[${id}] carries id ${o.id}`, name(id));
    if (o.mergedInto) continue;
    if (!players.has(o.owner)) add("no_owner", `${name(id)} (${id}) is owned by ${o.owner}, who is not a player`, name(id));
    if (!players.has(o.controller) && o.zone === "battlefield") add("no_controller", `${name(id)} (${id}) is controlled by ${o.controller}, who is not a player`, name(id));
    const inertToken = !!o.token && o.zone !== "battlefield" && o.zone !== "stack"; // a token with its own dies / leaves / enters trigger stays as an inert record (in no zone list) so that trigger can find its source (core.ts moveObject)
    if (!home.has(id) && !inertToken && !(o.zone === "stack" && s.pending)) { // a spell being cast sits in the stack zone until its decisions (targets, mutate, ...) are answered and the item is pushed
      // a copy of a spell on the stack is listed by its stack item; anything else must be in a list
      add("orphan_object", `${name(id)} (${id}) says it is in ${o.zone} but no zone list holds it`, name(id));
    }
    const isEmblem = !!o.token?.types?.includes("emblem"); // an emblem is a token-defined object that lives in the command zone for good
    if (o.token && !isEmblem && o.zone !== "battlefield" && o.zone !== "stack" && home.has(id)) add("token_outside_battlefield", `token ${name(id)} (${id}) persists in ${o.zone}`, name(id));
    if (o.isCopy && o.zone !== "stack" && o.zone !== "battlefield" && home.has(id)) add("copy_outside_stack", `spell copy ${name(id)} (${id}) persists in ${o.zone}`, name(id));
    for (const [k, n] of Object.entries(o.counters ?? {})) if (!Number.isFinite(n) || n < 0) add("negative_counter", `${name(id)} (${id}) has ${n} ${k} counters`, name(id));
    if (!Number.isFinite(o.damage) || o.damage < 0) add("bad_damage", `${name(id)} (${id}) has damage ${o.damage}`, name(id));
    // attachments: valid while the host is on the battlefield with the recorded timestamp; state-based actions must not leave a stale one on the battlefield
    if (!midResolution && o.zone === "battlefield" && o.attachedTo && !o.attachedPlayer) {
      const host = s.objects[o.attachedTo];
      if (o.attachedTo === id) add("attached_to_self", `${name(id)} (${id}) is attached to itself`, name(id));
      else if (!host) add("attached_missing", `${name(id)} (${id}) is attached to ${o.attachedTo}, which does not exist`, name(id));
      else if (host.zone !== "battlefield") add("attached_illegal", `${name(id)} (${id}) is attached to ${name(o.attachedTo)} (${o.attachedTo}), which is in ${host.zone}`, name(id));
      else if (o.attachedToTs !== undefined && host.timestamp !== o.attachedToTs) add("attached_stale", `${name(id)} (${id}) is attached to ${name(o.attachedTo)}, which is a new object since (timestamp ${o.attachedToTs} -> ${host.timestamp})`, name(id), "suspicious");
    }
    if (o.attachedPlayer && o.zone === "battlefield") {
      const pl = s.players.find((p) => p.id === o.attachedPlayer);
      if (!pl) add("attached_missing", `${name(id)} (${id}) enchants ${o.attachedPlayer}, who is not a player`, name(id));
    }
  }

  // 3. the stack: items have a source and a controller; ids are unique
  const seenItems = new Set<string>();
  for (const it of s.stack) {
    if (seenItems.has(it.id)) add("duplicate_stack_id", `stack item ${it.id} appears twice`, name(it.sourceId));
    seenItems.add(it.id);
    if (!players.has(it.controller)) add("stack_no_controller", `stack item ${it.id} (${name(it.sourceId)}) has controller ${it.controller}`, name(it.sourceId));
    if (it.kind === "spell") {
      const o = it.objectId ? s.objects[it.objectId] : undefined;
      if (!o) add("stack_no_source", `spell stack item ${it.id} has no card object (${it.objectId ?? "no id"})`, name(it.sourceId));
    } else if (!s.objects[it.sourceId] && !s.lki[it.sourceId]) {
      add("stack_no_source", `${it.kind} ability ${it.id} (${it.abilityId}) has no source object ${it.sourceId} and no last-known information`, "(game)", "suspicious");
    }
  }

  // 4. players: life, counters, mana, commander damage
  for (const p of s.players) {
    if (!Number.isFinite(p.life) || !Number.isInteger(p.life)) add("bad_life", `${p.id} has life ${p.life}`, "(game)");
    for (const [k, n] of Object.entries(p.counters ?? {})) if (n < 0 || !Number.isFinite(n)) add("negative_player_counter", `${p.id} has ${n} ${k} counters`, "(game)");
    for (const [c, n] of Object.entries(p.manaPool)) if (n < 0 || !Number.isFinite(n)) add("negative_mana", `${p.id} has ${n} ${c} mana in the pool`, "(game)");
    if (!midResolution && !s.gameOver && !p.hasLost && p.life <= 0) add("alive_at_zero_life", `${p.id} has ${p.life} life and has not lost (state-based actions did not run?)`, "(game)");
    const cd = s.commanderDamage?.[p.id];
    if (cd) for (const [cmd, n] of Object.entries(cd)) {
      if (n < 0 || !Number.isFinite(n)) add("bad_commander_damage", `${p.id} has ${n} commander damage from ${name(cmd)}`, name(cmd));
      else if (n >= 21 && !midResolution && !p.hasLost && !s.gameOver) add("commander_damage_not_lethal", `${p.id} took ${n} commander damage from ${name(cmd)} and has not lost`, name(cmd));
    }
    // a commander is in exactly one place; its flag matches
    for (const id of p.command) { const o = s.objects[id]; if (o && !o.isCommander && !o.token?.types?.includes("emblem")) add("command_not_commander", `${name(id)} (${id}) is in ${p.id}'s command zone but is not flagged as a commander`, name(id), "suspicious"); }
  }

  // 5. conservation: nobody gains or loses real cards
  if (opts.cardCounts) {
    const now = countCards(s);
    for (const [pid, n] of Object.entries(opts.cardCounts)) if (now[pid] !== n && !s.players.find((p) => p.id === pid)?.hasLost) // a player who lost has left the game: their cards are gone
       add("card_count_changed", `${pid} owned ${n} cards at the start and owns ${now[pid]} now`, "(game)");
  }

  // 6. the id counter is ahead of every id handed out
  const maxId = Math.max(0, ...Object.keys(s.objects).map((k) => Number(k.replace(/\D/g, "")) || 0));
  if (maxId >= s.nextId && s.nextId > 0) add("next_id_behind", `nextId ${s.nextId} is not ahead of the highest object id ${maxId}`, "(game)");
  return v;
}
