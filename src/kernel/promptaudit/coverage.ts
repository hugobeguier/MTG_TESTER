// Prompt audit: which cards CAN prompt a human (by what their kernel JSON asks for) and which of those the batch never saw prompting.
// Pure: takes the card JSON, returns reasons. The digest turns it into the "never exercised" section.

/** step kinds whose resolution asks the player for a choice */
const ASKING_STEPS = new Set(["search_library", "look_top", "scry", "surveil", "reveal", "discard", "sacrifice_permanent", "vote", "copy", "reanimate", "attach", "choose", "mode", "cast_option", "gift", "connive", "mutual_reveal", "exploit", "proliferate", "fight_pairs", "manifest_dread", "cast_from_zone", "permission_to_play"]);
const COST_KEYS = new Set(["alternatives", "kicker", "additional", "alternative", "overload", "escalate", "miracle", "evoke", "escape", "flashback"]);

/** why this card's JSON can open a prompt for a human (empty = never asks anything beyond paying) */
export function promptReasons(kernel: unknown): string[] {
  const why = new Set<string>();
  const walk = (o: unknown, key?: string): void => {
    if (Array.isArray(o)) { for (const x of o) walk(x, key); return; }
    if (!o || typeof o !== "object") return;
    const r = o as Record<string, unknown>;
    if (typeof r.kind === "string" && ASKING_STEPS.has(r.kind)) why.add(`step:${r.kind}`);
    if (typeof r.kind === "string" && COST_KEYS.has(r.kind)) why.add(`cast option:${r.kind}`);
    if (r.optional === true) why.add("optional (may)");
    if (r.prompt && typeof r.prompt === "object") why.add("has prompt text");
    if (r.xPrompt) why.add("X value");
    if (Array.isArray(r.targets) ? r.targets.length > 0 : r.targets && typeof r.targets === "object") why.add("targets");
    if (r.modes || r.chooseOne || r.choose) why.add("modes / choose");
    if (r.unlessPay) why.add("pay-unless");
    for (const [k, v] of Object.entries(r)) walk(v, k);
  };
  walk(kernel);
  return [...why].sort();
}

export type Exercise = "prompted" | "used_silent" | "seen_unused" | "never_seen";
export interface CoverageRow { card: string; deck: string; reasons: string[]; status: Exercise }

export interface CoverageInput {
  /** card -> reasons (cards with none are left out) */
  reasonsOf: (card: string) => string[];
  /** decks in the batch and their card names */
  decks: Array<{ deck: string; cards: string[] }>;
  /** decks that sat at the human seat in at least one unit (the human policy only ever plays seat p1) */
  humanDecks: ReadonlySet<string>;
  prompted: ReadonlySet<string>;
  seen: ReadonlySet<string>;
  used: ReadonlySet<string>;
}

export function coverageRows(i: CoverageInput): CoverageRow[] {
  const rows: CoverageRow[] = [];
  for (const d of i.decks) {
    for (const card of new Set(d.cards)) {
      const reasons = i.reasonsOf(card);
      if (!reasons.length) continue;
      const status: Exercise = i.prompted.has(card) ? "prompted" : i.used.has(card) ? "used_silent" : i.seen.has(card) ? "seen_unused" : "never_seen";
      rows.push({ card, deck: d.deck, reasons, status });
    }
  }
  return rows;
}
