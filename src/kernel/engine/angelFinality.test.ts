// Angel of Finality (soak run10 seed 10001): "exile target player's graveyard" resolved with "No visible effect" when that graveyard was empty.
// The zone form of move_card_zone (who + from + all) now logs the empty graveyard (like Bojuka Bog) and, when it is not empty, exiles every card.
import { describe, expect, it } from "vitest";
import { G, base, lands } from "./aminatoukit";

const run = (fill: boolean) => {
  const m = base();
  lands(m, "p1", "Plains", "Plains", "Plains", "Plains");
  const angel = m.give("p1", "Angel of Finality", "hand");
  const cards = fill ? [m.give("p2", "Island", "graveyard"), m.give("p2", "Swamp", "graveyard")] : [];
  const g = new G(m);
  g.cast("p1", angel, {}, (p) => (p.kind === "choose_targets" || p.options.some((o) => o.id === "p2") ? { ids: ["p2"] } : undefined));
  return { g, cards };
};
describe("Angel of Finality: exile target player's graveyard", () => {
  it("empty graveyard: an honest log line, not 'No visible effect'", () => {
    const { g } = run(false);
    expect(g.unresolved()).toEqual([]);
    expect(g.noEffect()).toEqual([]);
    expect(g.log().join("\n")).toMatch(/graveyard is empty: nothing exiled/);
  });
  it("non-empty graveyard: every card is exiled", () => {
    const { g, cards } = run(true);
    for (const c of cards) expect(g.zone(c)).toBe("exile");
    expect(g.noEffect()).toEqual([]);
  });
});
