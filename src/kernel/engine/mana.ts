// Mana: parsing what a mana ability produces, the mana pool, and paying a cost from the pool (optionally tapping
// mana sources first). Mana abilities never use the stack.

import type { Ability, ManaSpec } from "../schema";
import { abilitiesOf, continueHooks, continuing, emit, moveObject, isSummoningSick, parseManaCost, player, poolTotal, Reject, Unsupported, type ParsedCost, type Run, chars } from "./core";
import type { GameObject, ManaColor, ManaPool, ObjId, PlayerId } from "./types";
import { MANA_COLORS } from "./types";
import { addUnits, effectivePool, takeMana, unitFits, unitsOf, type SpendCtx } from "./manapool";
import { evalPredicate, evalQuantity, objectsMatching } from "./query";


/** What a mana ability yields. `props`: spending restrictions / lasting (ManaUnit fields) that make the mana special. `alternatives`: "{W}{W}, {W}{B}, or {B}{B}", the player picks one. */
export type UnitProps = { restriction?: import("../schema").ObjectFilter; abilities?: import("../schema").ObjectFilter; keep?: boolean; rider?: import("../schema").Step[]; riderIf?: import("../schema").ObjectFilter };
/** mana abilities whose `steps` are a RIDER of the mana produced (run when it is spent on a spell), not an effect of the ability itself */
export const RIDER_HANDLERS: Record<string, import("../schema").ObjectFilter | undefined> = {
  mana_spent_on_creature_sharing_type_with_commander: { types: ["creature"], sharesCreatureTypeWith: "commander" } as never,
  copy_spell_or_ability_when_mana_spent: undefined,
  mana_spent_on_legendary_spell_cant_be_countered: { supertypes: ["legendary"] } as never, // Delighted Halfling: applied at once to the spell (manapool.flushRiders), not as a trigger above it
  exert_and_haste_if_spent_on_creature_spell: { types: ["creature"] } as never // Arena of Glory: the rider grants haste to the creature spell the mana pays for
};
export type Production = ({ fixed: ManaColor[] } | { choose: { count: number; options: ManaColor[] } } | { alternatives: ManaColor[][] }) & { props?: UnitProps };
const propsOf = (spec: { restriction?: import("../schema").ObjectFilter; abilitiesOf?: import("../schema").ObjectFilter }): UnitProps | undefined => (spec.restriction || spec.abilitiesOf ? { ...(spec.restriction ? { restriction: spec.restriction } : {}), ...(spec.abilitiesOf ? { abilities: spec.abilitiesOf } : {}) } : undefined);

/** Does this mana ability read its own permanent (a counter count, "a card exiled with this land")? Then the permanent has to be known. */
const needsSource = new WeakMap<Ability, boolean>();
function readsSource(a: Ability): boolean {
  let v = needsSource.get(a);
  if (v === undefined) { const t = JSON.stringify(a.mana ?? {}); v = t.includes("\"perAmount\"") || t.includes("\"linked_exile\"") || t.includes("\"self\""); needsSource.set(a, v); }
  return v;
}
/** The permanent a mana ability belongs to: given, else the controller's permanent that has this very ability. */
function sourceOf(r: Run, owner: PlayerId, a: Ability, src?: ObjId): ObjId | undefined {
  if (src) return src;
  for (const id of r.s.battlefield) { const o = r.s.objects[id]; if (o && o.controller === owner && abilitiesOf(r, o).includes(a)) return id; }
  return undefined;
}

