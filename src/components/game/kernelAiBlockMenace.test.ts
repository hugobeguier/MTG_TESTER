// The AI must never ask for an illegal block declaration again and again (soak run9: "Professional Face-Breaker has menace" x75, the turn never ended).
import { describe, expect, it } from "vitest";
import { filler, mk } from "@/kernel/engine/famkit";
import { legalActions } from "@/kernel/engine/legal";
import { resolve } from "@/kernel/engine/resolve";
import { realTable, ctxOf } from "@/kernel/engine/testdb";
import { chooseAiAction } from "./kernelAi";

const menacer = mk("Menace Bear", { manaCost: "{1}", types: ["creature"], subtypes: ["Bear"], power: 2, toughness: 2 }, [{ id: "a1", kind: "keyword", text: "Menace", keyword: { name: "menace" } } as never]);

function setup(blockers: number) {
  const t = realTable(["p1", "p2"], { "Menace Bear": menacer, "Big Wall": filler("Big Wall", ["creature"], 4, 4, []) });
  const atk = t.give("p2", "Menace Bear", "battlefield"); t.obj(atk).controlledSince = -1;
  for (let i = 0; i < blockers; i++) t.give("p1", "Big Wall", "battlefield");
  t.state.turn.active = "p2"; t.state.priority = "p2";
  for (let i = 0; i < 4 && t.state.turn.phase !== "declare_attackers"; i++) t.ok({ type: "advancePhase", player: "p2" });
  t.ok({ type: "declareAttackers", player: "p2", attackers: [{ id: atk, defender: "p1" }] });
  for (let i = 0; i < 6 && t.state.turn.phase !== "declare_blockers"; i++) t.ok({ type: "passPriority", player: t.state.priority! });
  return { t, atk };
}

describe("AI blocks respect menace", () => {
  it("one blocker cannot block a menace attacker: the AI declares a block the engine accepts", () => {
    const { t } = setup(1);
    const c = ctxOf(t) as never;
    const acts = legalActions(t.state, "p1", c);
    expect(acts[0].kind).toBe("declareBlockers");
    const act = chooseAiAction(acts, t.state, c, "p1")!;
    expect(act.type).toBe("declareBlockers");
    expect(resolve(t.state, act, c).error).toBeUndefined();
  });
  it("with two possible blockers it double-blocks the menace attacker", () => {
    const { t, atk } = setup(2);
    const c = ctxOf(t) as never;
    const act = chooseAiAction(legalActions(t.state, "p1", c), t.state, c, "p1")! as { blocks: Array<{ attacker: string }> };
    expect(resolve(t.state, act as never, c).error).toBeUndefined();
    expect(act.blocks.filter((b) => b.attacker === atk).length).toBe(2);
  });
});
