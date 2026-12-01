// Static capability check: what in a card the ENGINE (not the older capabilities.ts registry) can run today.
// Returns capability names in the same "kind:detail" style as `needs` in the card JSON. resolve() refuses to cast /
// play / activate anything with a non-empty result (strict mode), so nothing is ever silently skipped.

import { STEP10_HANDLERS } from "./step10";
import { TOP_GRANTS, TOP_HANDLERS } from "./topcast";
import { SYNTHESISED_KEYWORDS } from "./keywords8";
import type { Ability, Cost, ObjectFilter, Predicate, Quantity, Step } from "../schema";
import { EVENT_TO_LOG, SUPPORTED_FILTER_KEYS } from "./query";
import { PREDEFINED_TOKEN_ABILITIES } from "./steps";
import { MOVE_WHAT_KINDS } from "./moves";
import { META_FIELDS, STEP_FIELDS, SUPPORTED_ENGINE_STEP_KINDS } from "./steps";
import { CHOOSE_CHOICES } from "./choose";

import { SEARCH_DESTINATIONS } from "./library";
import { REPEAT_PLAYER_REFS } from "./repeat";
import { unlessPaySupported, type UnlessPay } from "./unlesspay";
import type { CardDef } from "./types";
import { castOptionUnsupported } from "./castopts";
import { SUPPORTED_DURABLE_DURATIONS } from "./durable";
import { SIMPLE_TRIGGER_EVENTS } from "./triggers6";
import { HOST_COST_HANDLERS } from "./hosttargetcost";

const PASSIVE_KEYWORDS = new Set([
  "flying", "haste", "vigilance", "trample", "first strike", "double strike", "deathtouch", "lifelink", "reach", "menace",
  "indestructible", "hexproof", "flash", "defender", "shroud", "protection", "fear", "intimidate", "unblockable", "skulk", "shadow", "can't be blocked by more than one creature", "doesn't untap during its controller's untap step", "landwalk", "changeling", "saga",
  // "enchant <filter>": the Aura's target is the spell's own target (resolve.ts attaches it on resolution, SBA 704.5m)
  "enchant",
  // label-only keywords: the faces / rules they name are modelled by the abilities themselves
  "back_face", "back face", "improvise", "multikicker", "convoke", "dredge", "cumulative_upkeep", "cumulative upkeep", "morph", "ascend", "bestow", "mutate", "choose_a_background", "choose a background", "class",
  // impending N: a printed label; the alternative cast option, the time counters and the not-a-creature static are separate abilities of the card
  "impending",
  // umbra armor: the destruction replacement itself is engine/umbra.ts (destroyObject / destroyBySba)
  "umbra armor"
]);
/** Keywords a static ability may grant / remove: only the passive ones the engine reads from chars().keywords. */
const isPassive = (k: string) => (PASSIVE_KEYWORDS.has(k.toLowerCase()) && k.toLowerCase() !== "enchant") || /^protection from /i.test(k) || SYNTHESISED_KEYWORDS.has(k.toLowerCase().split(" ")[0]);
const TOKEN_FILTER_KEYS = new Set(["types", "notTypes", "subtypes", "notSubtypes", "colors", "notColors", "controller", "token", "anyOf", "colored"]);
const SUPPORTED_PREDICATES = new Set([
  "cast_during", "cast_from", "turn_is", "phase_is", "controls", "life", "zone_count", "did_this_turn", "nth_this_turn", "compare",
  "turn_number", "attacked_defender", "attacked_opponent_has_more_life", "stat", "matches", "source_state", "step_done", "most_life", "kicked", "paid_additional_cost", "cast_with", "chosen_is", "mana_spent", "name_matches", "cast_same_name_before"
]);
const SUPPORTED_QUANTITY_REFS = new Set(["X", "count", "stat", "counters", "life_lost_this_way", "event_amount", "life_total", "starting_life", "count_this_turn", "life_gained_this_turn", "greatest", "sum", "step_result", "players_count", "opponents_count", "commander_colors", "devotion", "saved_count", "damage_taken_this_turn", "distinct_names", "mana_spent", "times_kicked"]);
const SUPPORTED_REFS = new Set(["discarded", "linked_exile", "self", "chosen", "event_object", "created", "iterated", "vote_winners", "enchanted", "sacrificed", "looked_cards", "rest_of_looked_cards"]);
const COMBAT_TRIGGER_EVENTS = new Set(["attack", "block", "deals_damage", "deals_combat_damage_to_player", "dealt_damage"]);
export const SUPPORTED_TRIGGER_EVENTS = new Set(["etb", "dies", "cast", "begin_step", "cycle", "leaves", "becomes_target", "unspecified", ...COMBAT_TRIGGER_EVENTS, ...SIMPLE_TRIGGER_EVENTS]);
const SUPPORTED_BEGIN_STEPS = new Set(["upkeep", "end_step", "draw", "beginning_of_combat", "declare_attackers", "declare_blockers", "end_of_combat", "precombat_main", "postcombat_main"]);
/** Scripted markers the engine implements (resolve.ts). A scripted ability is otherwise reported as unsupported. */
export const SCRIPTED_HANDLERS: ReadonlySet<string> = new Set(["roll_d20_result_is_X", "storm", "become_monarch", "crew", "can_be_your_commander", "next_spell_gains_keyword", "next_spell_this_turn_cant_be_countered", "improvise", "tapped_for_colorless_mana", "mana_colors_an_opponent_land_could_produce", "colors_lands_opponents_control_could_produce", "surveil_additional_cards", "win_the_game", "cast_without_paying_mana_cost", "attack_tax_per_enchantment", "cast_spells_as_though_flash", "types_lands_you_control_could_produce", "tapped_for_mana", "tapped_for_mana_bonus", "untap_during_each_other_players_untap_step", "mana_spent_on_creature_sharing_type_with_commander", "mana_rider_text", "free_cast_from_hand", "free_cast_once_per_turn", "myriad", "copy_spell_or_ability_when_mana_spent", "play_lands_from_graveyard", "x_cant_be_zero", "additional_cost_discard_or_life", "torment_of_hailfire", "extra_trigger_colorless", "mana_spent_on_legendary_spell_cant_be_countered", ...HOST_COST_HANDLERS, ...TOP_HANDLERS, ...STEP10_HANDLERS]);
const PLAIN_COST = /^(\{(\d+|[WUBRGC])\})+$/;