export function productionOf(r: Run, owner: PlayerId, spec: ManaSpec, src?: ObjId): Production {
  if ("colors" in spec) {
    const syms = [...spec.colors.matchAll(/\{([WUBRGC])\}/g)].map((m) => m[1] as ManaColor);
    if (!syms.length || spec.colors.replace(/\{[WUBRGC]\}/g, "") !== "") throw new Unsupported("mana:symbols", `cannot parse mana "${spec.colors}"`);
    return { fixed: syms, ...(propsOf(spec) ? { props: propsOf(spec) } : {}) };
  }
  if ("anyColor" in spec) {
    return { choose: { count: typeof spec.anyColor === "number" ? spec.anyColor : Math.max(0, evalQuantity(r, spec.anyColor, { controller: owner })), options: ["W", "U", "B", "R", "G"] }, ...(propsOf(spec) ? { props: propsOf(spec) } : {}) };
  }
  if ("commanderIdentity" in spec) {
    const id = player(r, owner).colorIdentity.filter((c): c is ManaColor => "WUBRG".includes(c)) as ManaColor[];
    return { choose: { count: spec.commanderIdentity, options: id.length ? id : (["C"] as ManaColor[]) } };
  }
  if ("perCount" in spec) {
    // "Add {B} for each Swamp you control" (Cabal Coffers, Crypt of Agadeem): the count is read when the ability is activated
    const color = spec.color.replace(/[{}]/g, "") as ManaColor;
    if (!(MANA_COLORS as readonly string[]).includes(color)) throw new Unsupported("mana:symbols", `cannot parse mana "${spec.color}"`);
    return { fixed: Array.from({ length: objectsMatching(r, spec.perCount, { controller: owner, source: src }).length }, () => color), ...(propsOf(spec) ? { props: propsOf(spec) } : {}) };
  }
  if ("perAmount" in spec) {
    // "Add {C} for each charge counter on this artifact" (Everflowing Chalice): any Quantity, read when the ability is activated
    const color = spec.color.replace(/[{}]/g, "") as ManaColor;
    if (!(MANA_COLORS as readonly string[]).includes(color)) throw new Unsupported("mana:symbols", `cannot parse mana "${spec.color}"`);
    return { fixed: Array.from({ length: Math.max(0, evalQuantity(r, spec.perAmount, { controller: owner, source: src })) }, () => color), ...(propsOf(spec) ? { props: propsOf(spec) } : {}) };
  }
  if ("chosenColor" in spec) throw new Unsupported("mana:chosen_color");
  if ("conditional" in spec) {
    // "Add one mana of any color. If you control a creature with power 4 or greater, add two mana of that color instead" (Ilysian Caryatid): the branch is read when the mana is made
    const branch = evalPredicate(r, spec.conditional.if, { controller: owner, source: src }) ? spec.conditional.then : spec.conditional.else;
    if (branch.length !== 1) throw new Unsupported("mana:conditional");
    return productionOf(r, owner, branch[0], src);
  }
  throw new Unsupported("mana:conditional");
}

/**
 * What a whole mana ability produces. Several specs are ALTERNATIVES ("{T}: Add {W} or {B}": dual lands, pain lands, Signets without the
 * filter cost): each must be one fixed mana of one color, and the player chooses which one when activating.
 */
const COULD_PRODUCE: ReadonlySet<string> = new Set(["mana_colors_an_opponent_land_could_produce", "colors_lands_opponents_control_could_produce", "types_lands_you_control_could_produce"]);
export function productionOfAbility(r: Run, owner: PlayerId, a: Ability, srcIn?: ObjId): Production {
  const src = a.mana && readsSource(a) ? sourceOf(r, owner, a, srcIn) : srcIn;
  const h = a.scripted?.handler;
  if (h && h in RIDER_HANDLERS && a.steps?.length) {
    const base = productionOfAbility(r, owner, { ...a, scripted: undefined, steps: undefined }, src);
    return { ...base, props: { ...(base.props ?? {}), rider: a.steps, ...(RIDER_HANDLERS[h] ? { riderIf: RIDER_HANDLERS[h] } : {}) } };
  }
  const hnd = a.scripted?.handler;
  if (hnd && COULD_PRODUCE.has(hnd)) {
    // Fellwar Stone / Exotic Orchard: a color that a land an OPPONENT controls could produce; Reflecting Pool: a color OR {C} that a land YOU control could produce
    // (basic land types and the mana abilities of those lands; abilities that themselves look at what lands could produce are ignored, 106.7)
    const mine = hnd === "types_lands_you_control_could_produce";
    const found = new Set<ManaColor>();
    const basic: Record<string, ManaColor> = { plains: "W", island: "U", swamp: "B", mountain: "R", forest: "G" };
    for (const id of r.s.battlefield) {
      const o = r.s.objects[id];
      if (!o || (mine ? o.controller !== owner : o.controller === owner) || !chars(r, id).types.includes("land")) continue;
      for (const t of chars(r, id).subtypes) if (basic[t.toLowerCase()]) found.add(basic[t.toLowerCase()]);
      for (const ab of manaAbilities(r, o)) {
        if (ab.scripted?.handler && COULD_PRODUCE.has(ab.scripted.handler)) continue;
        try { const p = productionOfAbility(r, o.controller, ab); const add = (c: ManaColor) => { if (c !== "C" || mine) found.add(c); }; if ("fixed" in p) p.fixed.forEach(add); else if ("choose" in p) p.choose.options.forEach(add); else p.alternatives.flat().forEach(add); } catch { /* an ability the engine cannot read produces nothing here */ }
      }
    }
    return found.size ? { choose: { count: 1, options: [...found] } } : { fixed: [] };
  }
  const specs = a.mana!.produces;
  if (specs.length === 1) return productionOf(r, owner, specs[0], src);
  const options: ManaColor[] = [];
  const prods = specs.map((s) => productionOf(r, owner, s, src));
  if (prods.some((p) => !("fixed" in p))) throw new Unsupported("mana:multiple_specs");
  if (prods.every((p) => "fixed" in p && p.fixed.length === 1)) {
    for (const p of prods) { const c = (p as { fixed: ManaColor[] }).fixed[0]; if (!options.includes(c)) options.push(c); }
    return { choose: { count: 1, options }, ...(prods[0].props ? { props: prods[0].props } : {}) };
  }
  // "Add {W}{W}, {W}{B}, or {B}{B}": whole alternatives (filter lands)
  const alts: ManaColor[][] = [];
  for (const p of prods) { const f = (p as { fixed: ManaColor[] }).fixed; if (!alts.some((a) => a.join("") === f.join(""))) alts.push(f); }
  return { alternatives: alts, ...(prods[0].props ? { props: prods[0].props } : {}) };
}

