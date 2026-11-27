// "Under your control" (CR 110.2a / 400.7): a card put onto the battlefield enters under the control of the player who controls the resolving spell / ability,
// NOT its owner, unless the text says "under its owner's control". Live bug (4 players): Sable's Virtue of Persistence took the human's Witch of the Moors.
import { describe, expect, it } from "vitest";
import { G, abId, base, rich, toUpkeep, ids, type Mini } from "./aminatoukit";
import { mini } from "../integration/testgame";

const pickWitch = (p: { options: Array<{ id: string; label: string }> }) => ({ ids: p.options.filter((o) => /Witch/.test(o.label)).slice(0, 1).map((o) => o.id) });

describe("Virtue of Persistence in a 4-player game: the reanimated creature goes to the trigger's controller", () => {
  for (const where of ["p1", "p3", "p2"] as const) {
    it(`Witch of the Moors in ${where}'s graveyard -> p2's battlefield (p2 controls Virtue), owner stays ${where}`, () => {
      const m: Mini = mini(["p1", "p2", "p3", "p4"], { phase: "precombat_main" });
      for (const p of ["p1", "p2", "p3", "p4"]) for (let i = 0; i < 12; i++) m.give(p, i % 2 ? "Island" : "Swamp", "library");
      m.give("p2", "Virtue of Persistence", "battlefield");
      const w = m.give(where, "Witch of the Moors", "graveyard");
      const g = new G(m);
      toUpkeep(g, "p2", pickWitch);
      expect(g.zone(w)).toBe("battlefield");
      expect(g.obj(w).controller).toBe("p2");
      expect(g.obj(w).owner).toBe(where);
      expect(g.pl("p2").graveyard).not.toContain(w);
      expect(g.s.battlefield).toContain(w);
      g.clean();
    });
  }
});

describe("table: effect resolved by p1 on a creature card OWNED by p2 (in p2's graveyard)", () => {
  const setup = () => { const m = base(); rich(m); const w = m.give("p2", "Witch of the Moors", "graveyard"); return { m, w }; };
  const check = (g: G, w: string) => { expect(g.zone(w)).toBe("battlefield"); expect(g.obj(w).controller).toBe("p1"); expect(g.obj(w).owner).toBe("p2"); g.clean(); };
  it("Virtue of Persistence (upkeep)", () => { const { m, w } = setup(); m.give("p1", "Virtue of Persistence", "battlefield"); const g = new G(m); toUpkeep(g, "p1", pickWitch); check(g, w); });
  it("Debtors' Knell (upkeep)", () => { const { m, w } = setup(); m.give("p1", "Debtors' Knell", "battlefield"); const g = new G(m); toUpkeep(g, "p1", pickWitch); check(g, w); });
  it("Reanimate (spell)", () => { const { m, w } = setup(); const c = m.give("p1", "Reanimate", "hand"); const g = new G(m); g.cast("p1", c, { targets: { t1: [w] } } as never); check(g, w); });
  it("Animate Dead (Aura)", () => { const { m, w } = setup(); const c = m.give("p1", "Animate Dead", "hand"); const g = new G(m); g.cast("p1", c, { targets: { t1: [w] } } as never); check(g, w); });
  it("Parting Gust (no gift): returns under its OWNER's control (p2 owns the creature p1 exiled)", () => {
    const m = base(); rich(m); const v = m.give("p2", "Witch of the Moors", "battlefield"); m.state.objects[v].controller = "p1";
    const c = m.give("p1", "Parting Gust", "hand"); const g = new G(m);
    g.cast("p1", c, { targets: { t1: [v] } } as never, (p) => (p.kind === "choose_cast_option" ? { ids: [] } : undefined));
    for (let i = 0; i < 40 && g.s.turn.phase !== "end_step"; i++) g.do(g.s.turn.active, { type: "advancePhase", player: g.s.turn.active } as never);
    g.drive();
    const back = g.find("Witch of the Moors", "battlefield");
    expect(back).toHaveLength(1); expect(g.obj(back[0]).controller).toBe("p2");
  });
  it("Aminatou -1: 'exile another target permanent you own, then return it under your control' (owned by p1, controlled by p2)", () => {
    const m = base(); const am = m.give("p1", "Aminatou, the Fateshifter", "battlefield", { counters: { loyalty: 6 } });
    const v = m.give("p1", "Witch of the Moors", "battlefield"); m.state.objects[v].controller = "p2";
    const g = new G(m);
    g.act("p1", am, abId("Aminatou, the Fateshifter", /^[−-]1/), { targets: { t1: [v] } });
    const back = g.find("Witch of the Moors", "battlefield");
    expect(back).toHaveLength(1); expect(g.obj(back[0]).controller).toBe("p1");
  });
});

describe("Virtue of Persistence OWNED by another player but controlled by p2 (cast from exile with Mind's Dilation)", () => {
  it("the upkeep trigger belongs to the controller (p2) and reanimates under p2's control", () => {
    const m: Mini = mini(["p1", "p2", "p3", "p4"], { phase: "precombat_main" });
    for (const p of ["p1", "p2", "p3", "p4"]) for (let i = 0; i < 12; i++) m.give(p, i % 2 ? "Island" : "Swamp", "library");
    const v = m.give("p1", "Virtue of Persistence", "battlefield"); m.state.objects[v].controller = "p2";
    const w = m.give("p1", "Witch of the Moors", "graveyard");
    const g = new G(m);
    toUpkeep(g, "p2", pickWitch);
    expect(g.zone(w)).toBe("battlefield"); expect(g.obj(w).controller).toBe("p2"); expect(g.obj(w).owner).toBe("p1");
  });
});
