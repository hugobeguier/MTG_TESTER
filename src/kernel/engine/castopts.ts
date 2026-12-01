// Cast options (kernel step 5): kicker, flashback, escape, "cast from a zone", alternative costs, additional costs, gift,
// escalate. Casting is an OPTION STAGE in front of the usual choices (CR 601.2): the caster picks HOW to cast (normal /
// one replacing option), then which optional extras to add (kicker, gift, optional additional costs); mandatory additional
// costs are added automatically; modes, targets, X and the costs that need a choice follow in resolve.ts. The total mana
// cost is base (or the replacing option's cost) + the extras' mana + escalate per extra mode + taxes - reductions.
// The options really paid are remembered on the cast (`CastInfo.paid`: the option ids AND their kinds), which is what the
// predicates `kicked`, `paid_additional_cost` and `cast_with` read.

import type { Ability, CastOption, Cost, Step } from "../schema";
import { getIndex, sourceIntact } from "./layers";
import { isTopCard, topPerms } from "./topcast";
import { abilitiesOf, chars, continueHooks, continuing, defOf, faceMeta, faceNames, label, opponentsOf, type Run } from "./core";
import { evalPredicate, matchesFilter } from "./query";
import { grantedMutate } from "./mutate";
import { permissionOptions, permissionOwner } from "./durable";
import type { CastInfo, Draft, GameObject, PlayerId } from "./types";

/** Kinds the engine implements. Miracle / overload / madness / convoke / evoke remain unsupported. */
export const SUPPORTED_OPTION_KINDS: ReadonlySet<string> = new Set(["additional", "alternative", "kicker", "flashback", "escape", "cast_from_zone", "gift", "escalate", "miracle", "evoke", "overload"]);
/** Kinds that decide HOW the card is cast (at most one of them, or the normal way). */
const BASE_KINDS = new Set(["alternative", "flashback", "escape", "cast_from_zone", "miracle", "evoke", "overload"]);

export function castOptionsOf(r: Run, o: GameObject, permSnap?: CastOption[]): CastOption[] {
  if (o.token) return [];
  const def = defOf(r, o)!;
  // Older generated drafts represented a mandatory "As an additional cost ..." solely as a
  // cast_option ability with costs. Treat that printed ability as the intrinsic additional-cost
  // option it describes. Otherwise cards such as Village Rites silently ignored the sacrifice.
  const printedAdditional: CastOption[] = def.kernel.abilities
    .filter((a) => a.kind === "cast_option" && (a.costs?.length ?? 0) > 0)
    .map((a) => ({
      id: `printed:${a.id}`,
      kind: "additional" as const,
      from: "hand" as const,
      cost: a.costs ?? [],
      replacesManaCost: false,
      optional: a.optional === true,
      ...(a.prompt ? { prompt: a.prompt } : {})
    }));
  const all = [...(def.kernel.castOptions ?? []), ...printedAdditional, ...scriptedCastOptions(r, o), ...grantedMiracle(r, o), ...grantedTop(r, o), ...grantedFree(r, o), ...grantedMorph(r, o), ...grantedBestow(r, o), ...grantedMutate(r, o), ...(permSnap ?? permissionOptions(r, o))]; // + "you may cast it" permissions granted by permission_to_play
  // continue mode: an option whose kind / cost / effect the engine cannot run is not offered (never silently free); reportCast says so
  // multikicker: the option may be paid several times: one clone per time (ids "<id>~1" .. "<id>~5"; times_kicked counts the paid ones)
  const expanded = all.flatMap((c) => (c.multi ? [1, 2, 3, 4, 5].map((n) => ({ ...c, id: `${c.id}~${n}`, multi: undefined }) as CastOption) : [c]));
  const blocked = continueHooks.optionBlocked;
  return blocked && continuing(r) ? expanded.filter((c) => !blocked(r, c)) : expanded;
}

/** A true either/or additional cost is represented as two base ways so exactly one must be selected. */
function scriptedCastOptions(r: Run, o: GameObject): CastOption[] {
  if (!abilitiesOf(r, o).some((a) => a.scripted?.handler === "additional_cost_discard_or_life")) return [];
  return [
    { id: "additional-discard", kind: "alternative", from: "hand", cost: [{ discard: { zone: "hand" }, count: 1 } as Cost], replacesManaCost: false, optional: false },
    { id: "additional-life", kind: "alternative", from: "hand", cost: [{ life: 3 } as Cost], replacesManaCost: false, optional: false }
  ];
}

/**
 * Miracle given by a static ability to cards in hand (Aminatou, Veil Piercer: "Each enchantment card in your hand has miracle. Its miracle cost is
 * equal to its mana cost reduced by {4}"): a synthesised miracle option, reduced from the card's own mana cost.
 */
