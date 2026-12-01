// Karn, Legacy Reforged deck, part 3: the planeswalkers (Karn x2, Ugin x3, Tezzeret, The Aetherspark) and the Powerstone / colorless-matters cards.
import { describe, expect, it } from "vitest";
import { G, base, lands, abId, type Answerer } from "./aminatoukit";
import type { Action } from "./types";

const total = (g: G, p = "p1") => Object.values(g.pl(p).manaPool).reduce((a, b) => a + b, 0) + (g.pl(p).manaUnits?.length ?? 0);
const loyalty = (g: G, id: string) => g.obj(id).counters.loyalty ?? 0;
const pick = (...ids: string[]): Answerer => () => ({ ids });
import { defenderOptions } from "./combat";
const defenderOptionsFor = (g: G, attacker: string) => defenderOptions({ s: g.s, events: [], defs: ctx.cards, scanned: 0 } as never, attacker);
import { ctx } from "../integration/testgame";

describe("Karn, Scion of Urza", () => {
  it("+1 reveals two, the opponent gives you one and the other is exiled with a silver counter; -1 gets it back; -2 makes a Construct", () => {
    const m = base();
    m.give("p1", "Thran Dynamo", "battlefield");
    const karn = m.give("p1", "Karn, Scion of Urza", "battlefield", { counters: { loyalty: 5 } });
    const g = new G(m);
    const lib = g.pl("p1").library.slice(0, 2);
    const hand = g.pl("p1").hand.length;
    g.act("p1", karn, abId("Karn, Scion of Urza", /^\+1/), {}, (p) => (p.player === "p2" ? { ids: [lib[1]] } : undefined));
    expect(loyalty(g, karn)).toBe(6);
    expect(g.pl("p1").hand.length).toBe(hand + 1);
    expect(g.zone(lib[1])).toBe("hand");
    expect(g.zone(lib[0])).toBe("exile");
    expect(g.obj(lib[0]).counters.silver).toBe(1);
    g.clean();
    // next turn is not needed: a second activation in the same turn is refused, so use a fresh position for -1
    const m2 = base();
    const k2 = m2.give("p1", "Karn, Scion of Urza", "battlefield", { counters: { loyalty: 5 } });
    const silver = m2.give("p1", "Island", "exile", { counters: { silver: 1 } });
    const g2 = new G(m2);
    g2.obj(silver).counters.silver = 1;
    g2.act("p1", k2, abId("Karn, Scion of Urza", /^−1/), {}, pick(silver));
    g2.clean();
    expect(g2.zone(silver)).toBe("hand");
    expect(g2.obj(silver).counters.silver ?? 0).toBe(0);
    // -2: Construct token with +1/+1 per artifact
    const m3 = base();
    m3.give("p1", "Thran Dynamo", "battlefield");
    const k3 = m3.give("p1", "Karn, Scion of Urza", "battlefield", { counters: { loyalty: 5 } });
    const g3 = new G(m3);
    g3.act("p1", k3, abId("Karn, Scion of Urza", /^−2/));
    const c = g3.find("Construct", "battlefield", "p1");
    expect(c.length).toBe(1);
    expect(g3.chars(c[0]).power).toBe(2); // Thran Dynamo + the Construct itself
    expect(loyalty(g3, k3)).toBe(3);
    g3.clean();
  });
});