const add = (out: string[], v: string) => { if (!out.includes(v)) out.push(v); };

function checkFilter(f: object | undefined, out: string[]): void {
  if (!f) return;
  for (const [k, v] of Object.entries(f)) {
    if (!SUPPORTED_FILTER_KEYS.has(k)) add(out, `filter:${k}`);
    if (k === "anyOf") (v as object[]).forEach((s) => checkFilter(s, out));
    if ((k === "mv" || k === "power" || k === "toughness") && v) checkQuantity((v as { value: Quantity }).value, out);
  }
}

function checkQuantity(q: Quantity | undefined, out: string[]): void {
  if (q === undefined || typeof q === "number") return;
  if ("math" in q) { q.args.forEach((a) => checkQuantity(a, out)); return; }
  if (!SUPPORTED_QUANTITY_REFS.has(q.ref)) { add(out, `quantity:${q.ref}`); return; }
  if (q.ref === "count_this_turn" && !EVENT_TO_LOG[String((q as { event?: string }).event)]) add(out, `event:${String((q as { event?: string }).event)}`);
  if (q.ref === "players_count" && "where" in q) checkPredicate((q as unknown as { where: Predicate }).where, out);
  if ("of" in q && typeof q.of === "object") checkFilter(q.of, out);
  if ("filter" in q) checkFilter(q.filter as object | undefined, out);
}

const SUPPORTED_PREDICATE_STATS: ReadonlySet<string> = new Set(["class_level", "city_blessing", "monarch_exists", "controller_is_monarch", "power", "toughness", "mana_value", "card_types_in_your_graveyard", "was_cast", "entered_this_turn"]);
function checkPredicate(p: Predicate | undefined, out: string[]): void {
  if (!p) return;
  if ("all" in p) return p.all.forEach((x) => checkPredicate(x, out));
  if ("any" in p) return p.any.forEach((x) => checkPredicate(x, out));
  if ("not" in p) return checkPredicate(p.not, out);
  if ("unsupported" in p) return add(out, "predicate:unsupported");
  if (!SUPPORTED_PREDICATES.has(p.check)) return add(out, `predicate:${p.check}`);
  if (p.check === "stat" && !(/^[a-z]+_counters$/.test(String(p.stat)) || SUPPORTED_PREDICATE_STATS.has(String(p.stat)))) add(out, `predicate:stat.${String(p.stat)}`); // query.evalPredicate throws Unsupported for any other stat (Shifting Woodland sat in a supported card for that reason)
  if (p.check === "did_this_turn" && !EVENT_TO_LOG[String(p.event)]) add(out, `event:${String(p.event)}`); // query.countLog only knows the events it logs
  if ("filter" in p) checkFilter(p.filter, out);
  if ("cmp" in p && p.cmp) checkQuantity(p.cmp.value, out);
  if (p.check === "compare") checkQuantity(p.left, out);
  if (p.check === "name_matches") p.among.forEach((f) => checkFilter(f, out));
}

function checkCost(c: Cost, out: string[], kind?: string): void {
  if ("unsupported" in c) return add(out, "cost:unsupported");
  // hybrid / Phyrexian symbols are settled by mana.settleCost (a mana ABILITY with such a cost, Fetid Heath, is not supported)
  if ("mana" in c) return; // hybrid / Phyrexian symbols are settled by mana.settleCost (Phyrexian ones are asked as a decision)
  if ("tap" in c) return;
  // sacrifice / discard / exile / tap / return costs that need a choice: asked as decisions while activating (costs.ts); not for mana abilities
  if ("sacrifice" in c) { if (c.sacrifice !== "self") checkFilter(c.sacrifice, out); checkQuantity(c.count, out); return; }
  if ("discard" in c) { if (c.discard === "self") { if (kind !== "activated") add(out, "cost:discard_self"); } else { if (typeof c.discard === "object") checkFilter(c.discard, out); } checkQuantity(c.count, out); return; }
  if ("exileFrom" in c) {
    if ((c as unknown as { what: unknown }).what === "self") { if (c.exileFrom !== "battlefield") add(out, "cost:exile_self_from_zone"); }
    else if (!["graveyard", "hand", "exile"].includes(c.exileFrom)) add(out, `cost:exile_from_${c.exileFrom}`);
    else checkFilter(c.what as object, out);
    checkQuantity(c.count, out); return;
  }
  if ("tapOther" in c) { checkFilter(c.tapOther, out); checkQuantity(c.count, out); return; }
  if ("returnToHand" in c) { if (c.returnToHand === "self") add(out, "cost:return_self_to_hand"); else checkFilter(c.returnToHand, out); checkQuantity(c.count, out); return; }
  if ("life" in c) return checkQuantity(c.life, out);
  if ("loyalty" in c) { if (kind !== "activated") add(out, "cost:loyalty"); return checkQuantity(c.loyalty, out); }
  if ("counters" in c) { if (c.counters.from !== "self") { if (!c.counters.remove) add(out, "cost:counters_from_filter"); else checkFilter(c.counters.from as ObjectFilter, out); checkQuantity(c.counters.count as Quantity | undefined, out); } return; }
  add(out, `cost:${Object.keys(c).find((k) => k !== "prompt" && k !== "src" && k !== "count" && k !== "what")}`);
}

