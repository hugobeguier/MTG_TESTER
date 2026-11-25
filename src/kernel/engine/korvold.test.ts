import { describe, expect, it } from "vitest";
import type { CardDef } from "./types";
import { cardUnsupported } from "./support";
import { loadDraft, table } from "./testkit";

const def = (name: string, manaCost: string | undefined, types: string[], extra: Partial<CardDef> = {}): CardDef => ({
  name, manaCost, types, kernel: loadDraft(name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")), ...extra
});

const cards: Record<string, CardDef> = {
  "Bolas's Citadel": def("Bolas's Citadel", "{3}{B}{B}{B}", ["artifact"]),
  "Ramunap Excavator": def("Ramunap Excavator", "{2}{G}", ["creature"], { subtypes: ["Naga", "Cleric"], power: 2, toughness: 3 }),
  "Torment of Hailfire": def("Torment of Hailfire", "{X}{B}{B}", ["sorcery"])
};

describe("Korvold kernel deck", () => {
  it("has no engine-unsupported cards", () => {
    for (const name of ["Bolas's Citadel", "Trail of Crumbs", "Bitter Triumph", "Jadar, Ghoulcaller of Nephalia", "Ramunap Excavator", "Ruthless Technomancer", "Torment of Hailfire", "Bloodghast", "Avenger of Zendikar"]) {
      const meta = cards[name] ?? def(name, undefined, []);
      expect(cardUnsupported(meta).all, name).toEqual([]);
    }
  });

  it("Bolas's Citadel casts the top spell by paying its mana value in life", () => {
    const t = table(["p1", "p2"], { extra: cards });
    t.give("p1", "Bolas's Citadel", "battlefield");
    const top = t.give("p1", "Bear Cub", "library", { top: true });
    const before = t.p("p1").life;
    t.ok({ type: "castSpell", player: "p1", cardId: top, option: "top-library-life", autoPay: true });
    expect(t.obj(top).zone).toBe("stack");
    expect(t.p("p1").life).toBe(before - 2);
  });

  it("Ramunap Excavator lets its controller play a land from their graveyard", () => {
    const t = table(["p1", "p2"], { extra: cards });
    t.give("p1", "Ramunap Excavator", "battlefield");
    const land = t.give("p1", "Forest", "graveyard");
    t.ok({ type: "playLand", player: "p1", cardId: land });
    expect(t.obj(land).zone).toBe("battlefield");
  });

  it("Torment of Hailfire asks every opponent on every iteration", () => {
    const t = table(["p1", "p2", "p3"], { extra: cards });
    t.lands("p1", "Swamp", 3);
    const victim = t.give("p2", "Bear Cub", "battlefield");
    const discarded = t.give("p3", "Forest", "hand");
    const spell = t.give("p1", "Torment of Hailfire", "hand");
    t.ok({ type: "castSpell", player: "p1", cardId: spell, x: 1, autoPay: true });
    let res = t.resolveTop();
    expect(res.pending).toMatchObject({ player: "p2", kind: "choose_option" });
    res = t.answer(res, { ids: ["sacrifice"] });
    expect(t.obj(victim).zone).toBe("graveyard");
    expect(res.pending).toMatchObject({ player: "p3", kind: "choose_option" });
    res = t.answer(res, { ids: ["discard"] });
    expect(res.pending).toBeUndefined();
    expect(t.obj(discarded).zone).toBe("graveyard");
  });
});
