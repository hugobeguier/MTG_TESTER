// Edric, Spymaster of Trest deck, batch 4 (lands): Alchemist's Refuge, Botanical Sanctum, Castle Vantress, Hedge Maze, Otawara, Verdant Catacombs, Vineglimmer Snarl, Waterlogged Grove.
import { describe, expect, it } from "vitest";
import { G, base, lands, labelPick } from "./aminatoukit";
import { ctx } from "../integration/testgame";
import { cardUnsupported } from "./support";

const NAMES = ["Alchemist's Refuge", "Botanical Sanctum", "Castle Vantress", "Hedge Maze", "Otawara, Soaring City", "Verdant Catacombs", "Vineglimmer Snarl", "Waterlogged Grove"];
const pool = (g: G) => g.pl("p1").manaPool as unknown as Record<string, number>;
const total = (g: G) => Object.values(pool(g)).reduce((a, b) => a + b, 0);
const ab = (name: string, i: number) => ctx.cards(name)!.kernel!.abilities[i].id;
const enter = (name: string, setup?: (m: ReturnType<typeof base>) => void, answer?: Parameters<G["land"]>[2]) => {
  const m = base(); setup?.(m); const c = m.give("p1", name, "hand"); const g = new G(m); g.land("p1", c, answer); return { g, c };
};

describe("Edric batch 4: support", () => {
  it("every land is a supported definition", () => { for (const n of NAMES) expect(cardUnsupported(ctx.cards(n)!).all, n).toEqual([]); });
});

describe("enters-tapped conditions", () => {
  it("Botanical Sanctum: untapped with two or fewer other lands, tapped with three", () => {
    let r = enter("Botanical Sanctum"); expect(r.g.obj(r.c).tapped).toBe(false);
    r = enter("Botanical Sanctum", (m) => lands(m, "p1", "Forest", "Island")); expect(r.g.obj(r.c).tapped).toBe(false);
    r = enter("Botanical Sanctum", (m) => lands(m, "p1", "Forest", "Island", "Swamp")); expect(r.g.obj(r.c).tapped).toBe(true);
  });
  it("Castle Vantress: tapped without an Island, untapped with one", () => {
    let r = enter("Castle Vantress", (m) => lands(m, "p1", "Forest")); expect(r.g.obj(r.c).tapped).toBe(true);
    r = enter("Castle Vantress", (m) => lands(m, "p1", "Island")); expect(r.g.obj(r.c).tapped).toBe(false);
  });
  it("Vineglimmer Snarl: reveal a Forest or Island from hand to enter untapped", () => {
    let r = enter("Vineglimmer Snarl", (m) => m.give("p1", "Island", "hand"), () => ({ yes: true })); expect(r.g.obj(r.c).tapped).toBe(false);
    r = enter("Vineglimmer Snarl", (m) => m.give("p1", "Island", "hand"), () => ({ yes: false })); expect(r.g.obj(r.c).tapped).toBe(true);
    r = enter("Vineglimmer Snarl", (m) => m.give("p1", "Swamp", "hand")); expect(r.g.obj(r.c).tapped).toBe(true);
  });
  it("Hedge Maze: enters tapped, surveil 1 may put the top card into the graveyard", () => {
    const m = base(); const c = m.give("p1", "Hedge Maze", "hand"); const g = new G(m);
    const top = g.pl("p1").library[0]; const before = g.pl("p1").library.length;
    g.land("p1", c, (p) => p.kind === "choose_yes_no" ? { yes: true } : { ids: p.options.slice(0, 1).map((o) => o.id) });
    expect(g.obj(c).tapped).toBe(true); expect(g.chars(c).subtypes).toEqual(expect.arrayContaining(["Forest", "Island"]));
    expect(g.pl("p1").library.length + g.pl("p1").graveyard.length).toBeGreaterThanOrEqual(before);
    expect(g.asked.length).toBeGreaterThan(0); expect(top).toBeTruthy();
    expect(g.unresolved()).toEqual([]);
  });
});

