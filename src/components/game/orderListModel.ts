// Pure model of the ordering dialog (order_triggers / order_replacements), no React.
// The engine's order_triggers answer lists the ids in PLACEMENT order: the first id goes on the stack first and resolves LAST (CR 603.3b).
// Players read a list top-down as "what happens first", so for triggers the dialog shows the list in RESOLUTION order (top = resolves first)
// and this module converts between the displayed list and the engine's answer. order_replacements (max 1: "apply this one first") is not reversed.
import type { Choice } from "@/kernel/engine/types";
import type { DecisionView } from "@/kernel/integration/tableState";
import { entriesChoice, orderEntries, moveItem } from "./kernelDecisionView";

type D = Pick<DecisionView, "kind" | "max" | "options">;

/** the displayed list runs in resolution order (reverse of the engine's placement order): only the full trigger order */
export function reversedForDisplay(d: Pick<DecisionView, "kind" | "max">): boolean { return d.kind === "order_triggers" && d.max > 1; }

/** the entry keys as first shown: the engine's default order, reversed when the display is in resolution order */
export function initialDisplayOrder(d: D): string[] {
  const keys = orderEntries(d).map((e) => e.key);
  return reversedForDisplay(d) ? keys.reverse() : keys;
}

/** the engine answer for a displayed order of entry keys */
export function displayedChoice(d: D, displayed: readonly string[]): Choice {
  return entriesChoice(d, reversedForDisplay(d) ? [...displayed].reverse() : displayed);
}

/** "Resolves 1st", "Resolves 2nd", ..., "Resolves last" (triggers); "Applies first" / "Then" for replacement effects */
export function slotLabel(d: Pick<DecisionView, "kind" | "max">, i: number, n: number): string {
  if (d.kind === "order_triggers") {
    if (i === n - 1 && n > 1) return "Resolves last";
    return `Resolves ${ordinal(i + 1)}`;
  }
  return i === 0 ? "Applies first" : "Then";
}
export function ordinal(n: number): string {
  const m100 = n % 100;
  if (m100 >= 11 && m100 <= 13) return `${n}th`;
  return `${n}${n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;
}

/** the one-line hint above the list */
export function orderHint(d: Pick<DecisionView, "kind" | "max">): string {
  if (d.kind === "order_triggers") return "Top of the list resolves first. Drag the entries into the order you want them to resolve, or use Up / Down. Hover a card to enlarge it.";
  return d.max <= 1 ? "Drag the one to apply first to the top slot, or press Make first." : "Drag the entries into the order you want (first at the top), or use Up / Down. Hover a card to enlarge it.";
}

/** Up / Down / drag on the displayed list */
export const moveDisplayed = moveItem;
