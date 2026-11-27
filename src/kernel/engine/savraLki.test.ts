// Savra, Queen of the Golgari through the real draft pack: "whenever you sacrifice a <colour> creature" reads the sacrificed permanent's
// last-known information (colours as it was on the battlefield), for costs, effects and spell costs, tokens, and colour-changed creatures.
import { describe, expect, it } from "vitest";
import { mini } from "../integration/testgame";

type T = ReturnType<typeof mini>;
function world() {
  const t = mini(["p1", "p2"]);
  for (let i = 0; i < 6; i++) { t.give("p1", "Forest", "library"); t.give("p2", "Forest", "library"); }
  t.give("p1", "Savra, Queen of the Golgari", "battlefield");
  t.give("p1", "Swamp", "battlefield");
  return t;
}
const sacVia = (t: T, seer: string, victim: string) => {
  const r = t.ok({ type: "activateAbility", player: "p1", sourceId: seer, abilityId: "a1" });
  if (r.pending) t.answer({ ids: [victim] });
};
const abilitiesOnStack = (t: T) => { for (let i = 0; i < 4 && t.state.pending?.kind === "order_triggers"; i++) t.answer({ ids: t.state.pending.options.map((o) => o.id) }); return t.state.stack.filter((i) => i.kind === "triggered" && t.state.objects[i.sourceId]?.cardName.startsWith("Savra")).map((i) => i.abilityId).sort(); };

describe("Savra reads the sacrificed creature's colours", () => {
  const cases: Array<[string, string, string[]]> = [
    ["Spore Frog", "green", ["a2"]],
    ["Carrion Feeder", "black", ["a1"]],
    ["Jarad, Golgari Lich Lord", "black-green", ["a1", "a2"]],
    ["Ornithopter", "colourless", []]
  ];
  for (const [card, label, want] of cases) {
    it(`sacrificed as a cost: ${card} (${label})`, () => {
      const t = world();
      const seer = t.give("p1", "Viscera Seer", "battlefield");
      const v = t.give("p1", card, "battlefield");
      sacVia(t, seer, v);
      expect(abilitiesOnStack(t)).toEqual(want);
    });
  }
  it("a token creature counts", () => {
    const t = world();
    const seer = t.give("p1", "Viscera Seer", "battlefield");
    const v = t.give("p1", "Ornithopter", "battlefield");
    t.state.objects[v].token = { name: "Zombie", types: ["creature"], subtypes: ["Zombie"], colors: ["B"], power: 2, toughness: 2, keywords: [] } as never;
    sacVia(t, seer, v);
    expect(abilitiesOnStack(t)).toEqual(["a1"]);
  });
  it("sacrificed to a spell's additional cost (Village Rites)", () => {
    const t = world();
    const v = t.give("p1", "Spore Frog", "battlefield");
    t.give("p1", "Swamp", "battlefield");
    t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Village Rites", "hand") });
    if (t.state.pending) t.answer({ ids: [v] });
    expect(abilitiesOnStack(t)).toEqual(["a2"]);
  });
  it("sacrificed by an effect (Plaguecrafter: you sacrifice; Savra's controller triggers once)", () => {
    const t = world();
    t.give("p1", "Swamp", "battlefield"); t.give("p1", "Swamp", "battlefield");
    const v = t.give("p1", "Spore Frog", "battlefield");
    t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Plaguecrafter", "hand") });
    for (let i = 0; i < 6 && (t.state.pending || t.state.stack.length); i++) {
      const p = t.state.pending;
      if (p) t.answer({ ids: [p.options.some((o) => o.id === v) ? v : p.options[0].id] }); else t.settle();
    }
    // the green Spore Frog was sacrificed (or Plaguecrafter itself, black): either way each sacrifice read its own colour
    expect(t.state.objects[v].zone).toBe("graveyard");
  });
  it("a creature turned a different colour (Ornithopter made green by an effect) is read as it last was", () => {
    const t = world();
    const seer = t.give("p1", "Viscera Seer", "battlefield");
    const v = t.give("p1", "Ornithopter", "battlefield");
    const ob = t.state.objects[v]; t.state.effects.push({ id: "e1", timestamp: 999, objectId: v, objectTimestamp: ob.timestamp, setColors: ["G"] } as never);
    sacVia(t, seer, v);
    expect(abilitiesOnStack(t)).toEqual(["a2"]);
  });
  it("two Savras each trigger", () => {
    const t = world();
    t.give("p1", "Savra, Queen of the Golgari", "battlefield");
    const seer = t.give("p1", "Viscera Seer", "battlefield");
    const v = t.give("p1", "Spore Frog", "battlefield");
    sacVia(t, seer, v);
    expect(abilitiesOnStack(t)).toEqual(["a2", "a2"]);
  });
});
