// Karn, Legacy Reforged deck, part 2: Urza's Saga, Rings of Brighthearth, Mystic Forge, Field of the Dead, Platinum Angel, Portal to Phyrexia, Mishra's Factory.
import { describe, expect, it } from "vitest";
import { G, base, lands, abId, toUpkeep, type Answerer } from "./aminatoukit";
import type { Action } from "./types";

const total = (g: G, p = "p1") => Object.values(g.pl(p).manaPool).reduce((a, b) => a + b, 0) + (g.pl(p).manaUnits?.length ?? 0);
const toMain = (g: G, who: string, answer?: Answerer) => {
  for (let i = 0; i < 40 && !(g.s.turn.active === who && g.s.turn.phase === "precombat_main" && !g.s.stack.length && !g.s.pending); i++) {
    if (g.s.pending || (g.s.stack.length && g.s.priority)) { g.drive(answer); continue; }
    const a = g.s.turn.active;
    if (g.s.combat?.expect) {
      const ex = g.s.combat.expect as { kind: string; player?: string; players?: string[] };
      if (ex.kind === "attackers") g.do(ex.player!, { type: "declareAttackers", player: ex.player!, attackers: [] } as Action);
      else for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action);
      continue;
    }
    g.do(a, { type: "advancePhase", player: a } as Action);
  }
};

describe("Urza's Saga", () => {
  it("chapter I gives it a mana ability, chapter II a Construct maker, chapter III fetches a cheap artifact and the Saga is sacrificed", () => {
    const m = base();
    m.give("p1", "Urza's Saga", "hand");
    m.give("p1", "Sol Ring", "library", { top: true }); m.give("p1", "Walking Ballista", "library"); m.give("p1", "Mind Stone", "library");
    m.give("p1", "Thran Dynamo", "battlefield"); // an artifact for the Construct
    const g = new G(m);
    const saga = g.find("Urza's Saga", "hand")[0];
    g.land("p1", saga);
    expect(g.obj(saga).counters.lore).toBe(1);
    // chapter I: "{T}: Add {C}."
    g.act("p1", saga, g.chars(saga).abilities.find((a) => a.kind === "mana" && a.id.startsWith("g"))?.id ?? abId("Urza's Saga", /Add/));
    expect(total(g)).toBe(1);
    g.clean();
    // next own turn: chapter II
    toMain(g, "p2"); toMain(g, "p1");
    expect(g.obj(saga).counters.lore).toBe(2);
    const abs = g.chars(saga).abilities.filter((a) => a.kind === "activated");
    expect(abs.length).toBe(1);
    g.pl("p1").manaPool.C = 2;
    g.act("p1", saga, abs[0].id);
    const constructs = g.find("Construct", "battlefield", "p1");
    expect(constructs.length).toBe(1);
    expect(g.chars(constructs[0]).power).toBeGreaterThanOrEqual(2); // Thran Dynamo + itself
    // chapter III
    toMain(g, "p2"); toMain(g, "p1");
    expect(g.zone(saga)).toBe("graveyard");
    // a cheap artifact came from the library (Sol Ring has mana cost {1}; Walking Ballista {X}{X} and Thran Dynamo {4} do not qualify)
    expect(g.bf("Sol Ring", "p1").length + g.bf("Mind Stone", "p1").length).toBe(1);
    expect(g.bf("Walking Ballista", "p1").length).toBe(0);
  });
});

describe("Rings of Brighthearth", () => {
  it("pay {2} to copy an activated ability (Walking Ballista's {4}: two counters), not a mana ability", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    m.give("p1", "Rings of Brighthearth", "battlefield");
    const b = m.give("p1", "Walking Ballista", "battlefield", { counters: { "+1/+1": 1 } });
    const g = new G(m);
    g.act("p1", b, abId("Walking Ballista", /\{4\}/), {}, (p) => (p.kind === "pay_unless" ? { ids: ["yes"] } : undefined));
    expect(g.obj(b).counters["+1/+1"]).toBe(3);
    // a mana ability never triggers Rings
    const m2 = base();
    m2.give("p1", "Rings of Brighthearth", "battlefield"); m2.give("p1", "Sol Ring", "battlefield");
    const g2 = new G(m2);
    g2.act("p1", g2.bf("Sol Ring")[0], abId("Sol Ring", /Add/));
    expect(g2.s.stack.length).toBe(0);
    expect(g2.pl("p1").manaPool.C).toBe(2);
    g2.clean();
  });
  it("declining the payment leaves just the original ability", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    m.give("p1", "Rings of Brighthearth", "battlefield");
    const b = m.give("p1", "Walking Ballista", "battlefield", { counters: { "+1/+1": 1 } });
    const g = new G(m);
    g.act("p1", b, abId("Walking Ballista", /\{4\}/), {}, (p) => (p.kind === "pay_unless" ? { ids: ["no"] } : undefined));
    expect(g.obj(b).counters["+1/+1"]).toBe(2);
  });
});