/**
 * Registered by resolve.ts: runs the steps of a mana ability ("This land deals 1 damage to you." on pain lands and Talismans) after its mana was added. Activating
 * the ability by hand does this in resolve.ts; automatic payment (autoTapFor) goes through here so a paid-for-with-pain tap hurts exactly like a manual one.
 */
export const manaHooks: { runSteps?: (r: Run, pid: PlayerId, src: GameObject, a: Ability) => void } = {};

/** A mana ability that costs its controller something (damage / life) when used: automatic payment prefers every free source before one of these. */
export const manaAbilityHurts = (a: Ability): boolean => !!a.steps?.some((s) => s.kind === "damage_target" || s.kind === "life_change") && !a.scripted?.handler;

/** A mana ability that sacrifices its source (Treasure, Lotus Petal): used up, so a payment only reaches for it when nothing else will do. */
export const manaAbilityOneShot = (a: Ability): boolean => (a.costs ?? []).some((c) => "sacrifice" in c && c.sacrifice === "self");

/** How a payment chooses sources: `noOneShot` / `noHurt` never use sacrifice-self / damaging sources; `keep` = mana colors the rest of the hand needs (sources making them are used later). */
export interface TapPolicy { noOneShot?: boolean; noHurt?: boolean; keep?: Partial<Record<ManaColor, number>> }

/** Mana abilities of an object (kind "mana"). */
export const manaAbilities = (r: Run, o: GameObject): Ability[] => abilitiesOf(r, o).filter((a) => a.kind === "mana" && !(continuing(r) && continueHooks.unusable?.(a)) && (a.timing?.only ?? []).every((pr) => evalPredicate(r, pr, { controller: o.controller, source: o.id }))); // "Activate only if you control a Swamp" (Tainted Field, Verges): a source whose condition fails produces nothing, so the legal-action probe / auto-pay never count it // continue mode: a mana ability the engine cannot run is never used by automatic payment (activating it by hand reports it)

/** Forsaken Monument: "Whenever you tap a permanent for {C}, add an additional {C}." One extra {C} per Monument the player controls when a mana ability that makes {C} is paid by tapping. */
export function withTapBonus(r: Run, pid: PlayerId, colors: ManaColor[], tapped?: ObjId): ManaColor[] {
  let out = colors;
  if (colors.includes("C")) {
    let extra = 0;
    for (const id of r.s.battlefield) { const o = r.s.objects[id]; if (o && o.controller === pid && abilitiesOf(r, o).some((a) => a.scripted?.handler === "tapped_for_colorless_mana")) extra++; }
    if (extra) out = [...out, ...Array<ManaColor>(extra).fill("C")];
  }
  // Nissa, Who Shakes the World: "Whenever you tap a Forest for mana, add an additional {G}" (params: subtype, color), one per Nissa
  if (tapped && r.s.objects[tapped]) { // (a Treasure is already sacrificed when its mana is added: nothing to look at)
    const subs = chars(r, tapped).subtypes.map((x) => x.toLowerCase());
    for (const id of r.s.battlefield) {
      const o = r.s.objects[id];
      if (!o || o.controller !== pid) continue;
      for (const a of abilitiesOf(r, o)) {
        if (a.scripted?.handler !== "tapped_for_mana_bonus") continue;
        const p = a.scripted.params as { subtype?: string; color?: string } | undefined;
        if (p?.color && (!p.subtype || subs.includes(p.subtype.toLowerCase()))) out = [...out, p.color as ManaColor];
      }
    }
  }
  return out;
}

export function addMana(r: Run, pid: PlayerId, colors: ManaColor[], source?: ObjId): void {
  const p = player(r, pid);
  for (const c of colors) p.manaPool[c]++;
  emit(r, { type: "mana_added", player: pid, colors, source });
}

/** Can this permanent's mana ability be activated right now (untapped, not a summoning-sick creature, tap-only cost)? */
export function manaAbilityUsable(r: Run, o: GameObject, a: Ability): boolean {
  if (o.zone !== "battlefield" || a.kind !== "mana") return false;
  const costs = a.costs ?? [];
  if (costs.some((c) => !("tap" in c) && !("sacrifice" in c && c.sacrifice === "self"))) return false;
  if (costs.some((c) => "tap" in c) && (o.tapped || isSummoningSick(r, o))) return false;
  return true;
}

