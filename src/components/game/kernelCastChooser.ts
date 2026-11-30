// When the human clicks / drops / double-clicks a hand card that can be cast more than one way (normal AND overload / evoke / flashback / an alternative cost ...),
// the controller must not silently take the normal way: it casts without naming an option, and the engine opens its "how to cast" decision (choose_cast_option, each way
// with its cost). One legal way still casts with one click.
import type { LegalAction } from "@/kernel/engine/legal";

/** true when these legal casts of ONE card differ in the way they are cast, so the player has to be asked (a free-cast permission stays the quiet default; faces are asked separately) */
export function castNeedsWayChoice(casts: readonly LegalAction[]): boolean {
  if (casts.some((a) => a.free)) return false;
  if (new Set(casts.map((a) => a.face).filter(Boolean)).size > 1) return false;
  const byFace = new Map<string, Set<string>>();
  for (const a of casts) { const k = a.face ?? ""; (byFace.get(k) ?? byFace.set(k, new Set()).get(k)!).add(a.option ?? "normal"); }
  return [...byFace.values()].some((ways) => ways.size > 1);
}
