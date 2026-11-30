// Soak run8: resolutions that showed "No visible effect" now say what happened (Bojuka Bog exiling a non-empty graveyard, storm with nothing cast before,
// experience counters, zero amounts, "chooses none", a copy effect), and the Gyome turn-log filter (see turnLogController.test.ts).
import { describe, expect, it } from "vitest";
import { G, base, rich } from "./aminatoukit";
import { formatEvent } from "../integration/eventLog";

const names = { card: (id?: string) => id ?? "?", player: (id?: string) => id ?? "?" };
const msg = (ev: Record<string, unknown>) => formatEvent(ev as never, names)?.message;

describe("event log lines", () => {
  it("experience counters, zero amounts, choosing none, becoming a copy", () => {
    expect(msg({ type: "player_counters", player: "p1", kind: "experience", amount: 1, total: 3 })).toBe("p1 gets 1 experience counter (now 3).");
    expect(msg({ type: "zero_amount", what: "tokens", player: "p1", name: "Treasure" })).toMatch(/amount is 0, so no Treasure tokens are created/);
    expect(msg({ type: "zero_amount", what: "life", player: "p1" })).toMatch(/no life is gained/);
    expect(msg({ type: "zero_amount", what: "cards", player: "p1" })).toMatch(/no cards are drawn/);
    expect(msg({ type: "zero_amount", what: "copies", player: "p1" })).toMatch(/no copies/);
    expect(msg({ type: "choose_none", player: "p1", why: "chose_none" })).toBe("p1 chooses none.");
    expect(msg({ type: "became_copy", id: "#1", of: "#2", was: "Bridge", name: "Servo", untilEot: true })).toBe("Bridge becomes a copy of Servo until end of turn.");
    expect(msg({ type: "move_none", why: "gone", targeted: true, ids: [] })).toMatch(/already gone: nothing happens/);
  });
});

describe("Bojuka Bog with cards in the graveyard", () => {
  it("logs each exiled card and no longer shows 'No visible effect'", () => {
    const m = base();
    m.give("p2", "Island", "graveyard"); m.give("p2", "Swamp", "graveyard");
    const bog = m.give("p1", "Bojuka Bog", "hand");
    const g = new G(m);
    g.land("p1", bog, (p) => ({ ids: p.options.filter((o) => o.id === "p2").map((o) => o.id) }));
    expect(g.noEffect()).toEqual([]);
    expect(g.log().filter((l) => /is exiled from .*graveyard/.test(l)), g.log().join("\n")).toHaveLength(2);
  });
});

describe("Chatterstorm with no earlier spell", () => {
  it("storm count 0: says no copies are made", () => {
    const m = base(); rich(m);
    m.give("p1", "Forest", "battlefield"); m.give("p1", "Forest", "battlefield");
    const c = m.give("p1", "Chatterstorm", "hand");
    const g = new G(m);
    g.cast("p1", c);
    expect(g.noEffect()).toEqual([]);
    expect(g.log().some((l) => /number of copies is 0/.test(l)), g.log().join("\n")).toBe(true);
  });
});