/** Can this mana ability be activated by hand (a choice cost such as "Sacrifice a creature" is asked then)? Auto-tap never uses those. */
export function manaAbilityActivatable(r: Run, o: GameObject, a: Ability): boolean {
  if (o.zone !== "battlefield" || a.kind !== "mana") return false;
  const costs = a.costs ?? [];
  if (costs.some((c) => !("tap" in c) && !("mana" in c) && !("sacrifice" in c) && !("discard" in c) && !("tapOther" in c) && !("returnToHand" in c) && !("exileFrom" in c) && !("life" in c))) return false;
  if (costs.some((c) => "tap" in c) && (o.tapped || isSummoningSick(r, o))) return false;
  return true;
}

/** Pays the tap / sacrifice-self costs of a mana ability (Treasure: {T}, Sacrifice). The mana itself is added by the caller. */
export function payManaAbilityCosts(r: Run, o: GameObject, a: Ability, pid: PlayerId): void {
  for (const c of a.costs ?? []) if ("tap" in c) { o.tapped = true; emit(r, { type: "tap", id: o.id, player: pid, forMana: true }); }
  if ((a.costs ?? []).some((c) => "sacrifice" in c && c.sacrifice === "self")) {
    r.s.turnLog.push({ type: "sacrifice", id: o.id, player: pid, ts: r.s.clock });
    emit(r, { type: "sacrificed", id: o.id, player: pid });
    moveObject(r, o.id, "graveyard");
  }
}

export interface Need { generic: number; colored: Record<string, number> }

const assertSettled = (need: ParsedCost): void => { if (need.hybrid?.length || need.phyrexian?.length) throw new Unsupported("cost:hybrid_or_phyrexian", "a hybrid / Phyrexian cost must be settled (mana.settleCost) before it is paid"); };

/** "Players may spend mana as though it were mana of any color" (Mycosynth Lattice): a permanent anywhere on the battlefield grants it to every player. */
export function anyColorSpendActive(r: Run): boolean {
  return r.s.battlefield.some((id) => {
    const o = r.s.objects[id];
    return !!o && abilitiesOf(r, o).some((a) => a.kind === "static" && !!a.static?.modify?.some((m) => "grant" in m && String(m.grant).toLowerCase() === "spend mana as though it were mana of any color"));
  });
}

/** Under that permission every colored symbol is paid by any mana; only {C} still needs colorless mana (CR 609.4b). */
function relaxColors(r: Run, need: ParsedCost): ParsedCost {
  if (!anyColorSpendActive(r)) return need;
  const colored: Record<string, number> = {};
  let generic = need.generic;
  for (const [c, n] of Object.entries(need.colored)) { if (c === "C") colored[c] = n; else generic += n; }
  return { ...need, generic, colored };
}

function covers(pool: ManaPool, need: ParsedCost, x: number): boolean {
  assertSettled(need);
  const work: ManaPool = { ...pool };
  for (const [c, n] of Object.entries(need.colored)) { if (work[c as ManaColor] < n) return false; work[c as ManaColor] -= n; }
  return poolTotal(work) >= need.generic + need.x * x;
}

/** Spend `need` from the player's pool (plain mana + units that fit `ctx`). Returns false (and spends nothing) if it cannot be covered. */
export function payFromPool(r: Run, pid: PlayerId, need0: ParsedCost, x: number, ctx?: SpendCtx): boolean {
  const need = relaxColors(r, need0);
  const eff = effectivePool(r, pid, ctx);
  if (!covers(eff, need, x)) return false;
  for (const [c, n] of Object.entries(need.colored)) for (let i = 0; i < n; i++) takeMana(r, pid, c as ManaColor, ctx);
  let generic = need.generic + need.x * x;
  for (const [c, n] of Object.entries(need.colored)) eff[c as ManaColor] -= n;
  // spend colorless first, then the largest remaining color (deterministic)
  while (generic > 0) {
    const order = [...MANA_COLORS].sort((a, b) => (a === "C" ? -1 : b === "C" ? 1 : eff[b] - eff[a]));
    const c = order.find((k) => eff[k] > 0)!;
    takeMana(r, pid, c, ctx); eff[c]--; generic--;
  }
  return true;
}

/** Mana abilities auto-tap may use: plain production only (restricted / lasting mana and filter alternatives are activated by hand). */
function autoTappable(r: Run, pid: PlayerId, a: Ability, ctx?: SpendCtx): boolean {
  try {
    const pr = productionOfAbility(r, pid, a);
    if ("alternatives" in pr) return false;
    if (!pr.props) return true;
    // restricted mana ("Spend this mana only to cast an Angel spell", Giada): usable by the automatic payment when it fits what is being paid for
    const color = "fixed" in pr ? pr.fixed[0] : pr.choose.options[0];
    return !!color && unitFits(r, pid, { color, ...pr.props }, ctx);
  } catch { return false; }
}

