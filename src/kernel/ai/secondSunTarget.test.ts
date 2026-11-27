import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { chooseDecision, planMain } from "./plan";
import { policyAnswer } from "./simulate";
import { legalActions } from "@/kernel/engine/legal";

describe("AI player targets that benefit their controller", () => {
  function shadowDecision() {
    const t = mini(["human", "agent"], { phase: "precombat_main" });
    t.state = { ...t.state, turn: { ...t.state.turn, active: "agent" }, priority: "agent" };
    for (let i = 0; i < 6; i++) t.give("agent", "Island", "battlefield");
    const shadow = t.give("agent", "Shadow of the Second Sun", "hand");
    t.ok({ type: "castSpell", player: "agent", cardId: shadow, autoPay: true });
    expect(t.state.pending?.kind).toBe("choose_targets");
    return t;
  }

  it("targets the Agent with Shadow of the Second Sun, not the Human", () => {
    const t = shadowDecision();
    const pending = t.state.pending!;
    expect(policyAnswer(pending, t.state, ctx, "agent")).toEqual({ ids: ["agent"] });
    expect(chooseDecision(pending, t.state, ctx, "agent")).toEqual({ ids: ["agent"] });
  });

  it("keeps the self-target in the action plan that the Agent later replays", () => {
    const t = mini(["human", "agent"], { phase: "precombat_main" });
    t.state = { ...t.state, turn: { ...t.state.turn, active: "agent" }, priority: "agent" };
    for (let i = 0; i < 6; i++) t.give("agent", "Island", "battlefield");
    t.give("agent", "Shadow of the Second Sun", "hand");
    const actions = legalActions(t.state, "agent", ctx);
    const plan = planMain(actions, t.state, ctx, "agent", new Set(), {}, { n: 0, cap: 300 });
    expect(plan?.label).toContain("Shadow of the Second Sun");
    expect(plan?.script.find((entry) => entry.kind === "choose_targets")?.choice).toEqual({ ids: ["agent"] });
  });
});
