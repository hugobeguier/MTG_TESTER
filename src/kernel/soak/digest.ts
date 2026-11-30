// Soak-test digest: groups the findings of a whole batch BY CARD, dedupes the same problem across games and renders a compact markdown report
// (the only thing a human / Claude is meant to read). Pure: no fs, no engine; the runner supplies oracle text and the replay file names.
import { SEV_RANK, type Finding, type Severity } from "./findings";

export interface CardUse { copies: number; seen: number; cast: number; resolved: number; etb: number; trig: number; act: number }
/** per deck name -> card name -> use in ONE game */
export type GameCoverage = Record<string, Record<string, CardUse>>;

export interface GameInfo {
  seed: number;
  /** folder name inside the out dir */
  dir: string;
  decks: string[];
  finished: boolean;
  winner?: string;
  reason: string;
  turns: number;
  actions: number;
  ms: number;
  findings: number;
  casts: number;
  noopCasts: number;
  /** relative path of the replay file inside the out dir, when one was saved */
  replay?: string;
}

export interface Issue {
  severity: Severity;
  detector: string;
  message: string;
  /** distinct games it appeared in */
  games: number;
  /** all occurrences */
  total: number;
  /** the first occurrence (lowest game index): its seed, excerpt and replay */
  first: Finding;
  firstDir?: string;
}
export interface CardGroup { card: string; severity: Severity; games: number; issues: Issue[] }

export interface DigestOptions {
  title?: string;
  header?: string[];
  maxCards?: number;
  maxIssuesPerCard?: number;
  maxExcerptLines?: number;
  oracle?: (card: string) => string | undefined;
  /** replay file path (as shown to the reader) for a game dir */
  replayPath?: (g: GameInfo) => string | undefined;
  /** shell command that reruns exactly one game (same seed, same decks in the same seat order) */
  reproCommand?: (g: GameInfo) => string;
  maxZeroUsePerDeck?: number;
  /** coverage section: only the decks with the most unused cards (default 8) */
  maxCoverageDecks?: number;
  /** which decks of that game's pod contain the card (a card can be in several seated decks); empty for "(engine)"-style areas */
  decksOfCard?: (card: string, seed: number) => string[];
}

/** Per-deck results over the batch: games played, wins, finished games and findings attributed to the deck's cards. */
export function deckTable(games: readonly GameInfo[], findings: readonly Finding[], decksOfCard?: (card: string, seed: number) => string[]): Array<{ deck: string; games: number; wins: number; finished: number; errors: number; suspicious: number }> {
  const rows = new Map<string, { deck: string; games: number; wins: number; finished: number; errors: number; suspicious: number }>();
  const row = (d: string) => { let r = rows.get(d); if (!r) rows.set(d, (r = { deck: d, games: 0, wins: 0, finished: 0, errors: 0, suspicious: 0 })); return r; };
  for (const g of games) for (const d of new Set(g.decks)) { const r = row(d); r.games++; if (g.finished) r.finished++; if (g.finished && g.winner === d) r.wins++; }
  if (decksOfCard) for (const f of findings) for (const d of decksOfCard(f.card, f.seed)) { const r = rows.get(d); if (!r) continue; if (f.severity === "error") r.errors++; else if (f.severity === "suspicious") r.suspicious++; }
  return [...rows.values()].sort((a, b) => b.errors - a.errors || b.suspicious - a.suspicious || a.deck.localeCompare(b.deck));
}

/** Findings of all games -> one group per card, issues deduped (detector + normalised key), sorted by severity then frequency. */
export function groupFindings(findings: readonly Finding[], dirOfSeed?: (seed: number) => string | undefined): CardGroup[] {
  const cards = new Map<string, Map<string, Issue & { seeds: Set<number> }>>();
  for (const f of findings) {
    let issues = cards.get(f.card);
    if (!issues) cards.set(f.card, (issues = new Map()));
    const k = `${f.detector}|${f.key}`;
    const hit = issues.get(k);
    if (hit) { hit.total += f.count; hit.seeds.add(f.seed); hit.games = hit.seeds.size; continue; }
    issues.set(k, { severity: f.severity, detector: f.detector, message: f.message, games: 1, total: f.count, first: f, firstDir: dirOfSeed?.(f.seed), seeds: new Set([f.seed]) });
  }
  const out: CardGroup[] = [];
  for (const [card, issues] of cards) {
    const list = [...issues.values()].map(({ seeds: _s, ...i }) => i as Issue).sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || b.games - a.games || b.total - a.total);
    const games = new Set<number>();
    for (const i of issues.values()) for (const sd of i.seeds) games.add(sd);
    out.push({ card, severity: list[0].severity, games: games.size, issues: list });
  }
  return out.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || b.games - a.games || b.issues.length - a.issues.length || a.card.localeCompare(b.card));
}