/** Generic-only mana cost of a "{2}, {T}: Add ..." ability (Signets, Cabal Coffers, Crypt of Agadeem), or undefined when the ability has any other cost. */
function paidGenericCost(a: Ability): number | undefined {
  const costs = a.costs ?? [];
  const mana = costs.filter((c) => "mana" in c) as Array<{ mana: string }>;
  if (mana.length !== 1 || costs.some((c) => !("tap" in c) && !("mana" in c))) return undefined;
  try { const pc = parseManaCost(mana[0].mana); return Object.keys(pc.colored).length || pc.hybrid?.length || pc.phyrexian?.length || pc.x ? undefined : pc.generic; } catch { return undefined; }
}

/** Spend `n` mana from a simulated pool: colorless first, then colors the cost does not need, then anything. Returns the colors spent, or undefined if the pool has too little. */
function deductGeneric(work: ManaPool, n: number, keep: Record<string, number>): ManaColor[] | undefined {
  const spent: ManaColor[] = [];
  const order = (surplusOnly: boolean): ManaColor[] => [...MANA_COLORS].filter((c) => (surplusOnly ? work[c] - (keep[c] ?? 0) > 0 : work[c] > 0)).sort((x, y) => (x === "C" ? -1 : y === "C" ? 1 : work[y] - work[x]));
  while (spent.length < n) {
    const c = order(true)[0] ?? order(false)[0];
    if (!c) return undefined;
    work[c]--; spent.push(c);
  }
  return spent;
}

/**
 * Tap untapped mana sources (greedy, deterministic) until the pool covers the cost; returns false if impossible. Sources that need a mana
 * payment of their own ("{1}, {T}: Add {U}{R}") are used last, and only when their output is larger than the generic cost they consume
 * (the net gain): that cost is paid out of the mana made by the other sources.
 */
export function autoTapFor(r: Run, pid: PlayerId, need0: ParsedCost, x: number, only?: ObjId[], exclude: ObjId[] = [], ctx?: SpendCtx, policy?: TapPolicy): boolean {
  if (autoTapOrdered(r, pid, need0, x, only, exclude, ctx, policy)) return true;
  // The greedy assignment depends on the order the colors are asked in (a filter land "{1}, {T}: Add {G}{W}" or a pain dual can be spent on the wrong color first): a failure is retried
  // with the other orders of the colors (it commits nothing when it fails), so a payment that exists is found whatever order the cost was written in.
  const keys = Object.keys(relaxColors(r, need0).colored);
  if (keys.length < 2 || keys.length > 4) return false;
  const orders: string[][] = [];
  const permute = (rest: string[], acc: string[]): void => { if (!rest.length) { orders.push(acc); return; } rest.forEach((k, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, k])); };
  permute(keys, []);
  return orders.slice(1).some((o) => autoTapOrdered(r, pid, need0, x, only, exclude, ctx, policy, o));
}

