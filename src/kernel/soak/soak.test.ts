// Soak tooling: the state invariant checker finds each kind of corruption (and is silent on a healthy game), the finding collector dedupes, and the digest
// groups findings by card across games.
import { describe, expect, it } from "vitest";
import "../engine/resolve";
import { mini } from "../integration/testgame";
import { checkInvariants, countCards } from "./invariants";
import { FindingCollector, normaliseKey, type Finding } from "./findings";
import { drawPods } from "./pods";
import { deckTable, groupFindings, renderDigest, zeroUse, type GameCoverage, type GameInfo } from "./digest";

const codes = (m: ReturnType<typeof mini>, cardCounts?: Record<string, number>): string[] => checkInvariants(m.state, { cardCounts }).map((v) => v.code);

function healthy() {
  const m = mini();
  m.give("p1", "Forest", "library"); m.give("p1", "Forest", "hand"); m.give("p2", "Island", "library");
  const bear = m.give("p1", "Grizzly Bears", "battlefield");
  const gy = m.give("p2", "Island", "graveyard");
  return { m, bear, gy };
}

describe("soak invariants", () => {
  it("accepts a healthy position", () => {
    const { m } = healthy();
    expect(codes(m, countCards(m.state))).toEqual([]);
  });

  it("finds an object listed in two zones, a missing id and a zone mismatch", () => {
    const { m, bear, gy } = healthy();
    const s = structuredClone(m.state);
    s.players[0].hand.push(bear); // also in the hand while on the battlefield
    s.players[0].graveyard.push("#9999"); // not an object
    s.objects[gy].zone = "exile"; // the list says graveyard
    m.state = s;
    const c = codes(m);
    expect(c).toContain("in_two_lists");
    expect(c).toContain("id_missing");
    expect(c).toContain("zone_mismatch");
  });

  it("finds orphans, nobody's cards, negative counters, bad attachments and lost cards", () => {
    const { m, bear } = healthy();
    const start = countCards(m.state);
    const s = structuredClone(m.state);
    s.battlefield = s.battlefield.filter((id) => id !== bear); // still claims "battlefield", listed nowhere
    const owned = m.give("p2", "Grizzly Bears", "battlefield");
    s.objects[owned] = structuredClone(m.state.objects[owned]);
    m.state = s;
    expect(codes(m, start)).toContain("orphan_object");
    const t = healthy();
    const s2 = structuredClone(t.m.state);
    s2.objects[t.bear].owner = "nobody";
    s2.objects[t.bear].counters = { "+1/+1": -2 };
    s2.objects[t.bear].attachedTo = "#404";
    t.m.state = s2;
    const c = codes(t.m);
    expect(c).toContain("no_owner");
    expect(c).toContain("negative_counter");
    expect(c).toContain("attached_missing");
    const u = healthy();
    const start2 = countCards(u.m.state);
    const s3 = structuredClone(u.m.state);
    s3.players[1].graveyard = []; delete s3.objects[u.gy];
    u.m.state = s3;
    expect(codes(u.m, start2)).toContain("card_count_changed");
  });

  it("finds a token that persists outside the battlefield and a player at 0 life who has not lost", () => {
    const { m, bear } = healthy();
    const s = structuredClone(m.state);
    s.objects[bear].token = { name: "Bear", types: ["creature"], subtypes: [], colors: [], keywords: [], power: 2, toughness: 2 };
    s.battlefield = s.battlefield.filter((id) => id !== bear);
    s.objects[bear].zone = "graveyard";
    s.players[0].graveyard.push(bear);
    s.players[1].life = 0;
    m.state = s;
    const c = codes(m);
    expect(c).toContain("token_outside_battlefield");
    expect(c).toContain("alive_at_zero_life");
  });
});

const finding = (o: Partial<Finding> & { seed: number }): Finding => ({ severity: "suspicious", detector: "no_effect", card: "Card A", message: "did nothing at turn 4", key: normaliseKey("did nothing at turn 4"), count: 1, ...o });

