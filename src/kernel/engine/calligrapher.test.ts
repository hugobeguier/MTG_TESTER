// Combat Calligrapher: "that attacking player creates a tapped 2/1 Inkling with flying that's attacking that opponent".
import { describe, expect, it } from "vitest";
import { filler } from "./famkit";
import { cardUnsupported } from "./support";
import { realDef, realTable } from "./testdb";

describe("Combat Calligrapher attack trigger", () => {
  it("the attacking player (not the Calligrapher's controller) gets a tapped, attacking Inkling aimed at the attacked opponent", () => {
    const t = realTable(["p1", "p2", "p3"], { "Test Bear": filler("Test Bear", ["creature"], 2, 2, []) });
    expect(cardUnsupported(realDef("Combat Calligrapher")!).all.filter((n) => n.includes("create_tokens"))).toEqual([]);
    t.give("p1", "Combat Calligrapher", "battlefield");
    const bear = t.give("p2", "Test Bear", "battlefield"); t.obj(bear).controlledSince = -1;
    t.state.turn.active = "p2"; t.state.priority = "p2";
    for (let i = 0; i < 4 && t.state.turn.phase !== "declare_attackers"; i++) t.ok({ type: "advancePhase", player: "p2" });
    t.ok({ type: "declareAttackers", player: "p2", attackers: [{ id: bear, defender: "p3" }] });
    for (let i = 0; i < 12 && (t.state.stack.length || t.state.triggerQueue.length); i++) { if (t.state.stack.length) t.resolveTop(); else t.ok({ type: "passPriority", player: t.state.priority! }); }
    const ink = t.state.battlefield.map((id) => t.obj(id)).find((o) => o.token?.name === "Inkling" || o.cardName === "Inkling");
    expect(ink).toBeTruthy();
    expect(ink!.controller).toBe("p2");
    expect(ink!.tapped).toBe(true);
    expect(t.state.combat!.attackers.some((a) => a.id === ink!.id && a.defender === "p3")).toBe(true);
  });
});
