// Prompt audit: the book of distinct prompts. Dedupe by (card, kind, title, instruction); count occurrences, remember the first sighting (unit / seed / turn),
// run the quality checks once per distinct prompt, and merge books of several games. Pure and JSON-serialisable (a child hands its book to the parent as a file).
import { checkPrompt, type CheckEnv } from "./checks";
import { keyOf, type PromptRecord, type PromptShape } from "./model";

/** how many distinct option labels of a key to remember over all occurrences (gallery variety) */
const MORE_LABELS = 12;

export class PromptBook {
  readonly records = new Map<string, PromptRecord>();
  constructor(private readonly env: CheckEnv = {}) {}

  /**
   * Record one sighting. `html` (the real dialog markup) is only needed on the FIRST sighting of a key (the checks that look at the markup run then);
   * it is kept when `keepHtml` says so. Returns the record and whether it is new.
   */
  add(shape: PromptShape, at: { unit: string; seed: number; turn: number }, o: { html?: string; keepHtml?: boolean; key?: string } = {}): { record: PromptRecord; isNew: boolean } {
    const key = o.key ? [shape.card, shape.kind, o.key].join("␟") : keyOf(shape);
    const hit = this.records.get(key);
    if (hit) {
      hit.count++;
      if (shape.optionCount > hit.optionCount && !hit.moreLabels) hit.moreLabels = [];
      const seen = new Set([...hit.options.map((x) => x.label), ...(hit.moreLabels ?? [])]);
      for (const x of shape.options) if (!seen.has(x.label) && (hit.moreLabels?.length ?? 0) < MORE_LABELS) { (hit.moreLabels ??= []).push(x.label); seen.add(x.label); }
      return { record: hit, isNew: false };
    }
    const rec: PromptRecord = { ...shape, key, count: 1, first: at, findings: checkPrompt({ ...shape, ...(o.html !== undefined ? { html: o.html } : {}) }, this.env), ...(o.keepHtml && o.html ? { html: o.html } : {}) };
    this.records.set(key, rec);
    return { record: rec, isNew: true };
  }

  /** fold another book in (the parent merges the children's books): counts add up, the earliest first-sighting wins, findings are the first record's */
  merge(records: readonly PromptRecord[]): void {
    for (const r of records) {
      const hit = this.records.get(r.key);
      if (!hit) { this.records.set(r.key, { ...r }); continue; }
      hit.count += r.count;
      if (!hit.html && r.html) hit.html = r.html;
      const seen = new Set([...hit.options.map((x) => x.label), ...(hit.moreLabels ?? [])]);
      for (const x of [...r.options, ...(r.moreLabels ?? []).map((label) => ({ label }))]) if (!seen.has(x.label) && (hit.moreLabels?.length ?? 0) < MORE_LABELS) { (hit.moreLabels ??= []).push(x.label); seen.add(x.label); }
      if (r.first.seed < hit.first.seed) hit.first = r.first;
    }
  }

  list(): PromptRecord[] { return [...this.records.values()]; }

  /** grouped by source card, cards sorted by their worst finding then name */
  byCard(): Array<{ card: string; prompts: PromptRecord[] }> {
    const m = new Map<string, PromptRecord[]>();
    for (const r of this.records.values()) m.set(r.card, [...(m.get(r.card) ?? []), r]);
    const rank = (ps: PromptRecord[]): number => Math.min(...ps.flatMap((p) => p.findings.map((f) => (f.severity === "error" ? 0 : f.severity === "warn" ? 1 : 2))), 3);
    return [...m.entries()].map(([card, prompts]) => ({ card, prompts })).sort((a, b) => rank(a.prompts) - rank(b.prompts) || a.card.localeCompare(b.card));
  }
}

/** counts of prompts per decision kind (distinct prompts and total sightings) */
export function kindStats(records: readonly PromptRecord[]): Array<{ kind: string; surface: string; distinct: number; total: number }> {
  const m = new Map<string, { kind: string; surface: string; distinct: number; total: number }>();
  for (const r of records) { const k = `${r.surface}/${r.kind}`; const e = m.get(k) ?? { kind: r.kind, surface: r.surface, distinct: 0, total: 0 }; e.distinct++; e.total += r.count; m.set(k, e); }
  return [...m.values()].sort((a, b) => b.total - a.total);
}