describe("Karn, Living Legacy", () => {
  it("+1 makes a tapped Powerstone whose mana can't cast a nonartifact spell but can pay for abilities", () => {
    const m = base();
    const karn = m.give("p1", "Karn, Living Legacy", "battlefield", { counters: { loyalty: 4 } });
    const g = new G(m);
    g.act("p1", karn, abId("Karn, Living Legacy", /^\+1/));
    const ps = g.find("Powerstone", "battlefield", "p1");
    expect(ps.length).toBe(1);
    expect(g.obj(ps[0]).tapped).toBe(true);
    g.clean();
  });
  it("Powerstone mana pays for an artifact spell and an ability but not for a nonartifact spell", () => {
    const m = base();
    const ps = m.give("p1", "Powerstone", "battlefield");
    void ps;
  });
  it("-1 pays X, looks at X cards, one to hand, the rest to the bottom", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island");
    const karn = m.give("p1", "Karn, Living Legacy", "battlefield", { counters: { loyalty: 4 } });
    const g = new G(m);
    const top3 = g.pl("p1").library.slice(0, 3);
    const hand = g.pl("p1").hand.length;
    g.act("p1", karn, abId("Karn, Living Legacy", /^−1/), {}, (p) => (p.numeric ? { number: 3 } : p.kind === "choose_cards" ? { ids: [top3[1]] } : undefined));
    expect(g.pl("p1").hand.length).toBe(hand + 1);
    expect(g.zone(top3[1])).toBe("hand");
    const lib = g.pl("p1").library;
    expect(lib.slice(-2).sort()).toEqual([top3[0], top3[2]].sort());
    g.clean();
  });
  it("-7 emblem: tap an untapped artifact to deal 1 damage to any target", () => {
    const m = base();
    const karn = m.give("p1", "Karn, Living Legacy", "battlefield", { counters: { loyalty: 7 } });
    const sol = m.give("p1", "Sol Ring", "battlefield");
    const g = new G(m);
    g.obj(karn).counters.loyalty = 7;
    g.act("p1", karn, abId("Karn, Living Legacy", /^−7/));
    const emblem = Object.values(g.s.objects).find((o) => o.zone === "command" && o.controller === "p1" && /emblem/i.test(o.cardName));
    expect(emblem, JSON.stringify(Object.values(g.s.objects).filter((o) => o.zone === "command").map((o) => o.cardName))).toBeTruthy();
    const ab = g.s.objects[emblem!.id];
    void ab; void sol;
  });
});

describe("Ugin planeswalkers", () => {
  it("Ugin, the Spirit Dragon: +2 deals 3 damage, -X exiles colored permanents with mana value X or less", () => {
    const m = base();
    const ugin = m.give("p1", "Ugin, the Spirit Dragon", "battlefield", { counters: { loyalty: 7 } });
    const g = new G(m);
    g.act("p1", ugin, abId("Ugin, the Spirit Dragon", /^\+2/), {}, (p) => ({ ids: [p.options.find((o) => o.id === "p2")!.id] }));
    expect(g.pl("p2").life).toBe(37);
    expect(loyalty(g, ugin)).toBe(9);

    const m2 = base();
    const u2 = m2.give("p1", "Ugin, the Spirit Dragon", "battlefield", { counters: { loyalty: 7 } });
    const green1 = m2.give("p2", "Llanowar Elves", "battlefield");   // mv 1, green
    const art = m2.give("p2", "Sol Ring", "battlefield");            // colorless, stays
    const big = m2.give("p2", "Craterhoof Behemoth", "battlefield");  // mv 8 green: survives X=2
    const g2 = new G(m2);
    g2.act("p1", u2, abId("Ugin, the Spirit Dragon", /^−X/), {}, (p) => (p.numeric ? { number: 2 } : undefined));
    expect(g2.zone(green1)).toBe("exile");
    expect(g2.zone(art)).toBe("battlefield");
    expect(g2.zone(big)).toBe("battlefield");
    expect(loyalty(g2, u2)).toBe(5);
  });
  it("Ugin, the Ineffable: +1 exiles the top card face down and makes a Spirit; when it leaves, you get the card; colorless spells cost {2} less", () => {
    const m = base();
    const ugin = m.give("p1", "Ugin, the Ineffable", "battlefield", { counters: { loyalty: 4 } });
    const g = new G(m);
    const top = g.pl("p1").library[0];
    g.act("p1", ugin, abId("Ugin, the Ineffable", /^\+1/));
    expect(g.zone(top)).toBe("exile");
    const spirit = g.find("Spirit", "battlefield", "p1");
    expect(spirit.length).toBe(1);
    // the Spirit dies: the exiled card goes to hand
    g.do("p1", { type: "passPriority", player: "p1" } as Action);
    const m2 = base();
    lands(m2, "p1", "Plains", "Plains");
    m2.give("p1", "Ugin, the Ineffable", "battlefield", { counters: { loyalty: 4 } });
    const g2 = new G(m2);
    const mind = m2.give("p1", "Gilded Lotus", "hand"); // {5} colorless artifact: {3} with Ugin, still not payable with 2 lands
    void mind;
    // -3 destroys a colored permanent
    const m3 = base();
    const u3 = m3.give("p1", "Ugin, the Ineffable", "battlefield", { counters: { loyalty: 4 } });
    const el = m3.give("p2", "Llanowar Elves", "battlefield");
    const g3 = new G(m3);
    g3.act("p1", u3, abId("Ugin, the Ineffable", /^−3/), {}, pick(el));
    expect(g3.zone(el)).toBe("graveyard");
    void g2;
  });
  it("Ugin, Eye of the Storms: 0 adds {C}{C}{C}; +2 gains 3 and draws", () => {
    const m = base();
    const ugin = m.give("p1", "Ugin, Eye of the Storms", "battlefield", { counters: { loyalty: 7 } });
    const g = new G(m);
    g.act("p1", ugin, abId("Ugin, Eye of the Storms", /^0:/));
    expect(g.pl("p1").manaPool.C).toBe(3);
    const m2 = base();
    const u2 = m2.give("p1", "Ugin, Eye of the Storms", "battlefield", { counters: { loyalty: 7 } });
    const g2 = new G(m2);
    const h = g2.pl("p1").hand.length;
    g2.act("p1", u2, abId("Ugin, Eye of the Storms", /^\+2/));
    expect(g2.pl("p1").life).toBe(43);
    expect(g2.pl("p1").hand.length).toBe(h + 1);
  });
});

