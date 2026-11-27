import { describe, expect, it } from "vitest";
import { chooseDecision } from "@/kernel/ai/plan";
import { policyAnswer } from "@/kernel/ai/simulate";
import { ctx, mini } from "@/kernel/integration/testgame";

describe("multi-seat player-target effects", () => {
  function schemingGame() {
    const t = mini(["human", "agent", "other-a", "other-b"], { phase: "precombat_main" });
    t.state = { ...t.state, turn: { ...t.state.turn, active: "agent" }, priority: "agent" };
    t.give("agent", "Swamp", "battlefield");
    for (const player of ["human", "agent"]) {
      t.give(player, "Island", "library");
      t.give(player, "Swamp", "library");
    }
    const spell = t.give("agent", "Scheming Symmetry", "hand");
    t.ok({ type: "castSpell", player: "agent", cardId: spell, autoPay: true });
    expect(t.state.pending?.kind).toBe("choose_targets");
    return t;
  }

  it("keeps the Agent among the targets of its beneficial symmetric spell", () => {
    const t = schemingGame();
    const pending = t.state.pending!;
    expect(policyAnswer(pending, t.state, ctx, "agent").ids).toContain("agent");
    expect(chooseDecision(pending, t.state, ctx, "agent").ids).toContain("agent");
  });

  it("gives every targeted player their own search instead of only the first seat", () => {
    const t = schemingGame();
    t.answer({ ids: ["agent", "human"] });
    t.settle();

    const asked: string[] = [];
    for (let i = 0; i < 2; i++) {
      const pending = t.state.pending!;
      expect(pending.kind).toBe("choose_cards");
      asked.push(pending.player);
      t.answer({ ids: [pending.options[0].id] });
    }
    expect(new Set(asked)).toEqual(new Set(["agent", "human"]));
  });
});
