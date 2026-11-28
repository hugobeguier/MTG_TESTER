// Sigarda, Host of Herons deck, batch 4 (lands): checklands, shock/fast/slow/pain/filter lands, Pathway faces, the Aura-or-land modal DFC.
import { describe, expect, it } from "vitest";
import { G, base, lands, labelPick, abId } from "./aminatoukit";
import { ctx } from "../integration/testgame";
import { cardUnsupported } from "./support";
import { loadDraftLookup } from "../observer/draftLookup";
import type { Action } from "./types";

const NAMES = ["Bountiful Promenade", "Branchloft Pathway // Boulderloft Pathway", "Brushland", "Canopy Vista", "Fortified Village", "Hushwood Verge", "Overgrown Farmland", "Sungrass Prairie", "Sunpetal Grove", "Temple Garden", "Valgavoth's Lair", "Windswept Heath", "Wooded Bastion", "Yavimaya Hollow", "Strength of the Harvest // Haven of the Harvest"];
const pool = (g: G) => g.pl("p1").manaPool as unknown as Record<string, number>;
const total = (g: G) => Object.values(pool(g)).reduce((a, b) => a + b, 0);
const ab = (name: string, i: number) => ctx.cards(name)!.kernel!.abilities[i].id;
const enter = (name: string, setup?: (m: ReturnType<typeof base>) => void, answer?: Parameters<G["land"]>[2]) => {
  const m = base(); setup?.(m); const c = m.give("p1", name, "hand"); const g = new G(m); g.land("p1", c, answer); return { g, c };
};

describe("Sigarda batch 4: support", () => {
  it("every land is a supported definition and the deck-list spellings resolve", () => {
    for (const n of NAMES) expect(cardUnsupported(ctx.cards(n)!).all, n).toEqual([]);
    const l = loadDraftLookup();
    expect(l.hasDraft("Branchloft Pathway / Boulderloft Pathway")).toBe(true);
    expect(l.hasDraft("Strength of the Harvest / Haven of the Harvest")).toBe(true);
    expect(cardUnsupported(l.lookup("Branchloft Pathway / Boulderloft Pathway")!).all).toEqual([]);
    expect(cardUnsupported(l.lookup("Strength of the Harvest / Haven of the Harvest")!).all).toEqual([]);
  });
});

describe("enters-tapped conditions", () => {
  it("Sunpetal Grove: tapped without a Forest or Plains, untapped with one", () => {
    let r = enter("Sunpetal Grove"); expect(r.g.obj(r.c).tapped).toBe(true);
    r = enter("Sunpetal Grove", (m) => lands(m, "p1", "Plains")); expect(r.g.obj(r.c).tapped).toBe(false);
    r = enter("Sunpetal Grove", (m) => lands(m, "p1", "Island")); expect(r.g.obj(r.c).tapped).toBe(true);
  });
  it("Canopy Vista: needs two basic lands", () => {
    let r = enter("Canopy Vista", (m) => lands(m, "p1", "Forest")); expect(r.g.obj(r.c).tapped).toBe(true);
    r = enter("Canopy Vista", (m) => lands(m, "p1", "Forest", "Island")); expect(r.g.obj(r.c).tapped).toBe(false);
  });
  it("Overgrown Farmland: needs two other lands", () => {
    let r = enter("Overgrown Farmland", (m) => lands(m, "p1", "Forest")); expect(r.g.obj(r.c).tapped).toBe(true);
    r = enter("Overgrown Farmland", (m) => lands(m, "p1", "Forest", "Swamp")); expect(r.g.obj(r.c).tapped).toBe(false);
  });
  it("Bountiful Promenade: tapped in a two-player game (fewer than two opponents)", () => {
    const r = enter("Bountiful Promenade"); expect(r.g.obj(r.c).tapped).toBe(true);
  });
  it("Fortified Village: reveal a Forest or Plains from hand to enter untapped", () => {
    let r = enter("Fortified Village", (m) => m.give("p1", "Forest", "hand"), () => ({ yes: true }));
    expect(r.g.obj(r.c).tapped).toBe(false);
    r = enter("Fortified Village", (m) => m.give("p1", "Forest", "hand"), () => ({ yes: false })); expect(r.g.obj(r.c).tapped).toBe(true);
  });
  it("Temple Garden: pay 2 life to enter untapped", () => {
    let r = enter("Temple Garden", undefined, () => ({ yes: true })); expect(r.g.obj(r.c).tapped).toBe(false); expect(r.g.pl("p1").life).toBe(38);
    r = enter("Temple Garden", undefined, () => ({ yes: false })); expect(r.g.obj(r.c).tapped).toBe(true); expect(r.g.pl("p1").life).toBe(40);
  });
});