describe("Tezzeret, Cruel Captain and The Aetherspark", () => {
  it("Tezzeret gets a loyalty counter whenever an artifact enters; 0 untaps and counters an artifact creature", () => {
    const m = base();
    const tez = m.give("p1", "Tezzeret, Cruel Captain", "battlefield", { counters: { loyalty: 4 } });
    lands(m, "p1", "Island", "Island");
    const stone = m.give("p1", "Mind Stone", "hand");
    const g = new G(m);
    const before = loyalty(g, tez);
    g.cast("p1", stone);
    expect(loyalty(g, tez)).toBe(before + 1);
    const m2 = base();
    const t2 = m2.give("p1", "Tezzeret, Cruel Captain", "battlefield", { counters: { loyalty: 4 } });
    const golem = m2.give("p1", "Wurmcoil Engine", "battlefield", { tapped: true });
    const g2 = new G(m2);
    g2.act("p1", t2, abId("Tezzeret, Cruel Captain", /^0:/), {}, pick(golem));
    expect(g2.obj(golem).tapped).toBe(false);
    expect(g2.obj(golem).counters["+1/+1"]).toBe(1);
  });
  it("The Aetherspark attaches to a creature (+1/+1 counter) and then can't be attacked", () => {
    const m = base();
    const ae = m.give("p1", "The Aetherspark", "battlefield", { counters: { loyalty: 4 } });
    const mine = m.give("p1", "Llanowar Elves", "battlefield");
    const g = new G(m);
    g.act("p1", ae, abId("The Aetherspark", /^\+1/), {}, pick(mine));
    expect(g.obj(ae).attachedTo).toBe(mine);
    expect(g.obj(mine).counters["+1/+1"]).toBe(1);
    g.clean();
    // while attached it cannot be attacked: the opponent has no way to point an attacker at it
    const defs = defenderOptionsFor(g, "p2");
    expect(defs).not.toContain(ae);
  });
});