function grantedMiracle(r: Run, o: GameObject): CastOption[] {
  if (o.zone !== "hand" && !(o.zone === "stack" && r.castingMiracle)) return []; // while being cast (it is on the stack by then) only the miracle cast itself asks
  const out: CastOption[] = [];
  for (const st of getIndex(r).statics) {
    for (const m of st.spec.modify) {
      const ga = (m as { grantAbility?: Ability }).grantAbility;
      const kw = ga && (typeof ga.keyword === "string" ? ga.keyword : ga.keyword?.name);
      if (!ga || ga.kind !== "cast_option" || kw !== "miracle" || !sourceIntact(r, st)) continue;
      const aff = st.spec.affects;
      if (typeof aff !== "object" || !matchesFilter(r, o.id, o.zone === "stack" ? { ...aff, zone: "stack" } : aff, { controller: st.controller, source: st.id })) continue;
      const own = faceMeta(defOf(r, o)!, o).manaCost ?? "";
      const cut = Number(/(\d+)/.exec(String((ga as { reduceBy?: string }).reduceBy ?? "{0}"))?.[1] ?? 0);
      const generic = [...own.matchAll(/\{(\d+)\}/g)].reduce((a, x) => a + Number(x[1]), 0);
      const rest = own.replace(/\{\d+\}/g, "");
      const left = Math.max(0, generic - cut);
      out.push({ id: "miracle", kind: "miracle", from: "hand", cost: [{ mana: (left > 0 ? `{${left}}` : "") + rest } as Cost], replacesManaCost: true, when: { event: "drawn", firstThisTurn: true } as never, optional: false });
    }
  }
  return out;
}

/** "You may cast X spells from the top of your library": a cast_from_zone option for the top card of its owner's library (topcast.ts). The haste rider rides on the option id. */
export function grantedTop(r: Run, o: GameObject): CastOption[] {
  if (o.zone !== "library" || !isTopCard(r, o.id)) return [];
  const out: CastOption[] = [];
  const types = faceMeta(defOf(r, o)!, o).types;
  for (const pm of topPerms(r, o.owner)) {
    if (types.includes("land")) continue; // lands are played, not cast (resolve.playLand)
    if (!matchesFilter(r, o.id, { ...pm.filter, zone: "library" } as never, { controller: o.owner, source: o.id })) continue;
    const id = pm.payLife ? "top-library-life" : pm.haste ? "top-library-haste" : "top-library";
    if (!out.some((c) => c.id === id)) out.push(pm.payLife
      ? { id, kind: "alternative", from: "library", cost: [{ life: { ref: "stat", of: "self", stat: "mana_value" } } as unknown as Cost], replacesManaCost: true, optional: false }
      : { id, kind: "cast_from_zone", from: "library", cost: [], replacesManaCost: false, optional: false });
  }
  return out;
}

/**
 * Free casts given by a permanent's scripted ability: Omniscience ("cast spells from your hand without paying their mana costs") and
 * One with the Multiverse ("once during each of your turns, cast a spell from your hand or the top of your library without paying its mana
 * cost": spent through `activations["t:<permanent>:freecast"]`, see resolve.commitDraft). An alternative option with no cost.
 */
/** Morph {cost} (CR 702.37): cast the card face down for {3} as a 2/2 colorless creature spell (resolve.ts enters it face down; core.faceDownAbilities turns it up). */
export function grantedMorph(r: Run, o: GameObject): CastOption[] {
  if (o.zone !== "hand" || o.token) return [];
  const d = defOf(r, o)!;
  const has = d.kernel.abilities.some((a) => a.kind === "keyword" && a.keyword?.name.toLowerCase() === "morph");
  return has ? [{ id: "morph", kind: "alternative", from: "hand", cost: [{ mana: "{3}" } as Cost], replacesManaCost: true, optional: false } as CastOption] : [];
}

/** Bestow {cost} (CR 702.103): cast it as an Aura that enchants a creature (resolve.ts attaches it; it becomes a creature again when unattached). Offered while a creature is on the battlefield. */
export function grantedBestow(r: Run, o: GameObject): CastOption[] {
  if (o.zone !== "hand" || o.token) return [];
  const k = defOf(r, o)!.kernel.abilities.find((a) => a.kind === "keyword" && a.keyword?.name.toLowerCase() === "bestow");
  if (!k || typeof k.keyword?.param !== "string") return [];
  if (!r.s.battlefield.some((id) => chars(r, id).types.includes("creature"))) return [];
  return [{ id: "bestow", kind: "alternative", from: "hand", cost: [{ mana: k.keyword.param } as Cost], replacesManaCost: true, optional: false } as CastOption];
}