function autoTapOrdered(r: Run, pid: PlayerId, need0: ParsedCost, x: number, only: ObjId[] | undefined, exclude: ObjId[], ctx: SpendCtx | undefined, policy: TapPolicy | undefined, colorOrder?: string[]): boolean {
  const need = relaxColors(r, need0);
  type Src = { o: GameObject; a: Ability; pay?: number };
  const sources: Src[] = r.s.battlefield
    .map((id) => r.s.objects[id])
    .filter((o) => o.controller === pid && (!only || only.includes(o.id)) && !exclude.includes(o.id))
    .flatMap((o): Src[] => manaAbilities(r, o).filter((a) => !(policy?.noOneShot && manaAbilityOneShot(a)) && !(policy?.noHurt && manaAbilityHurts(a))).flatMap((a): Src[] => {
      if (manaAbilityUsable(r, o, a) && autoTappable(r, pid, a, ctx)) return [{ o, a }];
      const pay = paidGenericCost(a);
      if (pay === undefined || o.zone !== "battlefield" || ((a.costs ?? []).some((c) => "tap" in c) && (o.tapped || isSummoningSick(r, o))) || !autoTappable(r, pid, a, ctx)) return [];
      try { const pr = productionOfAbility(r, pid, a); return "fixed" in pr && pr.fixed.length > pay || "choose" in pr && pr.choose.count > pay ? [{ o, a, pay }] : []; } catch { return []; }
    }));
  // single-option free sources first so flexible sources stay available for the colors that need them; paid sources last
  const flex = (s: Src) => { if (s.pay !== undefined) return 2; const m = s.a.mana!.produces; return m.length === 1 && "colors" in m[0] ? 0 : 1; };
  // a permanent with several mana abilities (a land that is also a Swamp: {B} and {C}{C}) is tapped for the one that wastes the least
  const size = (s: Src): number => { try { const pr = productionOfAbility(r, pid, s.a); return "fixed" in pr ? pr.fixed.length : "choose" in pr ? pr.choose.count : Math.max(...pr.alternatives.map((x) => x.length)); } catch { return 0; } };
  const best = new Map<ObjId, number>();
  for (const s of sources) best.set(s.o.id, Math.max(best.get(s.o.id) ?? 0, size(s)));
  const waste = (s: Src): number => (best.get(s.o.id) ?? 0) - size(s);
  // a permanent that can make several colors (a dual land whose two abilities are separate: {T}: Add {G}. {T}: Add {U}.) goes after permanents that make one, so a single-color source takes the color it can and the dual keeps the other (otherwise G could be paid from the dual and U be left without a source)
  const kinds = new Map<ObjId, Set<string>>();
  for (const s of sources) { try { const pr = productionOfAbility(r, pid, s.a); const cs = "fixed" in pr ? pr.fixed : "choose" in pr ? pr.choose.options : pr.alternatives.flat(); const set = kinds.get(s.o.id) ?? new Set<string>(); for (const c of cs) set.add(c); kinds.set(s.o.id, set); } catch { /* not counted */ } }
  const versatility = (s: Src): number => kinds.get(s.o.id)?.size ?? 0;
  // colors the rest of the hand needs: a source that makes them goes later (the policy of the suggestion / the AI; the plain automatic payment has none)
  const keepScore = (s: Src): number => { if (!policy?.keep) return 0; try { const pr = productionOfAbility(r, pid, s.a); const cs = "fixed" in pr ? pr.fixed : "choose" in pr ? pr.choose.options : pr.alternatives.flat(); return cs.reduce((n, c) => n + (policy.keep![c] ?? 0), 0); } catch { return 0; } };
  sources.sort((s1, s2) => Number(manaAbilityOneShot(s1.a)) - Number(manaAbilityOneShot(s2.a)) || Number(manaAbilityHurts(s1.a)) - Number(manaAbilityHurts(s2.a)) || flex(s1) - flex(s2) || versatility(s1) - versatility(s2) || keepScore(s1) - keepScore(s2) || waste(s1) - waste(s2) || Number(s1.o.id.slice(1)) - Number(s2.o.id.slice(1)));
  const used = new Set<ObjId>();
  const colorsOf = (s: Src, want?: ManaColor): ManaColor[] => {
    const prod = productionOfAbility(r, pid, s.a);
    const base = "fixed" in prod ? prod.fixed : "choose" in prod ? Array.from({ length: prod.choose.count }, () => (want && prod.choose.options.includes(want) ? want : prod.choose.options[0])) : prod.alternatives[0];
    return (s.a.costs ?? []).some((c) => "tap" in c) ? withTapBonus(r, pid, base, s.o.id) : base;
  };
  const gained: Array<{ s: Src; colors: ManaColor[] }> = [];
  /** the pool after every chosen source: free ones add mana, paid ones first spend their generic cost (undefined: not payable) */
  const simulate = (list: typeof gained): ManaPool | undefined => {
    const w = effectivePool(r, pid, ctx);
    for (const g of list) if (g.s.pay === undefined) for (const c of g.colors) w[c]++;
    for (const g of list) if (g.s.pay !== undefined) { if (!deductGeneric(w, g.s.pay, need.colored)) return undefined; for (const c of g.colors) w[c]++; }
    return w;
  };
  const poolNow = (): ManaPool => simulate(gained)!;
  const take = (pick: (z: Src) => boolean, want?: ManaColor): boolean => {
    for (const z of sources) {
      if (used.has(z.o.id) || !pick(z)) continue;
      const cand = { s: z, colors: colorsOf(z, want) };
      if (!cand.colors.length || !simulate([...gained, cand])) continue;
      used.add(z.o.id); gained.push(cand);
      return true;
    }
    return false;
  };
  for (const [c, n] of colorOrder ? colorOrder.map((k) => [k, need.colored[k]] as const) : Object.entries(need.colored)) {
    while (poolNow()[c as ManaColor] < n) {
      if (!take((z) => { const pr = productionOfAbility(r, pid, z.a); return "fixed" in pr ? pr.fixed.includes(c as ManaColor) : "choose" in pr ? pr.choose.options.includes(c as ManaColor) : false; }, c as ManaColor)) return false;
    }
  }
  while (!covers(poolNow(), need, x)) { if (!take(() => true)) return false; }
  // commit: free sources first, then each paid source (its cost is spent from the pool before its mana is added)
  for (const g of gained) if (g.s.pay === undefined) {
    payManaAbilityCosts(r, g.s.o, g.s.a, pid);
    const props = productionOfAbility(r, pid, g.s.a).props;
    if (props) addUnits(r, pid, g.colors, props, g.s.o.id); else addMana(r, pid, g.colors, g.s.o.id);
    if (g.s.a.steps?.length && !props?.rider) manaHooks.runSteps?.(r, pid, g.s.o, g.s.a);
  }
  for (const g of gained) if (g.s.pay !== undefined) {
    const eff = effectivePool(r, pid, ctx);
    const spent = deductGeneric(eff, g.s.pay, need.colored);
    if (!spent) return false;
    for (const c of spent) takeMana(r, pid, c, ctx);
    payManaAbilityCosts(r, g.s.o, g.s.a, pid);
    addMana(r, pid, g.colors, g.s.o.id);
  }
  return true;
}

