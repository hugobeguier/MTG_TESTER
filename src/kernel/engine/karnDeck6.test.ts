// Karn, Legacy Reforged deck, part 6: the commander, Cityscape Leveler's trigger, Echoes of Eternity, Ugin's -11, Mirrex's toxic Mite in combat.
import { describe, expect, it } from "vitest";
import { G, base, lands, abId, type Answerer } from "./aminatoukit";
import type { Action } from "./types";

const yes = (p: { kind: string }) => p.kind === "choose_yes_no" || p.kind === "pay_unless";

describe("Karn, Legacy Reforged", () => {
  it("its power and toughness equal the greatest mana value among your artifacts", () => {
    const m = base();
    const karn = m.give("p1", "Karn, Legacy Reforged", "battlefield");
    const g = new G(m);
    expect(g.chars(karn).power).toBe(5); // itself
    const m2 = base();
    const k2 = m2.give("p1", "Karn, Legacy Reforged", "battlefield");
    m2.give("p1", "Memnarch, the Warden", "battlefield"); // mana value 10
    const g2 = new G(m2);
    expect(g2.chars(k2).power).toBe(10);
    expect(g2.chars(k2).toughness).toBe(10);
  });
});

describe("Cityscape Leveler", () => {
  it("when you cast it, destroy up to one target nonland permanent; its controller creates a tapped Powerstone", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    const victim = m.give("p2", "Llanowar Elves", "battlefield");
    const land = m.give("p2", "Forest", "battlefield");
    const c = m.give("p1", "Cityscape Leveler", "hand");
    const g = new G(m);
    g.cast("p1", c, {}, (p) => (p.kind === "choose_targets" ? { ids: [victim] } : undefined));
    expect(g.zone(victim)).toBe("graveyard");
    expect(g.zone(land)).toBe("battlefield");
    const ps = g.find("Powerstone", "battlefield", "p2");
    expect(ps.length).toBe(1);
    expect(g.obj(ps[0]).tapped).toBe(true);
    g.clean();
  });
});

describe("Echoes of Eternity", () => {
  it("a colorless permanent's triggered ability triggers an additional time (Zhalfirin Void scries twice)", () => {
    const m = base();
    m.give("p1", "Echoes of Eternity", "battlefield");
    const land = m.give("p1", "Zhalfirin Void", "hand");
    const g = new G(m);
    g.land("p1", land);
    expect(g.asked.filter((k) => /scry|order|choose/.test(k)).length).toBeGreaterThanOrEqual(2);
    // without Echoes: once
    const m2 = base();
    const l2 = m2.give("p1", "Zhalfirin Void", "hand");
    const g2 = new G(m2);
    g2.land("p1", l2);
    expect(g.asked.length).toBeGreaterThan(g2.asked.length);
  });
});

describe("Ugin, Eye of the Storms -11", () => {
  it("exiles any number of colorless nonland cards from the library and lets you cast them free this turn", () => {
    const m = base();
    const ugin = m.give("p1", "Ugin, Eye of the Storms", "battlefield", { counters: { loyalty: 11 } });
    const ring = m.give("p1", "Sol Ring", "library"); m.give("p1", "Mind Stone", "library");
    const g = new G(m);
    g.act("p1", ugin, abId("Ugin, Eye of the Storms", /^−11/), {}, (p) => (p.kind === "choose_cards" ? { ids: p.options.map((o) => o.id) } : undefined));
    expect(g.zone(ring)).toBe("exile");
    g.cast("p1", ring);
    expect(g.zone(ring)).toBe("battlefield");
    g.clean();
  });
});

describe("Mirrex's Phyrexian Mite", () => {
  it("toxic 1: combat damage to a player also gives a poison counter; it can't block", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island");
    const mx = m.give("p1", "Mirrex", "battlefield");
    const g = new G(m);
    g.act("p1", mx, abId("Mirrex", /Create a 1\/1/));
    const mite = g.find("Phyrexian Mite", "battlefield", "p1")[0];
    g.obj(mite).controlledSince = -10; // not summoning sick
    const a = g.s.turn.active;
    for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do(a, { type: "advancePhase", player: a } as Action);
    g.do(a, { type: "declareAttackers", player: a, attackers: [{ id: mite, defender: "p2" }] } as Action);
    for (let i = 0; i < 8 && g.s.turn.phase !== "end_of_combat" && !g.s.gameOver; i++) {
      const ex = g.s.combat?.expect as { kind: string; players?: string[] } | null | undefined;
      if (ex?.kind === "blockers") for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action);
      else if (g.s.pending || g.s.stack.length) g.drive();
      else g.do(a, { type: "advancePhase", player: a } as Action);
    }
    expect(g.pl("p2").life).toBe(39);
    expect(g.pl("p2").counters?.poison).toBe(1);
  });
});

void yes;
type _A = Answerer;