function checkStep(s: Step, out: string[]): void {
  if (!SUPPORTED_ENGINE_STEP_KINDS.has(s.kind)) add(out, `step:${s.kind}`);
  else {
    const allowed = STEP_FIELDS[s.kind];
    for (const k of Object.keys(s)) if (!META_FIELDS.includes(k) && !allowed.includes(k) && !["then", "else", "if"].includes(k)) add(out, `field:${s.kind}.${k}`);
  }
  if (s.kind === "add_counters" && s.counterPT) { const k = String(s.counterKind), pt = s.counterPT as number[]; if (!((k === "+1/+1" && pt[0] === 1 && pt[1] === 1) || (k === "-1/-1" && pt[0] === -1 && pt[1] === -1))) add(out, "field:add_counters.counterPT"); }
  if (s.unlessPay && !unlessPaySupported(s.unlessPay as unknown as UnlessPay)) add(out, "step:unless_pay");
  if (s.optionalCost && !unlessPaySupported({ payer: "you", cost: s.optionalCost as never })) add(out, "step:optional_cost");
  if (s.kind === "choose") {
    if (s.choice !== undefined && !CHOOSE_CHOICES.includes(s.choice)) add(out, `field:choose.choice=${s.choice}`);
    if (s.choice === undefined && !s.from && !s.fromLooked && !s.fromRevealed && !s.fromMilled) add(out, "field:choose.from");
    if (s.choice === "mode" && !(s.options as string[] | undefined)?.length) add(out, "field:choose.options");
    if (s.choice === "number" && s.max === undefined) add(out, "field:choose.max");
    for (const k of ["count", "min", "max"]) checkQuantity(s[k] as Quantity | undefined, out);
    if (s.from) checkFilter(s.from as object, out);
  }
  if (s.kind === "move_card_zone") {
    if (!s.target && !s.what && !(s.from ?? s.moveFrom)) add(out, "field:move_card_zone.from");
    if (typeof s.what === "string" && ["creature_type"].includes(s.what)) add(out, `field:move_card_zone.what=${s.what}`);
    if (s.ordered !== undefined && s.ordered !== "any_order") add(out, "field:move_card_zone.ordered");
    if (s.moveCount !== undefined && s.moveCount !== "all" && (s.from ?? s.moveFrom) !== "library") add(out, "field:move_card_zone.moveCount");
    if (s.what === "choose" && s.who && s.who !== "you") add(out, "field:move_card_zone.who");
    checkQuantity(typeof s.moveCount === "object" ? (s.moveCount as Quantity) : undefined, out);
    if (s.withCounters) checkQuantity((s.withCounters as { count: Quantity }).count, out);
  }
  if (s.kind === "search_library") {
    if (s.to !== undefined && !SEARCH_DESTINATIONS.includes(String(s.to))) add(out, `field:search_library.to=${String(s.to)}`);
    if (typeof s.count === "string" && s.count !== "any") add(out, "field:search_library.count");
    checkQuantity(typeof s.count === "object" ? (s.count as Quantity) : undefined, out);
  }
  if (s.kind === "create_tokens") for (const a of ((s.tokenAbilities as Ability[] | undefined) ?? [])) abilityUnsupported(a).forEach((n) => add(out, n));
  if (s.kind === "create_emblem") for (const a of ((s.emblem as { abilities?: Ability[] } | undefined)?.abilities ?? [])) abilityUnsupported({ ...a, zone: "battlefield" }).forEach((n) => add(out, n)); // emblem abilities work from the command zone, judged as if on the battlefield
  if (s.kind === "reveal" && !(s.until !== undefined || s.what === "top_card_of_library" || (s.what === undefined && (s.target || s.filter)))) add(out, `field:reveal.what=${String(s.what)}`);
  if (s.kind === "repeat_for_each") {
    if (s.repeatCount !== undefined && s.repeatCount !== "as_many_as_you_choose") add(out, `field:repeat_for_each.repeatCount=${String(s.repeatCount)}`); // steps7 runs only the player-chosen loop
    if (s.repeatCount === "as_many_as_you_choose" && !s.over) { /* repeat while the player says yes (steps7 __repeat_ask) */ }
    else if (!s.over && typeof s.overSaved === "string") { /* the objects an earlier choose step saved */ }
    else if (typeof s.over === "string" ? !REPEAT_PLAYER_REFS.includes(s.over) : !s.over) add(out, `field:repeat_for_each.over`);
    if (s.over && typeof s.over === "object") checkFilter(s.over as object, out);
  }
  if (s.kind === "grant_effect" && !s.target && !s.filter) {
    // player-scoped: a replacement shield or the "no maximum hand size" flag
    const mods = (s.modify ?? []) as Array<Record<string, unknown>>;
    if (s.replacement) checkReplacement({ id: "g", kind: "replacement", text: "", replacement: { ...(s.replacement as object), duration: undefined } } as unknown as Ability, out);
    else if (s.appliesTo === "next_spell_cast") { /* handled below */ } else if (!(mods.length && mods.every((m) => ("grant" in m && ["no maximum hand size", "protection from everything", "cast spells as though they had flash"].includes(String(m.grant).toLowerCase())) || "extraLandDrops" in m || m.cant === "cast"))) add(out, "field:grant_effect.who");
    if (s.appliesTo && s.appliesTo !== "next_spell_cast") add(out, "field:grant_effect.appliesTo");
    if (s.appliesTo === "next_spell_cast") for (const m of (s.modify ?? []) as Array<Record<string, unknown>>) if (!(typeof m.grant === "string" || m.cant === "be_countered")) add(out, "field:grant_effect.modify");
  }
  if (s.kind === "grant_effect" && (s.target || s.filter) && !s.phaseOut && !s.prepared) {
    // steps.ts grant_effect: a grantAbility-only grant without duration is a permanent gain; otherwise every modify entry is one of GRANTABLE (+ "can't be blocked")
    const ms = (s.modify ?? []) as Array<Record<string, unknown>>;
    const permanent = (!s.duration || s.duration === "until_end_of_turn") && ms.length > 0 && ms.every((m) => "grantAbility" in m);
    const cantAttack = ms.length === 1 && (ms[0].cant === "attack" || (ms[0].cant === "be_countered" && s.target === "event_object")); // (event_object + be_countered: Delighted Halfling mana rider, manapool.flushRiders) // a durable ban on attacking (steps.ts grant_effect)
    if (!permanent && !cantAttack) for (const m of ms) { const k = Object.keys(m); if (k[0] === "copyOf" && ms.length === 1 && typeof m.copyOf === "string" && (!s.duration || s.duration === "until_end_of_turn")) continue; if (!(k.length === 1 && (["grant", "lose", "setBasePT", "addTypes", "setTypes", "setColors", "addColors", "pt"].includes(k[0]) || (k[0] === "cant" && m.cant === "be_blocked") || (k[0] === "mustAttack" && m.mustAttack === true)))) add(out, `field:grant_effect.modify.${k[0]}`); }
  }
  if (s.kind === "create_tokens" && typeof s.tokenTypeLine === "string") for (const sub of s.tokenTypeLine.split(/[—-]/).slice(1).join(" ").split(/\s+/)) if (["Map", "Powerstone", "Junk", "Gold", "Shard", "Incubator"].includes(sub) && !PREDEFINED_TOKEN_ABILITIES[sub]) add(out, `token:predefined_abilities:${sub}`);
  if (s.kind === "grant_effect" && (s.target || s.filter)) for (const m of (s.modify ?? []) as Array<Record<string, unknown>>) if (m.cant !== undefined && m.cant !== "be_blocked" && !(m.cant === "attack" && (s.modify as unknown[]).length === 1) && !(m.cant === "be_countered" && s.target === "event_object" && (s.modify as unknown[]).length === 1)) add(out, `field:grant_effect.modify.cant=${String(m.cant)}`);
  if (s.kind === "permission_to_play") {
    const ref = (s.what ?? s.target) as string | undefined;
    if (!ref) add(out, "field:permission_to_play.what");
  }
  if (s.kind === "add_mana") {
    const sp = (s.produces ?? []) as Array<Record<string, unknown>>;
    if (!sp.length || sp.some((x) => !(typeof x.anyColor === "number" || x.anyColorAmount !== undefined || typeof x.chosenColor === "number" || (typeof x.colors === "string" && /^(\{[WUBRGC]\})+$/.test(x.colors))))) add(out, "field:add_mana.produces");
  }
  // amountLockedOn "cast": resolve.ts evaluates the quantity when the spell is cast and freezes it into the steps
  if (s.duration !== undefined && s.duration !== "until_end_of_turn") {
    const d = s.duration;
    const playerGrant = s.kind === "grant_effect" && !s.target && !s.filter;
    const banDuration = s.kind === "grant_effect" && (s.target || s.filter) && (s.modify as Array<Record<string, unknown>> | undefined)?.length === 1 && (s.modify as Array<Record<string, unknown>>)[0].cant === "attack" && ((typeof d === "string" && SUPPORTED_DURABLE_DURATIONS.has(d)) || (typeof d === "object" && "forAsLongAs" in d));
    const ok = (s.kind === "exile_target" && d === "while_source_on_battlefield") || (s.kind === "grant_effect" && !!s.target && d === "while_source_on_battlefield") || (s.kind === "permission_to_play" && d === "instant") || ((s.kind === "permission_to_play" || s.kind === "gain_control") && typeof d === "string" && SUPPORTED_DURABLE_DURATIONS.has(d))
      || (playerGrant && typeof d === "string" && (SUPPORTED_DURABLE_DURATIONS.has(d) || d === "instant"))
      || (playerGrant && typeof d === "object" && "until" in d && String(d.until) === "unspecified");
    if (!ok && !banDuration) add(out, `duration:${typeof d === "string" ? d : Object.keys(d)[0]}`);
  }
  for (const k of ["amount", "power", "toughness", "tokenCount", "tokenPower", "tokenToughness"]) checkQuantity(s[k] as Quantity | undefined, out);
  checkFilter(s.filter, out);
  for (const k of ["target", "on", "source"]) {
    const v = s[k];
    // "on: you" of add_counters / remove_counters names a PLAYER (experience counters), see steps.ts addPlayerCounters
    const playerCounters = k === "on" && (s.kind === "add_counters" || s.kind === "remove_counters") && typeof v === "string" && ["you", "opponent", "each_opponent", "each_player", "that_player"].includes(v);
    if (typeof v === "string" && !SUPPORTED_REFS.has(v) && !/^(t\d+|__c|__e)$/.test(v) && !playerCounters) add(out, `ref:${v}`);
  }
  if (s.condition) checkPredicate(s.condition.if, out);
  checkPredicate(s.if, out);
  for (const nested of [s.then, s.else, s.steps]) nested?.forEach((x) => checkStep(x, out));
}

