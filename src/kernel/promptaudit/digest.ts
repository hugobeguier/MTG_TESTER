// Prompt audit: digest.md, the compact report. Findings grouped by card first, then stats, run issues and the "never exercised" coverage. Pure (strings in, string out).
import type { PromptBook } from "./book";
import { kindStats } from "./book";
import type { CoverageRow } from "./coverage";
import { SEV_ORDER, whereOf, type PromptFinding, type PromptRecord, type Sev } from "./model";
import type { UnitResult } from "./runner";

export interface DigestInput {
  header: string[];
  book: PromptBook;
  units: UnitResult[];
  coverage: CoverageRow[];
  reproOf?: (u: UnitResult) => string | undefined;
  /** cap on cards listed under findings (errors and warnings always first) */
  maxCards?: number;
}

interface Group { code: string; severity: Sev; why: string; prompts: PromptRecord[] }

/** findings of one card grouped by (code, why) so the same problem over several prompts is one line */
function groupFindings(prompts: PromptRecord[]): Group[] {
  const m = new Map<string, Group>();
  for (const p of prompts) for (const f of p.findings) {
    const k = f.code + "|" + f.why.replace(/\d+/g, "N");
    const g = m.get(k) ?? { code: f.code, severity: f.severity, why: f.why, prompts: [] };
    g.prompts.push(p);
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || b.prompts.length - a.prompts.length);
}

const clip = (s: string, n = 110): string => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "..." : t; };

export function renderDigest(i: DigestInput): string {
  const out: string[] = ["# Prompt audit digest", "", ...i.header.map((h) => `- ${h}`), ""];
  const recs = i.book.list();
  const all: PromptFinding[] = recs.flatMap((r) => r.findings);
  const sev = (s: Sev): number => all.filter((f) => f.severity === s).length;
  out.push(`**${recs.length} distinct prompts** from ${i.units.length} unit(s); **${sev("error")} error, ${sev("warn")} warn, ${sev("info")} info** findings over ${i.book.byCard().filter((c) => c.prompts.some((p) => p.findings.length)).length} cards.`, "");

  // ---- findings by code
  const byCode = new Map<string, { sev: Sev; n: number; cards: Set<string> }>();
  for (const r of recs) for (const f of r.findings) { const e = byCode.get(f.code) ?? { sev: f.severity, n: 0, cards: new Set() }; e.n++; e.cards.add(r.card); byCode.set(f.code, e); }
  if (byCode.size) {
    out.push("## Findings by kind", "", "| severity | code | prompts | cards |", "|---|---|---|---|");
    for (const [code, e] of [...byCode.entries()].sort((a, b) => SEV_ORDER[a[1].sev] - SEV_ORDER[b[1].sev] || b[1].n - a[1].n)) out.push(`| ${e.sev} | ${code} | ${e.n} | ${e.cards.size} |`);
    out.push("");
  }

  // ---- findings by card
  out.push("## Findings by card", "");
  const cards = i.book.byCard().filter((c) => c.prompts.some((p) => p.findings.length));
  const shown = cards.slice(0, i.maxCards ?? 80);
  if (!cards.length) out.push("None.", "");
  for (const { card, prompts } of shown) {
    const groups = groupFindings(prompts);
    out.push(`### ${card}`);
    for (const g of groups) {
      const p = g.prompts[0];
      out.push(`- **${g.severity}** \`${g.code}\`: ${g.why}${g.prompts.length > 1 ? ` (${g.prompts.length} prompts)` : ""}`);
      out.push(`  - prompt: ${p.surface}/${p.kind}${p.layout ? ` [${p.layout}]` : ""} "${clip(p.title, 70)}"${p.instruction ? ` / "${clip(p.instruction)}"` : ""}; seen ${p.count}x, first ${whereOf(p)}`);
    }
    out.push("");
  }
  if (cards.length > shown.length) out.push(`(${cards.length - shown.length} more cards with findings; see gallery.html, tick "only cards with warnings / errors")`, "");

  // ---- run issues
  const issues = i.units.flatMap((u) => u.issues.map((x) => ({ ...x, u })));
  out.push("## Run problems (the audit itself could not continue / the engine misbehaved)", "");
  if (!issues.length) out.push("None.", "");
  const seenIssue = new Set<string>();
  for (const x of issues) { const k = x.card + x.message.replace(/\d+/g, "N"); if (seenIssue.has(k)) continue; seenIssue.add(k); out.push(`- ${x.card}: ${x.message} (${x.unit}, seed ${x.seed}, turn ${x.turn})${i.reproOf?.(x.u) ? `\n  - repro: \`${i.reproOf(x.u)}\`` : ""}`); }
  if (issues.length) out.push("");

  // ---- stats
  out.push("## Stats", "", `Units: ${i.units.length} (${i.units.filter((u) => u.kind === "game").length} games, ${i.units.filter((u) => u.kind === "scenario").length} scenarios); total ${(i.units.reduce((n, u) => n + u.ms, 0) / 1000).toFixed(0)}s of play.`, "");
  out.push("| surface | kind | distinct prompts | sightings |", "|---|---|---|---|");
  for (const k of kindStats(recs)) out.push(`| ${k.surface} | ${k.kind} | ${k.distinct} | ${k.total} |`);
  out.push("");
  const reasons = new Map<string, number>(); for (const u of i.units) reasons.set(u.reason, (reasons.get(u.reason) ?? 0) + 1);
  out.push(`Unit endings: ${[...reasons.entries()].map(([r, n]) => `${r} x${n}`).join(", ")}.`, "");
  const games = i.units.filter((u) => u.kind === "game");
  if (games.length) { out.push("| unit | human deck | pod | turns | actions | s | distinct prompts |", "|---|---|---|---|---|---|---|"); for (const g of games) out.push(`| ${g.unit} (seed ${g.seed}) | ${g.deck} | ${(g.decks ?? []).join(" / ")} | ${g.turns} | ${g.actions} | ${(g.ms / 1000).toFixed(1)} | ${g.records.length} |`); out.push(""); }

  // ---- coverage
  out.push("## Cards that can prompt but were not seen prompting", "");
  const by = (s: CoverageRow["status"]): CoverageRow[] => i.coverage.filter((r) => r.status === s);
  const asks = i.coverage.length;
  out.push(`Of ${asks} card-in-deck entries whose JSON can open a prompt: ${by("prompted").length} prompted, ${by("used_silent").length} cast / activated by the human but silent, ${by("seen_unused").length} seen by the human but never used, ${by("never_seen").length} never in the human's hands.`, "");
  for (const [status, title] of [["used_silent", "Used by the human, no prompt appeared (the prompt may be skipped, auto-answered, or conditional)"], ["seen_unused", "Seen in the human's zones, never cast or activated"], ["never_seen", "Never reached the human (run more games, or use --cards / --deck scenarios)"]] as const) {
    const rows = by(status);
    if (!rows.length) continue;
    out.push(`### ${title} (${rows.length})`, "");
    const decks = new Map<string, CoverageRow[]>();
    for (const r of rows) decks.set(r.deck, [...(decks.get(r.deck) ?? []), r]);
    for (const [deck, rs] of decks) out.push(`- **${deck}** (${rs.length}): ${rs.slice(0, 14).map((r) => r.card).join("; ")}${rs.length > 14 ? `; ... (+${rs.length - 14}; full list in coverage.json)` : ""}`);
    out.push("");
  }
  return out.join("\n");
}