describe("mana abilities", () => {
  it("Brushland: colorless is free, G/W costs 1 life", () => {
    const m = base(); const c = m.give("p1", "Brushland", "battlefield"); const g = new G(m);
    g.act("p1", c, abId("Brushland", /^\{T\}: Add \{C\}/));
    expect(pool(g).C).toBe(1); expect(g.pl("p1").life).toBe(40);
    const m2 = base(); const c2 = m2.give("p1", "Brushland", "battlefield"); const g2 = new G(m2);
    g2.act("p1", c2, ab("Brushland", 2));
    expect(pool(g2).W).toBe(1); expect(g2.pl("p1").life).toBe(39);
  });
  it("Hushwood Verge: white only with a Forest or Plains", () => {
    const m = base(); const c = m.give("p1", "Hushwood Verge", "battlefield"); const g = new G(m);
    expect(() => g.act("p1", c, ab("Hushwood Verge", 1))).toThrow();
    const m2 = base(); lands(m2, "p1", "Plains"); const c2 = m2.give("p1", "Hushwood Verge", "battlefield"); const g2 = new G(m2);
    g2.act("p1", c2, ab("Hushwood Verge", 1)); expect(pool(g2).W).toBe(1);
  });
  it("Sungrass Prairie: pay {1}, tap: G and W", () => {
    const m = base(); const c = m.give("p1", "Sungrass Prairie", "battlefield"); lands(m, "p1", "Forest"); const g = new G(m);
    g.act("p1", c, ab("Sungrass Prairie", 0));
    expect(pool(g).G).toBe(1); expect(pool(g).W).toBe(1);
  });
  it("Wooded Bastion: {G/W},{T} makes two mana", () => {
    const m = base(); const c = m.give("p1", "Wooded Bastion", "battlefield"); lands(m, "p1", "Forest"); const g = new G(m);
    g.act("p1", c, ab("Wooded Bastion", 1));
    expect(total(g)).toBe(2);
  });
  it("Valgavoth's Lair: enters tapped, chosen color is the only mana; hexproof", () => {
    const m = base(); const c = m.give("p1", "Valgavoth's Lair", "hand"); const g = new G(m);
    g.land("p1", c, (p) => ({ ids: p.options.filter((o) => /green/i.test(o.label)).slice(0, 1).map((o) => o.id) }));
    expect(g.obj(c).tapped).toBe(true);
    expect(g.chars(c).keywords).toContain("hexproof");
    g.s.objects[c].tapped = false;
    g.act("p1", c, ctx.cards("Valgavoth's Lair")!.kernel!.abilities.find((a) => a.kind === "mana")!.id);
    expect(pool(g).G).toBe(1); expect(total(g)).toBe(1);
  });
});

describe("Windswept Heath / Yavimaya Hollow", () => {
  it("Windswept Heath: pay 1 life, sacrifice, fetch a Forest or Plains onto the battlefield", () => {
    const m = base(); m.give("p1", "Forest", "library"); const c = m.give("p1", "Windswept Heath", "battlefield"); const g = new G(m);
    g.act("p1", c, ab("Windswept Heath", 0), {}, labelPick(/Forest/));
    expect(g.zone(c)).toBe("graveyard"); expect(g.pl("p1").life).toBe(39); expect(g.bf("Forest", "p1").length).toBe(1);
  });
  it("Yavimaya Hollow: regenerates a creature (lethal damage taps it instead of destroying)", () => {
    const m = base(); const c = m.give("p1", "Yavimaya Hollow", "battlefield"); lands(m, "p1", "Forest");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); const g = new G(m);
    g.act("p1", c, ab("Yavimaya Hollow", 1), { targets: { t1: [bear] } } as never);
    g.clean();
    expect(g.obj(c).tapped).toBe(true);
    expect(g.obj(bear).regen).toBe(1);
  });
});

describe("modal double-faced lands", () => {
  it("Branchloft // Boulderloft Pathway: the face chosen on play decides the mana", () => {
    const n = "Branchloft Pathway // Boulderloft Pathway";
    const m = base(); const c = m.give("p1", n, "hand"); const g = new G(m);
    g.do("p1", { type: "playLand", player: "p1", cardId: c, face: "Boulderloft Pathway" } as Action); g.drive();
    expect(g.obj(c).face).toBe("Boulderloft Pathway");
    g.act("p1", c, ctx.cards(n)!.kernel!.abilities.find((a) => a.face === "Boulderloft Pathway")!.id);
    expect(pool(g).W).toBe(1); expect(total(g)).toBe(1);
    const m2 = base(); const c2 = m2.give("p1", n, "hand"); const g2 = new G(m2);
    g2.land("p1", c2); expect(g2.chars(c2).name).toBe("Branchloft Pathway");
    g2.act("p1", c2, ab(n, 0)); expect(pool(g2).G).toBe(1);
  });
  it("Haven of the Harvest face: a land that enters tapped", () => {
    const m = base(); const c = m.give("p1", "Strength of the Harvest // Haven of the Harvest", "hand"); const g = new G(m);
    g.do("p1", { type: "playLand", player: "p1", cardId: c, face: "Haven of the Harvest" } as Action); g.drive();
    expect(g.chars(c).types).toContain("land"); expect(g.obj(c).tapped).toBe(true);
  });
  it("Strength of the Harvest face: Aura gives +1/+1 per creature and/or enchantment you control", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); m.give("p1", "Sol Ring", "battlefield"); m.give("p1", "Zendikar's Roil", "battlefield");
    const c = m.give("p1", "Strength of the Harvest // Haven of the Harvest", "hand"); const g = new G(m);
    g.cast("p1", c, { face: "Strength of the Harvest", targets: { t1: [bear] } } as never);
    expect(g.zone(c)).toBe("battlefield");
    // creatures + enchantments you control: Bears, the Aura, Zendikar's Roil = 3 -> 2/2 becomes 5/5
    expect(g.chars(bear).power).toBe(2 + 3); expect(g.chars(bear).toughness).toBe(2 + 3);
    g.clean();
  });
});
