// "Equip abilities you activate that target enchanted creature cost {3} less to activate. Aura spells you cast that target enchanted creature
// cost {3} less to cast." (Strong Back). The Aura carries two scripted stubs; this module reads them when a spell / an equip ability is paid
// (resolve.computeSpellCost for the spell, resolve.abilityReduction for the equip ability).
// Both reductions apply to the generic part of the cost only, never below zero (the callers clamp).

import { chars, tryObj, type Run } from "./core";
import { computeChars, hostOf } from "./layers";
import type { ObjId, PlayerId } from "./types";

export const HOST_COST_HANDLERS = ["equip_cost_reduction_targeting_enchanted", "aura_spell_cost_reduction_targeting_enchanted"] as const;

/** How much cheaper (generic mana) the thing being cast / activated gets because it targets the creature one of `caster`'s Auras enchants. */
export function hostTargetCostReduction(r: Run, caster: PlayerId, kind: "equip" | "aura_spell", targets: ObjId[], spellId?: ObjId): number {
  if (!targets.length) return 0;
  if (kind === "aura_spell" && (!spellId || !chars(r, spellId).subtypes.some((s) => s.toLowerCase() === "aura"))) return 0;
  const handler = kind === "equip" ? HOST_COST_HANDLERS[0] : HOST_COST_HANDLERS[1];
  let total = 0;
  for (const id of r.s.battlefield) {
    const o = tryObj(r, id);
    if (!o || o.controller !== caster) continue;
    const host = hostOf(r, o);
    if (!host || !targets.includes(host.id)) continue;
    for (const a of computeChars(r, id).abilities) if (a.scripted?.handler === handler) total += Number(/(\d+)/.exec(String((a.scripted.params as { amount?: string } | undefined)?.amount ?? "0"))?.[1] ?? 0);
  }
  return total;
}
