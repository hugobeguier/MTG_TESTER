// Soak run4 "No visible effect" cases that really were no-ops (or a mutate merge): the log now says what happened. Real draft cards.
import { describe, expect, it } from "vitest";
import { G, base } from "./aminatoukit";

describe("honest log lines instead of 'No visible effect'", () => {
  it("Icetill Explorer landfall with an empty library: nothing to mill", () => {
    const m = base({ lib: false });
    m.give("p1", "Icetill Explorer", "battlefield");
    const land = m.give("p1", "Island", "hand");
    const g = new G(m);
    g.land("p1", land);
    expect(g.noEffect()).toEqual([]);
    expect(g.log().some((l) => /nothing to mill/.test(l)), g.log().join("\n")).toBe(true);
  });
  it("Icetill Explorer landfall with a library: the milled card is logged", () => {
    const m = base();
    m.give("p1", "Icetill Explorer", "battlefield");
    const land = m.give("p1", "Island", "hand");
    const g = new G(m);
    g.land("p1", land);
    expect(g.log().some((l) => / mills /.test(l)), g.log().join("\n")).toBe(true);
  });
});
