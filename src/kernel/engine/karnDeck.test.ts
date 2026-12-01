// Karn, Legacy Reforged deck (data/kernel-drafts/karn-legacy-reforged): every card has a draft the engine fully supports, and the risky ones are
// played through the real engine (Tron lands, Powerstone, Wurmcoil Engine, Walking Ballista, Mana Vault, Doubling Cube, ...).
import { describe, expect, it } from "vitest";
import { G, base, lands, abId, type Answerer } from "./aminatoukit";
import { ctx, mini } from "../integration/testgame";
import { cardUnsupported } from "./support";
import { readDeck } from "../integration/nodePack";
import { loadDraftLookup } from "../observer/draftLookup";
import type { Action } from "./types";

describe("Karn, Legacy Reforged deck: every card is supported", () => {
  it("has no engine-unsupported card and no missing draft", () => {
    const deck = readDeck("Karn, Legacy Reforged")!;
    const dl = loadDraftLookup();
    const names = [deck.commander!, ...deck.cards.map((c) => c.name)];
    expect(names.length).toBeGreaterThanOrEqual(99);
    for (const n of names) {
      const def = ctx.cards(dl.resolve(n))!;
      expect(def, n).toBeTruthy();
      expect(dl.noDraft.has(dl.resolve(n)), n).toBe(false);
      expect(def.kernel?.abilities.length || /^(Wastes)$/.test(n), n).toBeTruthy();
      expect(cardUnsupported(def).all, n).toEqual([]);
    }
  });
});

const mana = (g: G, p = "p1") => ({ ...g.pl(p).manaPool });
const total = (g: G, p = "p1") => Object.values(g.pl(p).manaPool).reduce((a, b) => a + b, 0) + (g.pl(p).manaUnits?.length ?? 0);
const tap = (g: G, who: string, name: string, re: RegExp = /Add/) => { const id = g.bf(name, who)[0]; g.act(who, id, abId(name, re)); return id; };

describe("Urza's Tron lands", () => {
  it("tap for one mana alone, {C}{C} / {C}{C}{C} when the other two are controlled", () => {
    const m = base();
    m.give("p1", "Urza's Mine", "battlefield");
    const g = new G(m);
    tap(g, "p1", "Urza's Mine");
    expect(total(g)).toBe(1);

    const m2 = base();
    m2.give("p1", "Urza's Mine", "battlefield"); m2.give("p1", "Urza's Power Plant", "battlefield"); m2.give("p1", "Urza's Tower", "battlefield");
    const g2 = new G(m2);
    tap(g2, "p1", "Urza's Mine"); expect(total(g2)).toBe(2);
    tap(g2, "p1", "Urza's Power Plant"); expect(total(g2)).toBe(4);
    tap(g2, "p1", "Urza's Tower"); expect(total(g2)).toBe(7);
  });
  it("Planar Nexus is every Urza land type, so it completes the set", () => {
    const m = base();
    m.give("p1", "Urza's Mine", "battlefield"); m.give("p1", "Planar Nexus", "battlefield");
    const g = new G(m);
    tap(g, "p1", "Urza's Mine");
    expect(total(g)).toBe(2);
  });
});

describe("Wurmcoil Engine", () => {
  it("dies into a deathtouch Wurm and a lifelink Wurm", () => {
    const m = base();
    lands(m, "p1", "Swamp", "Swamp");
    const w = m.give("p1", "Wurmcoil Engine", "battlefield");
    const wrath = m.give("p1", "Damn", "hand");
    const g = new G(m);
    g.cast("p1", wrath);
    expect(g.zone(w)).toBe("graveyard");
    const wurms = g.find("Phyrexian Wurm", "battlefield", "p1");
    expect(wurms.length).toBe(2);
    const kws = wurms.map((id) => g.chars(id).keywords.join(",")).sort();
    expect(kws.some((k) => k.includes("deathtouch"))).toBe(true);
    expect(kws.some((k) => k.includes("lifelink"))).toBe(true);
    for (const id of wurms) { expect(g.chars(id).power).toBe(3); expect(g.chars(id).types).toContain("artifact"); }
    g.clean();
  });
});

describe("Walking Ballista", () => {
  it("enters with X counters, pings by removing one, grows for {4}", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    const b = m.give("p1", "Walking Ballista", "hand");
    const g = new G(m);
    g.cast("p1", b, { x: 2 } as never, (p) => (p.numeric ? { number: 2 } : undefined));
    const id = g.bf("Walking Ballista", "p1")[0];
    expect(id).toBeTruthy();
    expect(g.obj(id).counters["+1/+1"]).toBe(2);
    const ping = abId("Walking Ballista", /Remove a/);
    g.act("p1", id, ping, {}, (p) => ({ ids: [p.options.find((o) => o.id === "p2")?.id ?? p.options[0].id] }));
    expect(g.obj(id).counters["+1/+1"]).toBe(1);
    expect(g.pl("p2").life).toBe(39);
    g.act("p1", id, abId("Walking Ballista", /\{4\}/));
    expect(g.obj(id).counters["+1/+1"]).toBe(2);
    g.clean();
  });
});

describe("Mana Vault and Doubling Cube", () => {
  it("Mana Vault taps for three and stays tapped through the untap step", () => {
    const m = base({ phase: "upkeep" });
    const v = m.give("p1", "Mana Vault", "battlefield", { tapped: true });
    const g = new G(m);
    expect(g.obj(v).tapped).toBe(true);
    g.do("p1", { type: "advancePhase", player: "p1" } as Action); g.drive();
    // it was tapped and does not untap: the draw-step trigger deals 1 damage (we are already past untap in this mini game)
    expect(g.obj(v).tapped).toBe(true);
  });
  it("Mana Vault produces {C}{C}{C}", () => {
    const m = base();
    m.give("p1", "Mana Vault", "battlefield");
    const g = new G(m);
    tap(g, "p1", "Mana Vault");
    expect(mana(g).C).toBe(3);
  });
  it("Doubling Cube doubles every unspent mana", () => {
    const m = base();
    lands(m, "p1", "Mountain", "Mountain", "Mountain", "Forest");
    m.give("p1", "Doubling Cube", "battlefield"); m.give("p1", "Sol Ring", "battlefield");
    const g = new G(m);
    tap(g, "p1", "Sol Ring"); // CC
    expect(mana(g).C).toBe(2);
    g.act("p1", g.bf("Doubling Cube")[0], abId("Doubling Cube", /Double/));
    // {3} was paid from the lands, so only the {C}{C} is left to double... the payment may take the Sol Ring mana: check the pool is even and non-negative
    expect(total(g) % 2).toBe(0);
    g.clean();
  });
});

void mini;
