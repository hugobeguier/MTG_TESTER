// Every decision opened by a resolving ability / casting draft names the card that asks (prompt.source.card), even when the card JSON's prompt has no `source`:
// the dialog header, art and eyebrow come from it. Real draft cards of many kinds (scry, surveil, order, X, optional costs, targets, yes/no).
import { describe, expect, it } from "vitest";
import { mini } from "@/kernel/integration/testgame";

const SPELLS = ["Consider", "Brainstorm", "Ponder", "Diabolic Vision", "Magmaquake", "Toxic Deluge", "Torment of Hailfire", "Plumb the Forbidden", "Return to Dust", "Assassin's Trophy", "Portent"];

describe("decisions carry the asking card", () => {
  for (const name of SPELLS) {
    it(name, () => {
      const t = mini(["p1", "p2"], { phase: "precombat_main" });
      for (const l of ["Island", "Swamp", "Mountain", "Forest", "Plains"]) for (let i = 0; i < 3; i++) t.give("p1", l, "battlefield");
      for (let i = 0; i < 8; i++) t.give("p1", i % 2 ? "Island" : "Swamp", "library");
      t.give("p1", "Grizzly Bears", "battlefield"); t.give("p2", "Grizzly Bears", "battlefield"); t.give("p2", "Sol Ring", "battlefield"); t.give("p2", "Forest", "battlefield");
      t.give("p1", "Sphere of Safety", "battlefield");
      const card = t.give("p1", name, "hand");
      t.ok({ type: "castSpell", player: "p1", cardId: card, autoPay: true });
      let seen = 0;
      for (let i = 0; i < 25; i++) {
        const p = t.state.pending;
        if (!p) { if (t.state.stack.length && t.state.priority) { t.settle(); continue; } break; }
        if (p.kind !== "pay_mana" && p.prompt) { seen++; expect(p.prompt.source?.card, `${name}: ${p.prompt.title}`).toBe(name); expect(p.prompt.title, `${name}: title repeats the instruction`).not.toBe(p.prompt.instruction); }
        const opts = p.options.slice(0, Math.max(p.min, p.kind === "choose_targets" ? 1 : 0)).map((o) => o.id);
        t.answer(p.kind === "pay_mana" ? { ids: ["pay"] } : p.numeric ? { number: p.min } : p.kind === "choose_yes_no" ? { yes: true } : p.kind === "order_library" ? { place: { toBottom: [], toGraveyard: [], top: p.options.map((o) => o.id) } } : { ids: opts });
      }
      expect(seen, `${name} opened no decision`).toBeGreaterThan(0);
    });
  }

  it("Witch's Oven: a sacrifice cost with several candidates asks (naming the card); with exactly one it is paid without a question", () => {
    const run = (n: number) => {
      const t = mini(["p1", "p2"], { phase: "precombat_main" });
      const oven = t.give("p1", "Witch's Oven", "battlefield");
      const bears = Array.from({ length: n }, () => t.give("p1", "Grizzly Bears", "battlefield"));
      t.ok({ type: "activateAbility", player: "p1", sourceId: oven, abilityId: "a1" });
      return { t, bears };
    };
    const two = run(2);
    expect(two.t.state.pending?.kind).toBe("choose_cards");
    expect(two.t.state.pending?.prompt.source?.card).toBe("Witch's Oven");
    expect(two.t.state.pending?.options).toHaveLength(2);
    const one = run(1);
    expect(one.t.state.pending ?? undefined).toBeUndefined();
    expect(one.t.state.objects[one.bears[0]].zone).toBe("graveyard");
  });
});
