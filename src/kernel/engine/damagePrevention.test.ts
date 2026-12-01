// Soak run13: Selfless Squire / Spore Frog resolved with "No visible effect". The shield itself worked; the log said nothing about it.
// Now the shield, what it prevents and "becomes prepared" all have log lines.
import { describe, expect, it } from "vitest";
import { G, base, lands, rich, abId } from "./aminatoukit";

describe("damage prevention is logged", () => {
  it("Selfless Squire: shield line, prevented bolt line, counters, life unchanged", () => {
    const m = base();
    rich(m, "p1"); lands(m, "p1", "Mountain");
    const sq = m.give("p1", "Selfless Squire", "hand");
    const bolt = m.give("p1", "Lightning Bolt", "hand");
    const g = new G(m);
    g.cast("p1", sq);
    const life = g.pl("p1").life;
    g.cast("p1", bolt, { targets: { t1: ["p1"] } });
    expect(g.pl("p1").life).toBe(life);
    const log = g.log().join("\n");
    expect(log).toMatch(/All damage that would be dealt to .* is prevented this turn\./);
    expect(log).toMatch(/3 damage from Lightning Bolt to .* is prevented\./);
    expect(g.noEffect()).toEqual([]);
    expect(g.chars(g.find("Selfless Squire", "battlefield")[0]).power).toBeGreaterThanOrEqual(3);
  });
  it("Spore Frog: sacrificing logs the combat-damage shield", () => {
    const m = base();
    const frog = m.give("p1", "Spore Frog", "battlefield");
    const g = new G(m);
    g.act("p1", frog, abId("Spore Frog", /Sacrifice/));
    expect(g.log().join("\n")).toMatch(/All combat damage that would be dealt is prevented this turn\./);
    expect(g.noEffect()).toEqual([]);
  });
});
