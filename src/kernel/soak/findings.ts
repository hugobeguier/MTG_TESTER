// Soak-test findings: what the automatic detectors report about one game, and the collector that dedupes them inside a game.
// Pure (no fs): the runner writes `findings.json` per game, the digest (digest.ts) groups them across games.
export type Severity = "error" | "suspicious" | "info";
export const SEV_RANK: Record<Severity, number> = { error: 0, suspicious: 1, info: 2 };

export interface Finding {
  severity: Severity;
  /** which detector: exception, degraded, stall, hang, action_cap, unresolved, no_effect, invariant, noop_cast, cast_zone, legal_refused, trigger_audit, ... */
  detector: string;
  /** card name, or "(game)" / "(engine)" when no single card is to blame */
  card: string;
  /** one line; the dedupe key inside a game and across games is detector + card + `key` */
  message: string;
  /** normalised text that makes two occurrences "the same problem" (numbers and ids stripped); defaults to the message */
  key: string;
  seed: number;
  seat?: string;
  turn?: number;
  /** how often it happened inside this game */
  count: number;
  /** log excerpt around the FIRST occurrence in this game (filled by the collector when the game ends) */
  excerpt?: string[];
  /** index into the game's log lines (not saved) */
  at?: number;
}

/** "T7 #123 p2 3 life" -> "T# # p# # life": the same problem at another turn / with other ids has the same key */
export const normaliseKey = (s: string): string => s.replace(/#\d+/g, "#").replace(/\b[tp]\d+\b/g, (m) => m[0]).replace(/\d+/g, "#").replace(/\s+/g, " ").trim().slice(0, 160);

export class FindingCollector {
  private readonly byKey = new Map<string, Finding>();
  constructor(private readonly seed: number, private readonly maxFindings = 80) {}

  add(f: Omit<Finding, "seed" | "count" | "key"> & { key?: string }): void {
    const key = `${f.detector}|${f.card}|${f.key ?? normaliseKey(f.message)}`;
    const hit = this.byKey.get(key);
    if (hit) { hit.count++; return; }
    if (this.byKey.size >= this.maxFindings) return;
    this.byKey.set(key, { ...f, key: f.key ?? normaliseKey(f.message), seed: this.seed, count: 1 });
  }

  get size(): number { return this.byKey.size; }

  /** the findings, with a log excerpt (`before` lines up to and including the first occurrence, `after` lines past it) attached to each */
  finish(log: readonly string[], before = 9, after = 3): Finding[] {
    const out = [...this.byKey.values()];
    for (const f of out) {
      if (f.at !== undefined && log.length) {
        const from = Math.max(0, f.at - before), to = Math.min(log.length, f.at + after + 1);
        f.excerpt = log.slice(from, to).map((l) => (l.length > 220 ? `${l.slice(0, 219)}…` : l));
      }
      delete f.at;
    }
    return out;
  }
}