describe("soak findings and digest", () => {
  it("dedupes inside a game, ignoring numbers and ids, and attaches the excerpt", () => {
    const cc = new FindingCollector(7);
    cc.add({ severity: "error", detector: "invariant", card: "Foo", message: "#12 has 3 counters", at: 5 });
    cc.add({ severity: "error", detector: "invariant", card: "Foo", message: "#98 has 4 counters", at: 9 });
    const log = Array.from({ length: 20 }, (_, i) => `line ${i}`);
    const out = cc.finish(log, 2, 1);
    expect(out).toHaveLength(1);
    expect(out[0].count).toBe(2);
    expect(out[0].excerpt).toEqual(["line 3", "line 4", "line 5", "line 6"]);
    expect(out[0].seed).toBe(7);
  });

  it("groups by card across games, counts games, keeps the first seed and sorts errors first", () => {
    const groups = groupFindings([
      finding({ seed: 11, card: "Quiet Card", severity: "info", detector: "noop_cast" }),
      finding({ seed: 12, card: "Busy Card" }), finding({ seed: 13, card: "Busy Card", count: 3 }), finding({ seed: 14, card: "Busy Card" }),
      finding({ seed: 15, card: "Broken Card", severity: "error", detector: "invariant", message: "orphan", key: "orphan" }),
      finding({ seed: 11, card: "Busy Card", detector: "legal_refused", message: "refused", key: "refused" })
    ]);
    expect(groups.map((g) => g.card)).toEqual(["Broken Card", "Busy Card", "Quiet Card"]);
    const busy = groups[1];
    expect(busy.games).toBe(4);
    expect(busy.issues).toHaveLength(2);
    expect(busy.issues[0]).toMatchObject({ detector: "no_effect", games: 3, total: 5 });
    expect(busy.issues[0].first.seed).toBe(12);
  });

  it("lists cards that were never used, and renders a bounded digest with oracle text", () => {
    const use = (n: number, seen = 1) => ({ copies: 1, seen, cast: n, resolved: 0, etb: 0, trig: 0, act: 0 });
    const cov: GameCoverage[] = [{ D: { Used: use(2), Dead: use(0), Unseen: use(0, 0) } }, { D: { Used: use(0), Dead: use(0), Unseen: use(0, 0) } }];
    expect(zeroUse(cov).map((z) => z.card).sort()).toEqual(["Dead", "Unseen"]);
    expect(zeroUse(cov).find((z) => z.card === "Dead")).toMatchObject({ seenGames: 2, games: 2 });
    const games: GameInfo[] = [11, 12, 13].map((seed) => ({ seed, dir: `g-${seed}`, decks: ["D"], finished: false, reason: "turn cap", turns: 9, actions: 100, ms: 1000, findings: 1, casts: 3, noopCasts: 0, replay: "replay.json" }));
    const many = Array.from({ length: 60 }, (_, i) => finding({ seed: 11 + (i % 3), card: `Card ${i}`, excerpt: Array.from({ length: 30 }, (_, k) => `l${k}`) }));
    const { markdown, truncated } = renderDigest(games, many, cov, { maxCards: 10, oracle: (c) => `oracle of ${c}`, replayPath: (g) => `replay/${g.dir}` });
    expect(markdown).toContain("oracle of Card 0");
    expect(markdown).toContain("replay/g-11");
    expect(markdown).toContain("Dead (seen 2/2)");
    expect(markdown.split("### ").length - 1).toBe(10);
    expect(truncated.join(" ")).toContain("50 lower-ranked card groups");
    expect(markdown.length).toBeLessThan(20000);
  });
});

describe("soak pod rotation", () => {
  const pool = Array.from({ length: 18 }, (_, i) => `Deck ${i}`);
  it("is deterministic from the seed and prefix-stable", () => {
    expect(drawPods(pool, 4, 40, 1000)).toEqual(drawPods(pool, 4, 40, 1000));
    expect(drawPods(pool, 4, 40, 1000)).not.toEqual(drawPods(pool, 4, 40, 1001));
    expect(drawPods(pool, 4, 10, 1000)).toEqual(drawPods(pool, 4, 40, 1000).slice(0, 10));
  });
  it("covers every deck about equally and never repeats a deck inside a pod", () => {
    const pods = drawPods(pool, 4, 40, 7);
    const n = new Map<string, number>();
    for (const p of pods) { expect(p).toHaveLength(4); expect(new Set(p).size).toBe(4); for (const d of p) n.set(d, (n.get(d) ?? 0) + 1); }
    expect(n.size).toBe(18);
    expect(Math.max(...n.values()) - Math.min(...n.values())).toBeLessThanOrEqual(1); // 160 seats / 18 decks = 8.9
    expect(drawPods(pool, 3, 6, 1).flat().length).toBe(18);
    expect(new Set(drawPods(pool, 3, 6, 1).flat()).size).toBe(18); // 6 pods of 3 = every deck exactly once
  });
  it("shrinks the pod when the pool is smaller, and varies the seat order", () => {
    expect(drawPods(["A", "B", "C"], 4, 3, 1).every((p) => p.length === 3 && new Set(p).size === 3)).toBe(true);
    expect(new Set(drawPods(pool, 4, 20, 3).map((p) => p[0])).size).toBeGreaterThan(5);
  });
  it("digest attributes findings to decks and renders a per-deck table", () => {
    const games: GameInfo[] = [{ seed: 1, dir: "g1", decks: ["X", "Y"], finished: true, winner: "X", reason: "won", turns: 5, actions: 9, ms: 1, findings: 1, casts: 0, noopCasts: 0 }];
    const f = [finding({ seed: 1, card: "Shared", severity: "error" })];
    const t = deckTable(games, f, () => ["X", "Y"]);
    expect(t.find((r) => r.deck === "X")).toMatchObject({ games: 1, wins: 1, errors: 1 });
    expect(t.find((r) => r.deck === "Y")).toMatchObject({ wins: 0, errors: 1 });
    const { markdown } = renderDigest(games, f, [], { decksOfCard: () => ["X", "Y"], reproCommand: (g) => `repro ${g.seed}` });
    expect(markdown).toContain("Decks: X | Y");
    expect(markdown).toContain("| X | 1 | 1 | 1 | 1 | 0 |");
    expect(markdown).toContain("repro 1");
  });
});
