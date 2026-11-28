// "Enchanted" / "attached to a creature" tests used by object filters (Winds of Rath: creatures that aren't enchanted;
// Sage's Reverie: Auras you control that are attached to a creature). Imported by query.ts only.
import type { Run } from "./core";
import { chars, tryObj } from "./core";
import type { ObjId } from "./types";

/** CR 303.4: an Aura (any controller) is attached to this permanent. */
export function isEnchanted(r: Run, id: ObjId): boolean {
  const o = tryObj(r, id);
  if (!o || o.zone !== "battlefield") return false;
  return r.s.battlefield.some((aid) => {
    const a = r.s.objects[aid];
    return !!a && a.attachedTo === id && chars(r, aid).subtypes.some((s) => s.toLowerCase() === "aura");
  });
}

/** The permanent is attached to a creature on the battlefield. */
export function isAttachedToCreature(r: Run, id: ObjId): boolean {
  const o = tryObj(r, id);
  const host = o?.attachedTo ? r.s.objects[o.attachedTo] : undefined;
  return !!host && host.zone === "battlefield" && chars(r, host.id).types.some((t) => t.toLowerCase() === "creature");
}