/** "Dragon creature" style spell descriptions: every word is a card type or a subtype of the card (its own face). */
function spellWordsMatch(r: Run, o: GameObject, spec: string): boolean {
  const m = faceMeta(defOf(r, o)!, o);
  const types = (m.types ?? []).map((x) => x.toLowerCase()), subs = (m.subtypes ?? []).map((x) => x.toLowerCase());
  return spec.split(/\s+/).filter(Boolean).every((w) => types.includes(w.toLowerCase()) || subs.includes(w.toLowerCase()));
}

/** CR 119.4: life can be paid only up to the life total; a single-faced card whose mana value is above the owner's life is not offered the life way (a two-faced card is checked when the half is chosen) */
function cannotAffordLife(r: Run, o: GameObject): boolean {
  const def = defOf(r, o)!;
  if (faceNames(def).length > 1) return false;
  const cost = faceMeta(def, o).manaCost ?? "";
  const mv = [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+$/.test(m[1]) ? Number(m[1]) : /^X$/i.test(m[1]) ? 0 : 1), 0);
  return (r.s.players.find((p) => p.id === o.owner)?.life ?? 0) < mv;
}

/** "Cast Dictate of Erebos by paying 5 life (Demon of Fate's Design)": the way's label for the cast buttons (the half's mana value for a two-faced card) */
export function lifeCastLabel(r: Run, o: GameObject, face: string | undefined, way: string, name: string): string {
  const mv = mvOfCost(faceMeta(defOf(r, o)!, face ? { ...o, face } : o).manaCost ?? "");
  const src = grantSource({ id: way } as CastOption);
  return `Cast ${name} by paying ${mv} life${src ? ` (${label(r, src)})` : ""}`;
}
function mvOfCost(cost: string): number {
  return [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+$/.test(m[1]) ? Number(m[1]) : /^X$/i.test(m[1]) ? 0 : 1), 0);
}

export function grantedFree(r: Run, o: GameObject): CastOption[] {
  if (o.zone !== "hand" && o.zone !== "graveyard" && !(o.zone === "library" && isTopCard(r, o.id))) return [];
  const out: CastOption[] = [];
  for (const id of r.s.battlefield) {
    const p = r.s.objects[id];
    if (!p || p.controller !== o.owner) continue;
    for (const a of abilitiesOf(r, p)) {
      const h = a.scripted?.handler;
      if (o.zone === "graveyard") { // Rivaz of the Claw: once during each of your turns, cast a Dragon creature spell from your graveyard
        if (h === "cast_from_graveyard_permission" && r.s.turn.active === o.owner && !r.s.activations[`t:${id}:grave1`] && spellWordsMatch(r, o, String((a.scripted?.params as { spells?: string } | undefined)?.spells ?? ""))) out.push({ id: "grave1:" + id, kind: "cast_from_zone", from: "graveyard", cost: [], replacesManaCost: false, optional: false } as CastOption);
        continue;
      }
      if (h === "cast_enchantment_paying_life" && o.zone === "hand" && r.s.turn.active === o.owner && r.s.activations[`t:${id}:lifecast`] !== p.timestamp && faceMeta(defOf(r, o)!, o).types.includes("enchantment") && !cannotAffordLife(r, o)) { out.push({ id: "lifecast1:" + id, kind: "alternative", from: "hand", cost: [{ life: { ref: "stat", of: "self", stat: "mana_value" } } as unknown as Cost], replacesManaCost: true, optional: false } as CastOption); continue; } // Demon of Fate's Design: pay life equal to its mana value instead of its mana cost, once per battlefield incarnation each turn
      if (h === "cast_without_paying_mana_cost" && o.zone === "hand") { const sp = String((a.scripted?.params as { spells?: string } | undefined)?.spells ?? ""); if (!sp || faceMeta(defOf(r, o)!, o).subtypes?.some((x) => x.toLowerCase() === sp.toLowerCase())) out.push({ id: "free-hand:" + id, kind: "alternative", from: "hand", cost: [], replacesManaCost: true, optional: false } as CastOption); } // Dracogenesis: Dragon spells
      else if (h === "free_cast_from_hand" && o.zone === "hand") out.push({ id: "free-hand:" + id, kind: "alternative", from: "hand", cost: [], replacesManaCost: true, optional: false } as CastOption);
      else if (h === "free_cast_once_per_turn" && r.s.turn.active === o.owner && !r.s.activations[`t:${id}:freecast`] && !out.some((c) => c.id.startsWith("freecast1:"))) out.push({ id: "freecast1:" + id, kind: "alternative", from: o.zone, cost: [], replacesManaCost: true, optional: false } as CastOption);
    }
  }
  return out;
}