// ---------------------------------------------------------------- statics (layers.ts) and replacements (replacements.ts)

const PLAYER_AFFECTS = new Set(["you", "each_player", "each_opponent"]);
const PLAYER_GRANTS = new Set([...TOP_GRANTS, "hexproof", "can't lose the game", "can't win the game", "no maximum hand size", "keep_unspent_red_mana_between_steps_and_phases", "spend mana as though it were mana of any color"]);
const isPlayerGrant = (g: string): boolean => PLAYER_GRANTS.has(g.toLowerCase()) || /^cast [\w ]+? spells as though they had flash$/i.test(g.replace(/_/g, " "));

function checkStatic(a: Ability, out: string[]): void {
  const sp = a.static;
  if (!sp) return add(out, "static");
  const aff = sp.affects;
  const playerMods = sp.modify.every((m) => "costMod" in m || "extraLandDrops" in m);
  const playerStatic = typeof aff === "string" && PLAYER_AFFECTS.has(aff) && sp.modify.every((m) => "costMod" in m || "extraLandDrops" in m || ("grant" in m && isPlayerGrant(m.grant)) || ("cant" in m && (m.cant === "cast" || m.cant === "be_made_to_sacrifice_by_opponents")));
  if (typeof aff === "string") {
    if (aff === "self" || aff === "enchanted" || aff === "equipped") { /* supported (attachedTo host) */ }
    else if (PLAYER_AFFECTS.has(aff) && (playerMods || playerStatic)) { /* costMod / extraLandDrops / player grants read the player */ }
    else add(out, `static:affects:${aff}`);
  } else checkFilter(aff, out);
  if (typeof aff !== "string" && playerMods && (a as { onlyIfTargets?: string }).onlyIfTargets !== "self") add(out, "static:affects:filter_for_player_effect");
  if (typeof aff === "string" && PLAYER_AFFECTS.has(aff) && !playerMods && !playerStatic) add(out, `static:affects:${aff}`);
  for (const m of sp.modify) {
    if (playerStatic) continue;
    if ("grantAbility" in m) { abilityUnsupported(m.grantAbility as Ability).forEach((n) => add(out, n)); continue; }
    if ("pt" in m) { checkQuantity(m.pt.power, out); checkQuantity(m.pt.toughness, out); }
    else if ("setBasePT" in m) { checkQuantity(m.setBasePT.power, out); checkQuantity(m.setBasePT.toughness, out); }
    else if ("addTypes" in m || "addChosenType" in m || "setTypes" in m || "setColors" in m || "copySubtypesOf" in m) { /* layers 4 / 5 */ }
    else if ("grant" in m) { if (!isPassive(m.grant) && m.grant.toLowerCase() !== "goaded") add(out, `static:grant:${m.grant}`); }
    else if ("lose" in m) { if (m.lose.toLowerCase() !== "all abilities" && !isPassive(m.lose) && !["artifact", "creature", "enchantment", "land", "planeswalker", "battle"].includes(m.lose.toLowerCase())) add(out, `static:lose:${m.lose}`); }
    else if ("cant" in m) {
      if (m.cant !== "attack" && m.cant !== "block" && m.cant !== "be_blocked" && m.cant !== "be_countered" && m.cant !== "be_attacked" && !(m.cant === "cast" && aff === "self")) add(out, `static:cant:${m.cant}`);
      if (m.except) checkFilter(m.except, out);
      if (m.protects && m.cant !== "attack") add(out, "static:cant.protects");
    }
    else if ("mustAttack" in m || "evasion" in m) { if ("evasion" in m) { checkFilter(m.evasion.cantBeBlockedBy, out); checkFilter(m.evasion.unlessDefenderControls, out); } }
    else if ("attackTax" in m) { if (!PLAIN_COST.test(m.attackTax.cost) && !(m.attackTax.cost === "{X}" && a.scripted?.handler === "attack_tax_per_enchantment") && !(m.attackTax.cost === "{X}" && typeof aff === "object" && "hasCounter" in aff)) add(out, "static:attackTax.cost"); }
    else if ("blockTax" in m) { if (!PLAIN_COST.test(m.blockTax.cost)) add(out, "static:blockTax.cost"); }
    else if ("costMod" in m) { checkFilter(m.costMod.filter, out); checkQuantity(m.costMod.delta, out); }
    else if ("extraLandDrops" in m) { /* landDrops() */ }
    else if ("blockOnly" in m) checkFilter(m.blockOnly, out); // combat.blockProblem
    else add(out, `static:${Object.keys(m)[0]}`);
  }
  if (sp.duration) add(out, `static:duration`);
  checkPredicate(sp.while, out);
}

