// Run9 log gaps: a resolution with nothing to do says so (destroy all tapped creatures with none tapped).
import { describe, expect, it } from "vitest";
import { realTable } from "./testdb";

describe("honest log lines (soak run9)", () => {
  it("Sunblast Angel with no tapped creature logs destroy_none", () => {
    const t = realTable(["p1", "p2"]);
    for (let i = 0; i < 6; i++) t.give("p1", "Plains", "battlefield");
    const a = t.give("p1", "Sunblast Angel", "hand");
    const evs: Array<{ type: string }> = [];
    const r1 = t.ok({ type: "castSpell", player: "p1", cardId: a }); evs.push(...((r1.events ?? []) as unknown as Array<{ type: string }>));
    for (let i = 0; i < 4 && (t.state.stack.length); i++) evs.push(...((t.resolveTop().events ?? []) as unknown as Array<{ type: string }>));
    expect(evs.some((e) => e.type === "destroy_none")).toBe(true);
  });
});