/** What a cast option needs that the engine lacks (reported through support.ts). */
export function castOptionUnsupported(c: CastOption): string[] {
  const out: string[] = [];
  if (!SUPPORTED_OPTION_KINDS.has(c.kind) || (c.kind === "overload" && !c.effects?.replaceSteps?.length)) out.push(`cast_option:${c.kind}`);
  if (c.when && !(c.kind === "miracle" && c.when.event === "drawn" && c.when.firstThisTurn)) out.push(`cast_option:${c.kind}.when`);
  if ((c.effects?.replaceSteps && c.kind !== "overload") || c.effects?.ifPaid) out.push(`cast_option:${c.kind}.effects`);
  if (c.kind === "gift" && !c.effects?.addSteps?.length && c.gift !== undefined && c.cost.length) out.push("cast_option:gift.cost");
  return out;
}

// An additional cost is part of casting the spell, not a permission tied to the zone it was cast
// from. It is still owed when another effect casts the card from exile without paying its mana cost.
const originOk = (c: CastOption, origin: string): boolean => c.kind === "additional" || c.from === origin || (c.from === "hand" && origin === "command");

function condOk(r: Run, c: CastOption, pid: PlayerId, card: GameObject): boolean {
  if (c.kind === "miracle" && !r.castingMiracle) return false; // only while the miracle trigger resolves
  return !c.condition || evalPredicate(r, c.condition, { controller: pid, source: card.id });
}

/** The ways this card can be cast from `origin` right now: `null` = the normal way, otherwise a replacing / zone option. */
export function baseChoices(r: Run, card: GameObject, pid: PlayerId, origin: string, permSnap?: CastOption[]): Array<CastOption | null> {
  const out: Array<CastOption | null> = [];
  const forcedEitherOr = abilitiesOf(r, card).some((a) => a.scripted?.handler === "additional_cost_discard_or_life");
  if ((origin === "hand" || origin === "command") && card.owner === pid && !forcedEitherOr) out.push(null);
  if (origin === "exile" && card.onAdventure && card.owner === pid) out.push(null); // the permanent half of a card on an adventure
  for (const c of castOptionsOf(r, card, permSnap)) {
    if (!BASE_KINDS.has(c.kind) || !originOk(c, origin)) continue;
    const perm = c.id.startsWith("perm:");
    if (perm && permissionOwner(r, c.id) !== pid) continue;
    if (!perm && card.owner !== pid) continue; // someone else's card can only be cast through a permission
    if (c.kind === "cast_from_zone" && c.from === "hand" && !perm) continue; // adds nothing: the normal way already casts from hand
    if (condOk(r, c, pid, card)) out.push(c);
  }
  return out.sort((a, b) => Number(isFreeOption(b)) - Number(isFreeOption(a))); // a free cast is the default (offered first); the normal way stays available
}

/** Optional extras the caster may add (kicker, gift, optional additional cost, escalate); mandatory additional costs are returned by `mandatoryExtras`. */
export function optionalExtras(r: Run, card: GameObject, pid: PlayerId, origin: string): CastOption[] {
  return castOptionsOf(r, card).filter((c) => !BASE_KINDS.has(c.kind) && (c.kind === "kicker" || c.kind === "gift" || c.kind === "additional") && c.optional && originOk(c, origin) && condOk(r, c, pid, card));
}
export function mandatoryExtras(r: Run, card: GameObject, pid: PlayerId, origin: string): CastOption[] {
  return castOptionsOf(r, card).filter((c) => !BASE_KINDS.has(c.kind) && (c.kind === "escalate" || (c.kind === "additional" && !c.optional)) && originOk(c, origin) && condOk(r, c, pid, card));
}

const costText = (cs: Cost[]): string => cs.map((c) => ("mana" in c ? c.mana : "life" in c ? "pay life" : "sacrifice" in c ? "sacrifice" : "discard" in c ? "discard" : "exileFrom" in c ? "exile cards" : "tapOther" in c ? "tap creatures" : "")).filter(Boolean).join(" + ");

/** A free cast ("without paying its mana cost", CR 118.9): an alternative cost with nothing in it (Omniscience, Dracogenesis, One with the Multiverse, Rishkar's Expertise). */
export const isFreeOption = (c: CastOption | null): boolean => !!c && (c.kind === "alternative" || (c.kind === "cast_from_zone" && c.id.startsWith("perm:"))) && c.replacesManaCost === true && c.cost.length === 0;
/** The permanent that grants an option ("free-hand:#9" -> #9), when its id names one. */
const grantSource = (c: CastOption): string | undefined => /^(?:free-hand|freecast1|lifecast1|grave1):(.+)$/.exec(c.id)?.[1];

