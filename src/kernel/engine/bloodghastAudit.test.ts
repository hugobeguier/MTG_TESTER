// Soak run10 seed 10013: the trigger audit flagged Bloodghast's landfall ("return this card from your graveyard") as "condition met, never on the stack"
// because it counted the ability while Bloodghast sat on the BATTLEFIELD, where a graveyard-zone trigger cannot fire. The engine side is checked too.
import { describe, expect, it } from "vitest";
import { G, base } from "./aminatoukit";
import { ctx } from "../integration/testgame";
import { TriggerAudit } from "../soak/triggerAudit";

describe("Bloodghast landfall (a graveyard-zone trigger)", () => {
  it("the audit does not count it while Bloodghast is on the battlefield", () => {
    const m = base();
    m.give("p1", "Bloodghast", "battlefield");
    const land = m.give("p1", "Island", "battlefield");
    const g = new G(m);
    const audit = new TriggerAudit(ctx);
    audit.observe(g.s, [{ type: "etb", id: land, player: "p1" } as never], 1);
    const ab = ctx.cards("Bloodghast")!.kernel!.abilities.find((a) => a.kind === "triggered")!;
    expect(audit.rows().find((r) => r.card === "Bloodghast" && r.ability === ab.id)?.met ?? 0).toBe(0);
  });
  it("the engine returns it from the graveyard when a land enters", () => {
    const m = base();
    const bg = m.give("p1", "Bloodghast", "graveyard");
    const land = m.give("p1", "Island", "hand");
    const g = new G(m);
    g.land("p1", land);
    expect(g.zone(bg)).toBe("battlefield");
  });
});
