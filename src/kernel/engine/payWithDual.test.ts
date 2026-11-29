// An explicit payWith list (the AI's planned payment) must be payable by the engine's own matching: a dual land whose two abilities are separate
// ({T}: Add {G}. {T}: Add {U}.) must not take the G that a plain G source could make (soak run3, Edric: "cannot_pay" right after a legal-looking cast).
import { describe, expect, it } from "vitest";
import { realTable } from "./testdb";

describe("payWith with a dual land listed before a mono-colored source", () => {
  it("casts a {1}{G}{U} spell with Dreamroot Cascade + Elvish Mystic + Sol Ring", () => {
    const t = realTable(["p1", "p2"]);
    const cascade = t.give("p1", "Dreamroot Cascade", "battlefield"); // lowest id: the old greedy order tapped it for the G
    const mystic = t.give("p1", "Elvish Mystic", "battlefield");
    const ring = t.give("p1", "Sol Ring", "battlefield");
    const spell = t.give("p1", "Edric, Spymaster of Trest", "hand");
    const res = t.do({ type: "castSpell", player: "p1", cardId: spell, autoPay: true, payWith: [cascade, mystic, ring] });
    expect(res.error).toBeUndefined();
    expect(t.obj(spell).zone).toBe("stack");
  });

  it("casts {2}{G}{W}{W} with Sunpetal Grove + Brushland + Sungrass Prairie (filter land) + two colorless, whatever the order the colors are asked in", () => {
    const t = realTable(["p1", "p2"]);
    const picks = ["Sunpetal Grove", "Brushland", "Hall of Heliod's Generosity", "Rogue's Passage", "Sungrass Prairie"].map((n) => t.give("p1", n, "battlefield"));
    const spell = t.give("p1", "Sigarda, Host of Herons", "hand");
    const res = t.do({ type: "castSpell", player: "p1", cardId: spell, autoPay: true, payWith: picks });
    expect(res.error).toBeUndefined();
    expect(t.obj(spell).zone).toBe("stack");
  });
});