const REPL_STEP_EVENTS = new Set(["would_draw", "would_gain_life", "would_lose_life", "would_deal_damage", "would_die", "would_be_put_into_zone", "would_discard"]);
const MODIFY_KEYS: Record<string, string[]> = {
  would_enter: ["tapped", "counters", "additionalCounters"], would_create_token: ["count", "tapped"], would_gain_life: ["amount"], would_lose_life: ["amount"],
  would_deal_damage: ["amount", "damageMultiplier", "redirectTo"], would_be_put_into_zone: ["to"], would_die: ["to"], would_add_counters: ["amount"]
};

function checkReplacement(a: Ability, out: string[]): void {
  const sp = a.replacement;
  if (!sp) return add(out, "replacement");
  const ev = sp.event as string;
  const bad = (detail: string) => add(out, `replacement:${ev}.${detail}`);
  // a one-shot shield written on a spell / activated ability: only "prevent damage until end of turn" is modelled (it becomes a durable replacement when the ability resolves)
  if (a.kind !== "replacement") {
    if (!((a.kind === "spell_effect" || a.kind === "activated") && ev === "would_deal_damage" && sp.result.mode === "prevent" && sp.duration === "until_end_of_turn")) return add(out, `replacement:${ev}.shield`);
    checkFilter(sp.damageSource, out);
    return;
  }
  if (!["would_enter", "would_create_token", "would_add_counters", ...REPL_STEP_EVENTS].includes(ev)) return add(out, `replacement:${ev}`);
  if (sp.duration) bad("duration");
  checkPredicate(sp.condition, out);
  checkFilter(sp.damageSource, out);
  if (sp.recipient && typeof sp.recipient === "object") checkFilter(sp.recipient, out);
  const subj = sp.subject;
  if (subj && typeof subj === "object") {
    if (ev === "would_create_token") for (const k of Object.keys(subj)) { if (!TOKEN_FILTER_KEYS.has(k)) add(out, `filter:${k}@token_replacement`); }
    else checkFilter(subj, out);
  }
  const res = sp.result;
  if (res.mode === "prevent") { if (ev === "would_enter") bad("prevent"); return; }
  if (res.mode === "modify") {
    const ok = MODIFY_KEYS[ev] ?? [];
    for (const k of Object.keys(res.set)) {
      if (k === "unlessPay" && ev === "would_enter" && Object.keys(res.set[k] as object).join() === "life") continue; // optional life payment (replacements.applyUnlessPay)
      if (!ok.includes(k)) bad(`modify.${k}`);
    }
    return;
  }
  const steps = res.steps;
  steps.forEach((s) => checkStep(s, out));
  if (ev === "would_enter") {
    const asCopy = res.mode === "instead" && steps.every((s) => s.kind === "copy" && s.asEnters);
    if (res.mode !== "also" && !asCopy) return bad(res.mode);
    // "as this enters" steps run before the permanent moves (replacements.applyEnterSteps): counters, tapping it, a payment, a color choice
    for (const s of steps) {
      const okKind = ["add_counters", "tap_target", "life_change", "choose", "copy", "reveal", "sacrifice_permanent"].includes(s.kind);
      const okOn = s.kind === "add_counters" ? (s.on === undefined || s.on === "self" || s.on === "event_object") : s.kind === "tap_target" ? (s.target === "self" || s.target === "event_object") : s.kind === "copy" ? (s.asEnters === true || s.target === "self") : true;
      if (!okKind || !okOn) bad(`also:${s.kind}`);
    }
  } else if (ev === "would_create_token") {
    for (const s of steps) { if (s.kind !== "create_tokens") bad(`step:${s.kind}`); else if (s.who !== undefined && s.who !== "you") bad("who"); }
  } else if (!REPL_STEP_EVENTS.has(ev)) bad(res.mode);
}

