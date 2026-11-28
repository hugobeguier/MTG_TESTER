// Mutate (CR 702.140 / 729). A creature spell cast for its mutate cost targets a non-Human creature its caster owns. When it resolves it MERGES with that
// permanent: the permanent is the SAME object (same id, timestamp, counters, damage, auras: nothing "enters the battlefield"), `mutateStack` lists its
// component cards top first, and core.baseChars gives it the characteristics (name, types, P/T) of the top component and the abilities of all of them.
// The spell's own card object stays behind as an inert record (`mergedInto`). When the permanent leaves the battlefield every component goes to the new
// zone as its own card (core.moveObject). A spell whose target is illegal on resolution resolves as a plain creature spell (702.140b).

import type { CastOption, Cost, TargetSpec } from "../schema";
import { chars, defOf, emit, label, tryObj, type Run } from "./core";
import { invalidateIndex } from "./layers";
import { decide, type Handler } from "./steps";
import type { GameObject } from "./types";

/** "target non-Human creature you own" */
export const MUTATE_TARGET: TargetSpec = { id: "t1", what: "object", filter: { types: ["creature"], notSubtypes: ["Human"], owner: "you", zone: "battlefield" }, count: { min: 1, max: 1 } };

/** Mutate {cost}: offered from hand while the caster owns a non-Human creature on the battlefield. */
export function grantedMutate(r: Run, o: GameObject): CastOption[] {
  if (o.zone !== "hand" || o.token) return [];
  const k = defOf(r, o)!.kernel.abilities.find((a) => a.kind === "keyword" && a.keyword?.name.toLowerCase() === "mutate");
  if (!k || typeof k.keyword?.param !== "string") return [];
  const ok = r.s.battlefield.some((id) => { const t = r.s.objects[id]; const c = chars(r, id); return t.owner === o.owner && c.types.includes("creature") && !c.subtypes.some((s) => s.toLowerCase() === "human"); });
  return ok ? [{ id: "mutate", kind: "alternative", from: "hand", cost: [{ mana: k.keyword.param } as Cost], replacesManaCost: true, optional: false } as CastOption] : [];
}

export const INTERNAL_MUTATE: Record<string, Handler> = {
  /** the resolving mutate spell merges into step.host: the controller chooses over or under */
  __mutate_merge: (r, ex, step, answer) => {
    const host = tryObj(r, String(step.host));
    const spell = ex.env.item.objectId ? tryObj(r, ex.env.item.objectId) : undefined;
    if (!host || host.zone !== "battlefield" || !spell || spell.zone !== "stack") return "done";
    const d = decide({
      kind: "choose_option", player: ex.env.controller,
      prompt: { title: `${label(r, spell.id)}: mutate`, instruction: `Put ${label(r, spell.id)} over or under ${label(r, host.id)}? Over: the merged creature has ${label(r, spell.id)}'s name, types and power / toughness. Under: it keeps ${label(r, host.id)}'s. It has the abilities of both either way.` },
      options: [{ id: "over", label: `Over (${label(r, spell.id)} on top)` }, { id: "under", label: `Under (${label(r, host.id)} stays on top)` }], min: 1, max: 1
    }, answer);
    if ("ask" in d) return d;
    const stack = host.mutateStack ?? [{ original: true as const, owner: host.owner, key: "" }];
    const comp = { cardName: spell.cardName, owner: spell.owner, key: `m${stack.length}` };
    host.mutateStack = d.ids[0] === "over" ? [comp, ...stack] : [...stack, comp];
    spell.zone = "exile"; spell.mergedInto = host.id; // an inert record, in no zone list: the card is part of the permanent now
    invalidateIndex(r);
    emit(r, { type: "mutated", id: host.id, card: spell.id, over: d.ids[0] === "over" });
    return "done";
  }
};