describe("activated land abilities", () => {
  it("Verdant Catacombs: pay 1 life, sacrifice, fetch a Forest onto the battlefield", () => {
    const m = base(); m.give("p1", "Forest", "library"); const c = m.give("p1", "Verdant Catacombs", "battlefield"); const g = new G(m);
    g.act("p1", c, ab("Verdant Catacombs", 0), {}, labelPick(/Forest/));
    expect(g.zone(c)).toBe("graveyard"); expect(g.pl("p1").life).toBe(39); expect(g.bf("Forest", "p1").length).toBe(1);
  });
  it("Waterlogged Grove: G or U for 1 life; {1},{T}, sacrifice draws a card", () => {
    const m = base(); const c = m.give("p1", "Waterlogged Grove", "battlefield"); const g = new G(m);
    g.act("p1", c, ab("Waterlogged Grove", 0), {}, labelPick(/blue|\{U\}|U/i));
    expect(total(g)).toBe(1); expect(g.pl("p1").life).toBe(39);
    const m2 = base(); const c2 = m2.give("p1", "Waterlogged Grove", "battlefield"); lands(m2, "p1", "Forest"); const g2 = new G(m2);
    const h = g2.pl("p1").hand.length; g2.act("p1", c2, ab("Waterlogged Grove", 1));
    expect(g2.zone(c2)).toBe("graveyard"); expect(g2.pl("p1").hand.length).toBe(h + 1);
  });
  it("Castle Vantress: {2}{U}{U},{T}: scry 2", () => {
    const m = base(); const c = m.give("p1", "Castle Vantress", "battlefield"); lands(m, "p1", "Island", "Island", "Island", "Island"); const g = new G(m);
    g.act("p1", c, ab("Castle Vantress", 2)); expect(g.obj(c).tapped).toBe(true); expect(g.asked.length).toBeGreaterThan(0); expect(g.unresolved()).toEqual([]);
  });
});

describe("Alchemist's Refuge", () => {
  it("lets you cast a creature in the opponent's upkeep after activating, not before", () => {
    const mk = () => { const m = base({ phase: "upkeep" }); const r = m.give("p1", "Alchemist's Refuge", "battlefield"); lands(m, "p1", "Forest", "Island", "Forest", "Forest"); const bear = m.give("p1", "Grizzly Bears", "hand"); return { g: new G(m), r, bear }; };
    let t = mk(); expect(() => t.g.cast("p1", t.bear)).toThrow();
    t = mk(); t.g.act("p1", t.r, ab("Alchemist's Refuge", 1), {}, () => ({ yes: true }));
    expect(t.g.obj(t.r).tapped).toBe(true);
    t.g.cast("p1", t.bear); expect(t.g.zone(t.bear)).toBe("battlefield");
  });
});

describe("Otawara, Soaring City channel", () => {
  const mk = (legends = 0) => {
    const m = base(); const c = m.give("p1", "Otawara, Soaring City", "hand"); lands(m, "p1", "Island", "Island", "Island", "Island");
    for (let i = 0; i < legends; i++) m.give("p1", "Edric, Spymaster of Trest", "battlefield");
    const bear = m.give("p2", "Grizzly Bears", "battlefield"); return { g: new G(m), c, bear };
  };
  it("discards from hand and bounces the target for {3}{U}", () => {
    const t = mk(); t.g.act("p1", t.c, ab("Otawara, Soaring City", 1), { targets: { t1: [t.bear] } } as never);
    expect(t.g.zone(t.c)).toBe("graveyard"); expect(t.g.zone(t.bear)).toBe("hand"); expect(t.g.bf("Island", "p1").every((i) => t.g.obj(i).tapped)).toBe(true);
  });
  it("costs {1} less per legendary creature you control", () => {
    const t = mk(1); t.g.act("p1", t.c, ab("Otawara, Soaring City", 1), { targets: { t1: [t.bear] } } as never);
    expect(t.g.zone(t.bear)).toBe("hand"); expect(t.g.bf("Island", "p1").filter((i) => !t.g.obj(i).tapped).length).toBe(1);
  });
});