/** Abilities that work from another zone: statics in graveyard / command / on the stack, activated from hand / graveyard (cycling, channel), "when you cycle this", "when you cast this spell". */
function zoneSupported(a: Ability): boolean {
  if ((a.kind === "static" || a.kind === "replacement") && (a.zone === "graveyard" || a.zone === "command")) return true;
  if (a.kind === "static" && a.zone === "stack") return true;
  if (a.kind === "triggered" && a.zone === "command" && a.id.startsWith("emblem:")) return true; // an emblem's trigger (steps6.create_emblem); scanTriggers only reads emblem objects there
  if (a.kind === "activated" && (a.zone === "hand" || a.zone === "graveyard")) return true;
  if (a.kind === "static" && a.zone === "hand" && a.static?.affects === "self" && a.static.modify.every((m) => "cant" in m && m.cant === "cast")) return true; // Serra Avenger
  if (a.kind === "triggered" && a.zone === "hand" && a.trigger?.event === "cycle") return true;
  if (a.kind === "triggered" && a.zone === "graveyard" && a.trigger?.event === "etb") return true;
  if (a.kind === "triggered" && a.zone === "stack" && a.trigger?.event === "cast" && (a.trigger.subject === "self")) return true;
  if (a.kind === "scripted" && a.zone === "hand" && a.scripted?.handler === "flash_if_targets_commander") return true;
  return false;
}

/** move_card_zone.what names a built-in list or a list an earlier step of the same ability saved (saveAs / step id): anything else is unknown to moves.sourceCards at run time. */
function checkSavedLists(a: Ability, out: string[]): void {
  const names = new Set<string>(["found", "chosen"]);
  const all: Step[] = [];
  const walk = (ss?: Step[]) => ss?.forEach((s) => { all.push(s); walk(s.then); walk(s.else); walk(s.steps); });
  walk(a.steps); a.modes?.options.forEach((o) => walk(o.steps)); walk((a.replacement?.result as { steps?: Step[] } | undefined)?.steps);
  for (const s of all) { if (typeof s.saveAs === "string") names.add(s.saveAs); if (typeof s.saveHitAs === "string") names.add(s.saveHitAs); if (s.id) names.add(s.id); }
  for (const s of all) if (s.kind === "move_card_zone" && typeof s.what === "string" && !MOVE_WHAT_KINDS.includes(s.what) && !/^graveyard_of_t\d+$/.test(s.what) && !["rest_of_revealed_cards", "revealed_cards"].includes(s.what) && !names.has(s.what)) add(out, `field:move_card_zone.what=${s.what}`);
}

