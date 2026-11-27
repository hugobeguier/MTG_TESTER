import { describe, expect, it } from "vitest";
import { policyAnswer } from "@/kernel/ai/simulate";
import { toTableState } from "@/kernel/integration/tableState";
import { ctx, mini } from "@/kernel/integration/testgame";

function resolvingRoaster(controller = "human") {
  const t = mini(["human", "agent"], { phase: "precombat_main" });
  t.state = { ...t.state, turn: { ...t.state.turn, active: controller }, priority: controller };
  const fodder = [t.give(controller, "Grizzly Bears", "battlefield"), t.give(controller, "Grizzly Bears", "battlefield")];
  for (let i = 0; i < 5; i++) t.give(controller, "Forest", "battlefield");
  const roaster = t.give(controller, "Ribtruss Roaster", "hand");
  t.ok({ type: "castSpell", player: controller, cardId: roaster, autoPay: true });
  t.settle();
  return { t, fodder, roaster };
}

describe("Devour", () => {
  it("shows the entering Human controller an any-number creature picker and applies the chosen count", () => {
    const { t, fodder, roaster } = resolvingRoaster();
    const decision = toTableState(t.state, "human", { ctx }).decision!;
    expect(decision).toMatchObject({ kind: "choose_cards", title: "Devour 1", min: 0, max: 2 });
    expect(decision.sourceCard?.name).toBe("Ribtruss Roaster");
    expect(decision.options.map((option) => option.id).sort()).toEqual([...fodder].sort());

    t.answer({ ids: fodder });
    expect(t.state.objects[roaster].zone).toBe("battlefield");
    expect(t.state.objects[roaster].counters["+1/+1"]).toBe(2);
    expect(fodder.map((id) => t.state.objects[id].zone)).toEqual(["graveyard", "graveyard"]);
  });

  it("lets an Agent devour its creature tokens without sacrificing its real creatures", () => {
    const { t, fodder } = resolvingRoaster("agent");
    t.state.objects[fodder[0]].token = { name: "Bear", types: ["creature"], subtypes: ["Bear"], colors: [], keywords: [], power: 2, toughness: 2 };
    const pending = t.state.pending!;
    expect(policyAnswer(pending, t.state, ctx, "agent")).toEqual({ ids: [fodder[0]] });
  });
});
