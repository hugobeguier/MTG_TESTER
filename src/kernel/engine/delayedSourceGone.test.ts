// Soak run8 seed 8023: a decayed Zombie token attacked, was blocked and died; its "sacrifice it at end of combat" delayed trigger stayed queued with the
// dead token as source. Placing that trigger on the stack read the (deleted) source object, every "Pass priority" was refused with "unknown object #N" (1169x).
import { describe, expect, it } from "vitest";
import { G, base } from "./aminatoukit";
import type { Action } from "./types";

describe("a delayed trigger whose source object no longer exists", () => {
  it("still goes on the stack and resolves, and priority can be passed", () => {
    const m = base();
    const g = new G(m);
    
    (g.s.delayedTriggers ??= []).push({ source: "#9999", controller: "p1", steps: [{ kind: "sacrifice_permanent", target: "self" } as never], targets: {}, ctx: { eventObj: "#9999" }, label: "Zombie: at the beginning of the next end of combat, sacrifice a permanent", at: { event: "begin_step", step: "end_of_combat", whose: "each" }, id: "dtX" } as never);
    for (let i = 0; i < 40 && !(g.s.turn.phase === "end_of_combat" && !g.s.stack.length && !g.s.pending); i++) {
      if (g.s.pending || g.s.stack.length) { g.drive(); continue; }
      if (g.s.combat?.expect) { const ex = g.s.combat.expect as { kind: string; player?: string; players?: string[] }; if (ex.kind === "attackers") g.do(ex.player!, { type: "declareAttackers", player: ex.player!, attackers: [] } as Action); else for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action); continue; }
      g.do(g.s.turn.active, { type: "advancePhase", player: g.s.turn.active } as Action);
    }
    expect(g.s.delayedTriggers ?? []).toEqual([]);
    expect(g.s.turn.phase).toBe("end_of_combat");
  });
});