export function totalPotentialMana(r: Run, pid: PlayerId): number {
  let n = poolTotal(player(r, pid).manaPool) + unitsOf(r, pid).filter((u) => !u.restriction && !u.abilities).length;
  for (const id of r.s.battlefield) {
    const o = r.s.objects[id];
    if (o.controller !== pid) continue;
    for (const a of manaAbilities(r, o)) if (manaAbilityUsable(r, o, a)) { try { const pr = productionOfAbility(r, pid, a); n += "fixed" in pr ? pr.fixed.length : "choose" in pr ? pr.choose.count : Math.max(...pr.alternatives.map((a) => a.length)); } catch { /* unsupported source: not counted */ } break; }
  }
  return n;
}

/**
 * Hybrid and Phyrexian symbols become plain mana (and life). Deterministic rule, no extra question: a hybrid symbol is paid with the first
 * alternative the player can produce (pool first, then untapped mana sources), the generic {2} alternative last; a Phyrexian symbol is paid
 * with mana when the player can produce one of its colors, otherwise with 2 life.
 */
export function settleCost(r: Run, pid: PlayerId, cost: ParsedCost, phy?: Array<"mana" | "life">, only?: ObjId[], exclude: ObjId[] = []): { cost: ParsedCost; life: number } {
  if (!cost.hybrid?.length && !cost.phyrexian?.length) return { cost, life: 0 };
  const p = player(r, pid);
  // the pool (what is already floating) pays first; sources that could still make mana come after (a source in `exclude`, e.g. the permanent whose own ability is being paid for, never counts)
  const pool: Record<string, number> = { ...p.manaPool };
  for (const u of unitsOf(r, pid)) if (!u.restriction && !u.abilities) pool[u.color] = (pool[u.color] ?? 0) + 1;
  for (const [c, n] of Object.entries(cost.colored)) pool[c] = (pool[c] ?? 0) - n;
  const avail: Record<string, number> = {};
  for (const id of r.s.battlefield) {
    const o = r.s.objects[id];
    if (o.controller !== pid || exclude.includes(id) || (only && !only.includes(id))) continue; // with an explicit payWith list only those sources can make the mana
    for (const a of manaAbilities(r, o)) if (manaAbilityUsable(r, o, a)) {
      try { const pr = productionOfAbility(r, pid, a); const cs: ManaColor[] = "fixed" in pr ? pr.fixed.slice(0, 1) : "choose" in pr ? pr.choose.options : pr.alternatives.flat(); for (const c of new Set(cs)) avail[c] = (avail[c] ?? 0) + 1; } catch { /* not counted */ }
      break;
    }
  }
  const out: ParsedCost = { generic: cost.generic, colored: { ...cost.colored }, x: cost.x, mv: cost.mv, symbolColors: cost.symbolColors };
  const take = (opts: string[]): string | undefined => {
    const fromPool = opts.find((k) => (pool[k] ?? 0) > 0);
    if (fromPool) { pool[fromPool]--; return fromPool; }
    const c = opts.find((k) => (avail[k] ?? 0) > 0); if (c) avail[c]--; return c;
  };
  for (const alts of cost.hybrid ?? []) {
    const colors = alts.filter((a) => a !== "2");
    const c = take(colors);
    if (c) out.colored[c] = (out.colored[c] ?? 0) + 1;
    else if (alts.includes("2")) out.generic += 2;
    else out.colored[colors[0]] = (out.colored[colors[0]] ?? 0) + 1; // cannot be paid: the payment fails with cannot_pay
  }
  let life = 0;
  for (const [i, colors] of (cost.phyrexian ?? []).entries()) {
    const choice = phy?.[i];
    if (choice === "life") { life += 2; continue; }
    const c = take(colors) ?? (choice === "mana" ? colors[0] : undefined); // an explicit "mana" that cannot be paid fails in the payment
    if (c) out.colored[c] = (out.colored[c] ?? 0) + 1; else life += 2;
  }
  return { cost: out, life };
}

export function costFromString(cost: string, tax = 0): ParsedCost {
  const c = parseManaCost(cost);
  c.generic += tax; c.mv += tax;
  return c;
}

export function assertAffordable(ok: boolean): void {
  if (!ok) throw new Reject("cannot_pay", "cannot pay the mana cost with the available mana");
}

export { chars };

/**
 * Which ways may the player pay Phyrexian symbol number `i` of `cost`? (CR 107.4f: the colored mana, or 2 life; life only when the player
 * has at least 2 life left after the symbols already chosen to be paid with life.) The decision itself is asked by resolve.ts.
 */