/** Per-deck zero-use cards over the whole batch. */
export function zeroUse(cov: readonly GameCoverage[]): Array<{ deck: string; card: string; copies: number; seenGames: number; games: number }> {
  const agg = new Map<string, { deck: string; card: string; copies: number; seenGames: number; games: number; used: number }>();
  for (const g of cov) for (const [deck, cards] of Object.entries(g)) for (const [card, u] of Object.entries(cards)) {
    const k = `${deck}\0${card}`;
    const a = agg.get(k) ?? { deck, card, copies: u.copies, seenGames: 0, games: 0, used: 0 };
    a.games++; if (u.seen) a.seenGames++;
    a.used += u.cast + u.resolved + u.etb + u.trig + u.act;
    agg.set(k, a);
  }
  return [...agg.values()].filter((a) => a.used === 0).map(({ used: _u, ...a }) => a).sort((x, y) => x.deck.localeCompare(y.deck) || y.seenGames - x.seenGames || x.card.localeCompare(y.card));
}

const trunc = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const SEV_TAG: Record<Severity, string> = { error: "ERROR", suspicious: "SUSPICIOUS", info: "info" };

export function renderDigest(games: readonly GameInfo[], findings: readonly Finding[], cov: readonly GameCoverage[], o: DigestOptions = {}): { markdown: string; truncated: string[]; groups: CardGroup[] } {
  const maxCards = o.maxCards ?? 40, maxIssues = o.maxIssuesPerCard ?? 4, maxEx = o.maxExcerptLines ?? 12;
  const dirOf = new Map(games.map((g) => [g.seed, g.dir]));
  const groups = groupFindings(findings, (sd) => dirOf.get(sd));
  const truncated: string[] = [];
  const L: string[] = [];
  const count = (sev: Severity) => groups.reduce((n, g) => n + g.issues.filter((i) => i.severity === sev).length, 0);
  L.push(`# ${o.title ?? "Kernel soak digest"}`, "");
  for (const h of o.header ?? []) L.push(h);
  const fin = games.filter((g) => g.finished).length;
  L.push("", `Games: ${games.length} (${fin} finished, ${games.filter((g) => g.reason === "hang").length} hung). Distinct issues: ${count("error")} error, ${count("suspicious")} suspicious, ${count("info")} info, across ${groups.length} cards/areas.`);
  L.push("Severity: ERROR = engine bug or crash; SUSPICIOUS = probably a bug, check the excerpt; info = heuristic / possible AI limitation. Replay a game: `npm run kernel:replay -- <replay file>`.", "");

  const shown = groups.slice(0, maxCards);
  if (groups.length > shown.length) truncated.push(`${groups.length - shown.length} lower-ranked card groups not shown (only the top ${maxCards}; full data in each game's findings.json)`);
  L.push(`## Findings by card (${shown.length} of ${groups.length})`, "");
  if (!groups.length) L.push("No findings.", "");
  for (const g of shown) {
    L.push(`### ${g.card} — ${SEV_TAG[g.severity]}, ${g.games}/${games.length} games`);
    if (o.decksOfCard) {
      const ds = new Set<string>();
      for (const f of findings) if (f.card === g.card) for (const d of o.decksOfCard(f.card, f.seed)) ds.add(d);
      if (ds.size) L.push(`Deck${ds.size === 1 ? "" : "s"}: ${trunc([...ds].join(" | "), 200)}`);
    }
    const text = g.card.startsWith("(") ? undefined : o.oracle?.(g.card);
    if (text) L.push(`> ${trunc(text.replace(/\s*\n\s*/g, " / "), 420)}`);
    const withEx = g.issues.filter((i) => i.severity !== "info");
    g.issues.slice(0, maxIssues).forEach((i, idx) => {
      const gi = games.find((x) => x.seed === i.first.seed);
      L.push(`- **${SEV_TAG[i.severity]}** \`${i.detector}\`: ${trunc(i.message, 260)} — x${i.total} in ${i.games} game${i.games === 1 ? "" : "s"}; first: seed ${i.first.seed}${i.first.seat ? ` ${i.first.seat}` : ""}${i.first.turn !== undefined ? ` turn ${i.first.turn}` : ""}${gi && o.replayPath?.(gi) ? `, replay ${o.replayPath(gi)}` : ""}`);
      if (gi && i.severity !== "info" && o.reproCommand) {
        const ds = o.decksOfCard?.(g.card, gi.seed) ?? [];
        L.push(`  pod: ${gi.decks.join(" | ")}${ds.length ? ` (card in: ${ds.join(" | ")})` : ""}; repro: \`${o.reproCommand(gi)}\``);
      }
      if (i.severity !== "info" && withEx.indexOf(i) < 3 && i.first.excerpt?.length) {
        const ex = i.first.excerpt.slice(-maxEx);
        if (i.first.excerpt.length > ex.length) truncated.push(`excerpt of ${g.card}/${i.detector} cut to ${maxEx} lines`);
        L.push("  ```", ...ex.map((l) => `  ${l}`), "  ```");
      }
      void idx;
    });
    if (g.issues.length > maxIssues) { L.push(`- (+${g.issues.length - maxIssues} more issue types for this card, not shown)`); truncated.push(`${g.issues.length - maxIssues} issue types of ${g.card}`); }
    L.push("");
  }

  const table = deckTable(games, findings, o.decksOfCard);
  if (table.length > 1) {
    L.push("## Per deck", "", "| deck | games | wins | finished | errors | suspicious |", "|---|---|---|---|---|---|");
    for (const r of table) L.push(`| ${r.deck} | ${r.games} | ${r.wins} | ${r.finished} | ${r.errors} | ${r.suspicious} |`);
    L.push("", "errors / suspicious = findings (one per issue per game) on cards of that deck; a card present in several seated decks counts for each.", "");
  }

  const zu = zeroUse(cov);
  const allDecks = [...new Set(zu.map((z) => z.deck))];
  const byUnused = (d: string) => zu.filter((z) => z.deck === d).length;
  const maxDecks = o.maxCoverageDecks ?? 8;
  const decks = allDecks.sort((a, b) => byUnused(b) - byUnused(a) || a.localeCompare(b)).slice(0, maxDecks);
  if (allDecks.length > decks.length) truncated.push(`coverage of ${allDecks.length - decks.length} decks with fewer unused cards not shown`);
  const perDeck = o.maxZeroUsePerDeck ?? 12;
  L.push("## Coverage: cards never used in the whole batch", "", "A card is \"used\" when it was cast, entered the battlefield, had an ability activated or triggered at least once. `seen` = games in which it reached a hand (so unseen = just never drawn). Only the decks with the most unused cards are listed.", "");
  if (!zu.length) L.push("Every card of every deck was used at least once.", "");
  for (const d of decks) {
    const list = zu.filter((z) => z.deck === d);
    const seenNever = list.filter((z) => z.seenGames > 0), unseen = list.filter((z) => z.seenGames === 0);
    L.push(`**${d}**: ${list.length} unused card(s); ${seenNever.length} were drawn but never used${unseen.length ? `, ${unseen.length} never drawn` : ""}`);
    const lines = seenNever.slice(0, perDeck).map((z) => `${z.card} (seen ${z.seenGames}/${z.games})`);
    if (lines.length) L.push(`- drawn, never used: ${lines.join("; ")}`);
    if (seenNever.length > perDeck) truncated.push(`${seenNever.length - perDeck} drawn-but-unused cards of ${d}`);
    if (unseen.length) L.push(`- never drawn: ${trunc(unseen.map((z) => z.card).join(", "), 160)}`);
    L.push("");
  }

  L.push("## Games", "");
  for (const g of games) {
    const rp = o.replayPath?.(g);
    L.push(`- seed ${g.seed}: ${g.decks.join(" | ")} — ${g.finished ? `won by ${g.winner ?? "?"}` : g.reason}, turn ${g.turns}, ${g.actions} actions, ${(g.ms / 1000).toFixed(1)}s, ${g.findings} findings, casts ${g.casts} (no-op ${g.noopCasts})${rp ? `, ${rp}` : ""}`);
  }
  if (truncated.length) { L.push("", "## Truncated", ...[...new Set(truncated)].slice(0, 20).map((t) => `- ${t}`)); }
  return { markdown: L.join("\n") + "\n", truncated, groups };
}
