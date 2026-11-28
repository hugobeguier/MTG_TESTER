// Umbra armor (CR 702.89): "If enchanted creature would be destroyed, instead remove all damage from it and destroy this Aura."
// A replacement of the destruction event, applied by destroyObject (destroy effects) and destroyBySba (lethal damage / deathtouch).
// It is not regeneration, so "can't be regenerated" does not stop it; an indestructible creature is never destroyed in the first place.
// One Aura is used per destruction event (with several umbra Auras the controller would pick; the oldest is used). The Aura is destroyed:
// an indestructible Aura stays (the damage is still removed).

import { chars, emit, moveObject, tryObj, type Run } from "./core";
import { hostOf } from "./layers";
import type { GameObject, ObjId } from "./types";

const isUmbra = (r: Run, id: ObjId): boolean => {
  const c = chars(r, id);
  return c.subtypes.some((s) => s.toLowerCase() === "aura") && c.abilities.some((a) => a.kind === "keyword" && a.keyword?.name.toLowerCase() === "umbra armor");
};

/** The Aura with umbra armor enchanting the creature, if any. */
export function umbraAuraOf(r: Run, id: ObjId): GameObject | undefined {
  for (const aid of r.s.battlefield) {
    const a = r.s.objects[aid];
    if (!a || a.attachedTo !== id) continue;
    if (hostOf(r, a)?.id !== id) continue;
    if (isUmbra(r, aid)) return a;
  }
  return undefined;
}

/** If an umbra Aura protects the creature: heal it, destroy the Aura and return true (the destruction does not happen). */
export function umbraArmor(r: Run, id: ObjId): boolean {
  const o = tryObj(r, id);
  if (!o || o.zone !== "battlefield") return false;
  const aura = umbraAuraOf(r, id);
  if (!aura) return false;
  o.damage = 0; o.dtHit = undefined;
  emit(r, { type: "umbra_armor", id, aura: aura.id });
  if (chars(r, aura.id).keywords.includes("indestructible")) emit(r, { type: "destroy_prevented", id: aura.id });
  else { emit(r, { type: "destroyed", id: aura.id }); moveObject(r, aura.id, "graveyard"); }
  return true;
}