/** Capabilities this one ability needs that the engine lacks. Empty = fully supported. */
export function abilityUnsupported(a: Ability): string[] {
  const out: string[] = [];
  if (a.declined) add(out, "declined");
  if (a.scripted && !SCRIPTED_HANDLERS.has(a.scripted.handler)) add(out, `scripted:${a.scripted.handler}`);
  if (a.replacement || a.kind === "replacement") checkReplacement(a, out);
  if (a.static || (a.kind === "static" && !a.costReduction)) checkStatic(a, out);
  if (a.costReduction) {
    // implemented for a spell's own affinity-style keyword ("costs {1} less for each ..."): layers.ts spellCostDelta
    const cr = a.costReduction;
    // a spell's own (keyword / static on the stack) or an activated ability's own ("this ability costs {1} less") reduction of the generic part
    const own = ((a.kind === "keyword" || a.kind === "static" || a.kind === "cast_option") && (!a.zone || a.zone === "stack")) || (a.kind === "activated" && (!a.zone || a.zone === "hand" || a.zone === "graveyard"));
    if (!own || cr.applies !== "generic") add(out, "cost_reduction");
    else { checkFilter(cr.per, out); checkQuantity(cr.amount, out); checkPredicate(cr.condition, out); }
  }
  // cycling / channel are activated abilities (the keyword is only a label); the costs and steps carry the rules
  // (a granted ability may carry the keyword as a bare string: Aminatou, Veil Piercer grants "miracle" to the enchantments in hand)
  const kwn = String(typeof a.keyword === "string" ? a.keyword : (a.keyword as { name?: string } | undefined)?.name ?? "").toLowerCase();
  const labelKw = a.kind === "activated" && (["crew", "channel", "equip", "class_level", "outlast", "ninjutsu"].includes(kwn) || /cycling$/.test(kwn));
  if (a.keyword && !/^toxic( \d+)?$/.test(kwn) && !(a.kind === "cast_option" && kwn === "miracle") && !PASSIVE_KEYWORDS.has(kwn.replace(/_/g, " ")) && !SYNTHESISED_KEYWORDS.has(kwn) && !labelKw && !(a.costReduction && kwn === "affinity") && !(a.kind === "triggered" && a.trigger && (a.trigger.event === "cycle" || ["living_weapon", "storm", "ward", "hideaway", "training", "mentor", "dethrone", "survival", "exploit", "myriad", "gift", "demonstrate"].includes(kwn)))) add(out, `keyword:${kwn || "?"}`);
  if (a.zone && a.zone !== "battlefield" && a.kind !== "spell_effect" && !zoneSupported(a)) add(out, `zone:${a.zone}`);
  // several specs = alternatives ("Add {W} or {B}"); the engine runs them when each is a single fixed mana symbol
  // several specs = alternatives; each must be fixed symbols ("Add {W} or {B}", "Add {W}{W}, {W}{B}, or {B}{B}")
  if (a.mana && a.mana.produces.length > 1 && !a.mana.produces.every((m) => "colors" in m && /^({[WUBRGC]})+$/.test(m.colors))) add(out, "mana:multiple_specs");
  // X mana in any combination of colors needs an X that a cost defines ("Tap X untapped tokens"): resolve.activateMana asks X, the tapped permanents, then the split
  if (a.mana?.produces.some((m) => "anyColorAmount" in m) && !(a.mana.produces.length === 1 && (a.costs ?? []).some((c) => "tapOther" in c && JSON.stringify(c.count).includes('"X"')))) add(out, "mana:variable_amount");
  for (const m of a.mana?.produces ?? []) if ("conditional" in m) { checkPredicate(m.conditional.if, out); if (m.conditional.then.length !== 1 || m.conditional.else.length !== 1 || [...m.conditional.then, ...m.conditional.else].some((x) => "conditional" in x)) add(out, "mana:conditional"); }
  const t = a.timing;
  if (t?.window) add(out, "timing:window");
  t?.only?.forEach((p) => checkPredicate(p, out));
  a.costs?.forEach((c) => checkCost(c, out, a.kind));
  a.conditions?.forEach((c) => checkPredicate(c.if, out));
  const tr = a.trigger;
  if (tr) {
    // the main event and every alsoOn alternative (omitted qualifiers are inherited)
    const alts = [tr, ...(tr.alsoOn ?? []).map((x) => ({ ...tr, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) }) as typeof tr)];
    for (const t of alts) {
      const combat = COMBAT_TRIGGER_EVENTS.has(t.event);
      if (!SUPPORTED_TRIGGER_EVENTS.has(t.event)) add(out, `trigger:${t.event}`);
      if (t.event === "begin_step" && !(t.step && SUPPORTED_BEGIN_STEPS.has(t.step))) add(out, `trigger:begin_step:${t.step ?? "?"}`);
      for (const k of ["fromZone", "toZone", "chapters", "notFromZone"] as const) if (t[k] !== undefined && !((t.event === "leaves" || t.event === "etb") && (k === "fromZone" || k === "toZone")) && !(t.event === "unspecified" && t.toZone !== undefined && (k === "toZone" || k === "notFromZone" || k === "fromZone")) && !((t.event === "counter_put" || t.event === "class_level") && k === "chapters")) add(out, `trigger:${k}`);
      // state trigger: event unspecified on the permanent itself with a condition (queueStateTriggers); anything else "unspecified" is not modelled
      if (t.event === "unspecified" && !(tr.interveningIf && (t.subject === undefined || t.subject === "self")) && t.toZone === undefined && !(t !== tr && t.subject === "you")) add(out, "trigger:unspecified"); // an alsoOn "you ... unspecified" is the Room unlock (Fear of Sleep Paralysis): no Room cards exist, so it never happens
      if (t.batch && !(["attack", "deals_combat_damage_to_player", "counter_put", "dies", "leaves", "etb"].includes(t.event))) add(out, "trigger:batch");
      if (t.minCount !== undefined && !(t.batch && combat)) add(out, "trigger:minCount");
      if (t.defender !== undefined && t.event !== "attack") add(out, "trigger:defender");
      if (t.damageSource !== undefined && t.event !== "dealt_damage" && t.event !== "deals_damage") add(out, "trigger:damageSource");
      if (t.nth && (t.nth.per !== "turn" || !(t.event === "cast" || t.event === "attack" || ["draw", "gain_life", "lose_life", "discard", "mill", "sacrifice", "token_created", "commit_crime"].includes(t.event)))) add(out, "trigger:nth");
      if (t.subject && typeof t.subject === "object") checkFilter(t.subject, out);
      if (t.subject && typeof t.subject === "string") {
        const base = ["self", "you", "opponent", "each_opponent", "each_player"];
        if (!base.includes(t.subject) && !(t.subject === "enchanted" && t.event === "begin_step") && !((combat || SIMPLE_TRIGGER_EVENTS.has(t.event) || t.event === "dies" || t.event === "leaves") && (t.subject === "enchanted" || t.subject === "equipped"))) add(out, `trigger:subject:${t.subject}`);
      }
      if (t.damageSource) checkFilter(t.damageSource, out);
      if (t.spellTargets) { if (t.event !== "cast") add(out, "trigger:spellTargets"); checkFilter(t.spellTargets, out); }
      if (t.toPlayer !== undefined && t.event !== "deals_damage" && t.event !== "deals_combat_damage_to_player") add(out, "trigger:toPlayer");
    }
    if (tr.alsoOn?.some((x) => x.event === "begin_step" && !(x.step && SUPPORTED_BEGIN_STEPS.has(x.step)))) add(out, "trigger:begin_step");
    checkPredicate(tr.interveningIf, out);
  }
  const specs = [...(a.targets ?? []), ...(a.modes?.options.flatMap((o) => o.targets ?? []) ?? [])];
  for (const sp of specs) { if (sp.maxQuantity !== undefined) checkQuantity(sp.maxQuantity, out); checkFilter(sp.filter, out); checkPredicate(sp.onlyIf, out); }
  a.steps?.forEach((s) => checkStep(s, out));
  a.modes?.options.forEach((o) => o.steps.forEach((s) => checkStep(s, out)));
  checkSavedLists(a, out);
  return out;
}