export function phyrexianOptions(r: Run, pid: PlayerId, cost: ParsedCost, chosen: Array<"mana" | "life">, i: number): { mana: boolean; life: boolean } {
  const p = player(r, pid);
  const avail: Record<string, number> = { ...p.manaPool };
  for (const u of unitsOf(r, pid)) if (!u.restriction && !u.abilities) avail[u.color] = (avail[u.color] ?? 0) + 1;
  for (const [c, n] of Object.entries(cost.colored)) avail[c] = (avail[c] ?? 0) - n;
  for (const id of r.s.battlefield) {
    const o = r.s.objects[id];
    if (o.controller !== pid) continue;
    for (const a of manaAbilities(r, o)) if (manaAbilityUsable(r, o, a) && autoTappable(r, pid, a)) {
      try { const pr = productionOfAbility(r, pid, a); const cs: ManaColor[] = "fixed" in pr ? pr.fixed.slice(0, 1) : "choose" in pr ? pr.choose.options : pr.alternatives.flat(); for (const c of new Set(cs)) avail[c] = (avail[c] ?? 0) + 1; } catch { /* not counted */ }
      break;
    }
  }
  const sym = cost.phyrexian![i];
  for (let k = 0; k < i; k++) if (chosen[k] === "mana") { const c = cost.phyrexian![k].find((x) => (avail[x] ?? 0) > 0); if (c) avail[c]--; }
  const lifeSpent = chosen.slice(0, i).filter((x) => x === "life").length * 2;
  return { mana: sym.some((c) => (avail[c] ?? 0) > 0), life: p.life - lifeSpent >= 2 };
}

// ================================================================ paying by hand (CR 601.2g-h, 117.3)

/** Does this player pay mana costs by hand (config.manualPay)? Then spending mana never taps a source: the pool is all that pays. */
export const isManualPayer = (r: Run, pid: PlayerId): boolean => !!r.s.config.manualPay?.includes(pid);

/** Can the pool alone (plus restricted units that fit `ctx`) pay `need`? Nothing is spent. */
export function poolCovers(r: Run, pid: PlayerId, need0: ParsedCost, x: number, ctx?: SpendCtx): boolean {
  return covers(effectivePool(r, pid, ctx), relaxColors(r, need0), x);
}

const SYM = (c: string): string => `{${c}}`;

/** What the pool still lacks of `need`, as a mana string ("{2}{U}"; "" when it covers the cost). */
export function poolShortfall(r: Run, pid: PlayerId, need0: ParsedCost, x: number, ctx?: SpendCtx): string {
  const need = relaxColors(r, need0);
  const work = { ...effectivePool(r, pid, ctx) } as Record<string, number>;
  let out = "";
  for (const c of ["W", "U", "B", "R", "G", "C"]) { const n = need.colored[c] ?? 0; const have = Math.min(work[c] ?? 0, n); work[c] = (work[c] ?? 0) - have; if (n > have) out += SYM(c).repeat(n - have); }
  for (const [c, n] of Object.entries(need.colored)) if (!["W", "U", "B", "R", "G", "C"].includes(c)) out += SYM(c).repeat(n);
  const left = Object.values(work).reduce((s, v) => s + v, 0);
  const g = need.generic + need.x * x - left;
  return (g > 0 ? SYM(String(g)) : "") + out;
}

/** The colored part first, as the cards print it: a cost string "{3}{U}{G}" of a parsed cost. */
export function costString(c: ParsedCost, x = 0): string {
  const g = c.generic + c.x * x;
  let s = g > 0 ? SYM(String(g)) : "";
  for (const k of ["W", "U", "B", "R", "G", "C"]) s += SYM(k).repeat(c.colored[k] ?? 0);
  for (const [k, n] of Object.entries(c.colored)) if (!["W", "U", "B", "R", "G", "C"].includes(k)) s += SYM(k).repeat(n);
  for (const h of c.hybrid ?? []) s += SYM(h.join("/"));
  for (const h of c.phyrexian ?? []) s += SYM(`${h.join("/")}/P`);
  return s;
}

/**
 * The sources the SUGGESTION taps for `need` (what 'Auto-pay (suggest)' shows, what the AI starts from): a dry run of `autoTapFor` that never uses
 * sacrifice-self or damaging sources, prefers sources whose colors the rest of the hand does not need, and touches nothing. undefined = it cannot be paid that way.
 */
export function suggestTaps(r0: Run, pid: PlayerId, need: ParsedCost, x: number, ctx?: SpendCtx, policy: TapPolicy = { noOneShot: true, noHurt: true }, exclude: ObjId[] = []): ObjId[] | undefined {
  const r: Run = { s: structuredClone(r0.s), events: [], defs: r0.defs, ...(r0.db ? { db: r0.db } : {}), scanned: 0 }; // a throwaway copy: the caller's game is never touched
  if (poolCovers(r, pid, need, x, ctx)) return [];
  if (!autoTapFor(r, pid, need, x, undefined, exclude, ctx, policy)) return undefined;
  const tapped: ObjId[] = [];
  for (const e of r.events) if (e.type === "tap" && (e as { forMana?: boolean }).forMana) tapped.push((e as unknown as { id: ObjId }).id);
  return tapped;
}