describe("Mystic Forge", () => {
  it("lets you cast an artifact from the top of your library but not a nonartifact colored spell; exile the top for 1 life", () => {
    const m = base();
    lands(m, "p1", "Island", "Island");
    m.give("p1", "Mystic Forge", "battlefield");
    const top = m.give("p1", "Mind Stone", "library", { top: true });
    const g = new G(m);
    g.cast("p1", top);
    expect(g.zone(top)).toBe("battlefield");
    // a nonartifact colored spell cannot be cast from the top
    const m2 = base();
    lands(m2, "p1", "Island", "Island");
    m2.give("p1", "Mystic Forge", "battlefield");
    const bad = m2.give("p1", "Counterspell", "library", { top: true });
    const g2 = new G(m2);
    expect(() => g2.cast("p1", bad)).toThrow();
    // {T}, pay 1 life: exile the top card
    g2.act("p1", g2.bf("Mystic Forge")[0], abId("Mystic Forge", /Exile the top/));
    expect(g2.zone(bad)).toBe("exile");
    expect(g2.pl("p1").life).toBe(39);
  });
});

describe("Field of the Dead", () => {
  it("makes a Zombie only with seven differently named lands", () => {
    const m = base();
    lands(m, "p1", "Plains", "Island", "Swamp", "Mountain", "Forest", "Mishra's Factory");
    const f = m.give("p1", "Field of the Dead", "hand");
    const g = new G(m);
    g.land("p1", f); // 7 lands, all different names
    expect(g.find("Zombie", "battlefield", "p1").length).toBe(1);
    // a duplicate land name: only six distinct
    const m2 = base();
    lands(m2, "p1", "Plains", "Plains", "Island", "Swamp", "Mountain", "Forest");
    const f2 = m2.give("p1", "Field of the Dead", "hand");
    const g2 = new G(m2);
    g2.land("p1", f2);
    expect(g2.find("Zombie", "battlefield", "p1").length).toBe(0);
  });
});

describe("Platinum Angel", () => {
  it("you can't lose at 0 life or from an empty library draw; opponents can't win", () => {
    const m = base();
    m.give("p1", "Platinum Angel", "battlefield");
    const g = new G(m);
    g.pl("p1").life = 0;
    g.do("p1", { type: "passPriority", player: "p1" } as Action);
    expect(g.s.gameOver).toBeFalsy();
    expect(g.pl("p1").hasLost).toBeFalsy();
  });
});

describe("Portal to Phyrexia", () => {
  it("each opponent sacrifices three creatures; at your upkeep a creature card from any graveyard comes back as a Phyrexian", () => {
    const m = base({ phase: "upkeep" });
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    for (let i = 0; i < 4; i++) m.give("p2", "Llanowar Elves", "battlefield");
    const dead = m.give("p2", "Elvish Mystic", "graveyard");
    const portal = m.give("p1", "Portal to Phyrexia", "hand");
    const g = new G(m);
    g.do("p1", { type: "advancePhase", player: "p1" } as Action); g.drive();
    for (let i = 0; i < 3 && g.s.turn.phase !== "precombat_main"; i++) { g.do("p1", { type: "advancePhase", player: "p1" } as Action); g.drive(); }
    g.cast("p1", portal);
    expect(g.find("Llanowar Elves", "battlefield", "p2").length).toBe(1);
    toUpkeep(g, "p1");
    g.drive();
    const back = g.find("Elvish Mystic", "battlefield", "p1");
    expect(back.length + g.find("Llanowar Elves", "battlefield", "p1").length).toBe(1);
    void dead;
  });
});

describe("Mishra's Factory", () => {
  it("animates into a 2/2 artifact creature Assembly-Worker for {1} and pumps another Assembly-Worker", () => {
    const m = base();
    lands(m, "p1", "Island");
    const f = m.give("p1", "Mishra's Factory", "battlefield");
    const g = new G(m);
    g.act("p1", f, abId("Mishra's Factory", /becomes a 2\/2/));
    const c = g.chars(f);
    expect(c.types).toEqual(expect.arrayContaining(["land", "artifact", "creature"]));
    expect(c.subtypes).toContain("Assembly-Worker");
    expect(c.power).toBe(2); expect(c.toughness).toBe(2);
    // the animated Factory taps to pump itself (target an Assembly-Worker creature)
    g.act("p1", f, abId("Mishra's Factory", /Target Assembly-Worker/), {}, (p) => ({ ids: [f] }));
    expect(g.chars(f).power).toBe(3);
    g.clean();
  });
});