export interface CardSupport { ok: boolean; abilities: Array<{ id: string; needs: string[] }>; castOptions: string[]; all: string[] }

/** Everything one cast option needs that the engine lacks (kind, costs, added steps, condition). */
export function castOptionNeeds(c: NonNullable<CardDef["kernel"]["castOptions"]>[number]): string[] {
  const out = castOptionUnsupported(c);
  c.cost.forEach((k) => checkCost(k, out));
  c.effects?.replaceSteps?.forEach((s) => checkStep(s, out));
  c.effects?.addSteps?.forEach((s) => checkStep(s, out));
  checkPredicate(c.condition, out);
  return out;
}

/** Predicates that read how a spell was cast name an option of THIS card (its id or kind); anything else cannot be answered. */
function castPredicateNeeds(def: CardDef, out: string[]): void {
  const tags = new Set((def.kernel.castOptions ?? []).flatMap((c) => [c.id, c.kind]));
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.check === "string" && ["kicked", "paid_additional_cost", "cast_with"].includes(o.check) && typeof o.option === "string" && !tags.has(o.option)) add(out, `predicate:${o.check}:${o.option}`);
    Object.values(o).forEach(walk);
  };
  walk(def.kernel.abilities);
}

export function cardUnsupported(def: CardDef): CardSupport {
  const abilities = def.kernel.abilities.map((a) => ({ id: a.id, needs: abilityUnsupported(a) }));
  const castOptions = (def.kernel.castOptions ?? []).flatMap((c) => castOptionNeeds(c));
  castPredicateNeeds(def, castOptions);
  const all = [...new Set([...abilities.flatMap((a) => a.needs), ...castOptions])];
  return { ok: all.length === 0, abilities, castOptions, all };
}

// ---------------------------------------------------------------- continue mode (unresolved.ts): frame vs step needs

/**
 * What an ability needs EXCEPT what its steps need: the trigger / static / replacement / cost / target / timing / zone / keyword / scripted
 * "frame". A frame that is unsupported makes the whole ability unusable; unsupported steps inside a usable frame are skipped one by one.
 */
export function abilityFrameNeeds(a: Ability): string[] {
  const bare: Ability = { ...a, steps: a.steps ? [] : undefined, modes: a.modes ? { ...a.modes, options: a.modes.options.map((o) => ({ ...o, steps: [] })) } : undefined };
  return abilityUnsupported(bare);
}

/** What ONE step needs, not counting its nested then / else / steps (they are judged when they run) nor the abilities of tokens / emblems it creates (those report themselves). */
export function stepNeedsShallow(s: Step): string[] {
  const out: string[] = [];
  const rest = { ...s } as Record<string, unknown>;
  delete rest.then; delete rest.else; delete rest.steps; delete rest.tokenAbilities;
  if (rest.emblem && typeof rest.emblem === "object") rest.emblem = { ...(rest.emblem as object), abilities: undefined };
  checkStep(rest as unknown as Step, out);
  return out;
}