export function optionLabel(c: CastOption | null, r?: Run, card?: GameObject): string {
  if (c === null) { const mc = r && card ? faceMeta(defOf(r, card)!, card).manaCost : undefined; return mc ? `Pay its mana cost (${mc})` : "Pay its mana cost"; }
  const src = r && grantSource(c) ? ` (${label(r, grantSource(c)!)})` : "";
  if (isFreeOption(c)) return `Cast without paying its mana cost${src}`;
  if (c.id.startsWith("lifecast1:")) return `Pay life equal to its mana value instead of its mana cost${src}`;
  const cost = costText(c.cost);
  const multi = /~(\d+)$/.exec(c.id);
  if (multi) return `Multikicker${cost ? ` (${cost})` : ""} - time ${multi[1]}`;
  const nm = c.kind === "cast_from_zone" ? `Cast from your ${c.from}` : c.kind[0].toUpperCase() + c.kind.slice(1);
  const gloss = c.kind === "overload" ? " - each instead of one target" : "";
  return cost ? `${nm} (${cost})${gloss}` : `${nm}${src}${gloss}`;
}

/** The option ids and kinds recorded as paid ("kicked" reads kind kicker, "was cast with escape" reads kind escape). */
export function paidTags(opts: CastOption[]): string[] {
  const tags: string[] = [];
  for (const c of opts) for (const t of [c.id, c.kind]) if (!tags.includes(t)) tags.push(t);
  return tags;
}

/** The options a draft has selected (base option + extras + mandatory extras), in a stable order. */
export function selectedOptions(r: Run, d: Draft): CastOption[] {
  if (d.kind !== "spell" || !d.castChosen) return [];
  const card = r.s.objects[d.sourceId];
  // The miracle flag is transient (set only while the miracle trigger resolves), but a cast paid by hand is re-advanced after every tap, long after that: a draft that
  // already chose the miracle option must keep seeing it (Aminatou's granted, reduced miracle cost vanished after the first tap, so the total jumped back to the full mana cost).
  const keep = d.castChosen.includes("miracle") && !r.castingMiracle;
  if (keep) r.castingMiracle = true;
  let all: CastOption[];
  try { all = castOptionsOf(r, card, d.permSnap); } finally { if (keep) r.castingMiracle = false; }
  return d.castChosen.map((id) => all.find((c) => c.id === id)).filter((c): c is CastOption => !!c);
}

export const mana = (cs: Cost[]): string[] => cs.filter((c): c is { mana: string } & Cost => "mana" in c).map((c) => (c as { mana: string }).mana);
export const nonMana = (cs: Cost[]): Cost[] => cs.filter((c) => !("mana" in c));

/** The spell's mana cost STRING for this draft: base (or the replacing option's) + extras + escalate per additional mode. */
export function spellManaString(r: Run, d: Draft): string {
  const card = r.s.objects[d.sourceId];
  const def = defOf(r, card)!;
  const sel = selectedOptions(r, d);
  const replaced = sel.some((c) => BASE_KINDS.has(c.kind) && c.replacesManaCost);
  let s = replaced ? "" : (faceMeta(def, card).manaCost ?? "");
  for (const c of sel) {
    const once = mana(c.cost).join("");
    // escalate: paid once for each mode chosen beyond the first (not at all for a single mode)
    s += c.kind === "escalate" || c.perExtraMode ? once.repeat(Math.max(0, (d.modeIds?.length ?? 1) - 1)) : once;
  }
  return s;
}

/** Non-mana costs of the selected options, in a stable order (their indices key `Draft.costChoices`). */
export function spellExtraCosts(r: Run, d: Draft): Cost[] {
  if (d.sandbox) return []; // debug cast: every cost is waived
  return selectedOptions(r, d).flatMap((c) => nonMana(c.cost));
}

/** Gift / evoke style steps added to the spell's first part when the option was chosen. */
export function addedSteps(r: Run, d: Draft): Step[] {
  return selectedOptions(r, d).filter((c) => c.kind !== "evoke").flatMap((c) => c.effects?.addSteps ?? []);
}

export function castTags(d: Draft, r: Run): string[] { return paidTags(selectedOptions(r, d)); }

export function opponentChoices(r: Run, pid: PlayerId): Array<{ id: string; label: string }> {
  return opponentsOf(r, pid).map((p) => ({ id: p.id, label: label(r, p.id) }));
}

export type { CastInfo };
