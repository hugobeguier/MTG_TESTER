// Stensian Sanguinist (soak run10 seed 10025): "Whenever you attack, target creature gains deathtouch until end of turn. Whenever that creature deals
// combat damage to a player this combat, this creature becomes prepared." The nested delayed trigger names an EVENT ("deals combat damage to a player"),
// not a step: it used to be skipped as `field:create_delayed_trigger.at=undefined`.
import { describe, expect, it } from "vitest";
import { G, base, ids } from "./aminatoukit";
import type { Action } from "./types";

function setup() {
  const m = base();
  const sang = m.give("p1", "Stensian Sanguinist // Exsanguinate", "battlefield");
  const atk = m.give("p1", "Ledger Shredder", "battlefield");
  const g = new G(m);
  return { g, sang, atk };
}
function toDamage(g: G, atk: string, answerTarget: string) {
  for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do("p1", { type: "advancePhase", player: "p1" } as Action);
  g.do("p1", { type: "declareAttackers", player: "p1", attackers: [{ id: atk, defender: "p2" }] } as Action);
  g.drive(ids(answerTarget));
  for (let i = 0; i < 12 && g.s.turn.phase !== "end_of_combat" && g.s.turn.phase !== "postcombat_main"; i++) {
    if (g.s.pending || g.s.stack.length) { g.drive(ids(answerTarget)); continue; }
    if (g.s.combat?.expect) { const ex = g.s.combat.expect as { kind: string; players?: string[] }; if (ex.kind === "blockers") for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action); continue; }
    g.do("p1", { type: "advancePhase", player: "p1" } as Action);
  }
}

describe("delayed trigger on 'deals combat damage to a player' (Stensian Sanguinist)", () => {
  it("target gains deathtouch, deals combat damage, Sanguinist becomes prepared", () => {
    const { g, sang, atk } = setup();
    toDamage(g, atk, atk);
    expect(g.unresolved()).toEqual([]);
    expect(g.pl("p2").life).toBeLessThan(40);
    expect(g.obj(sang).prepared).toBe(true);
    expect(g.log().join("\n")).toMatch(/Stensian Sanguinist.* becomes prepared\./);
    expect(g.noEffect()).toEqual([]);
    expect(g.s.delayedTriggers ?? []).toEqual([]);
    expect(g.log().join("\n")).toMatch(/when that creature deals combat damage to a player this turn/);
  });
  it("target that deals no combat damage to a player leaves Sanguinist unprepared, delayed trigger gone by cleanup", () => {
    const { g, sang, atk } = setup();
    g.do("p1", { type: "advancePhase", player: "p1" } as Action);
    for (let i = 0; i < 3 && g.s.turn.phase !== "declare_attackers"; i++) g.do("p1", { type: "advancePhase", player: "p1" } as Action);
    g.do("p1", { type: "declareAttackers", player: "p1", attackers: [{ id: atk, defender: "p2" }] } as Action);
    g.drive(ids(sang)); // deathtouch goes to the Sanguinist, which stayed home
    for (let i = 0; i < 40 && g.s.turn.number === 1; i++) {
      if (g.s.pending || g.s.stack.length) { g.drive(ids(sang)); continue; }
      if (g.s.combat?.expect) { const ex = g.s.combat.expect as { kind: string; players?: string[] }; if (ex.kind === "blockers") for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action); continue; }
      g.do(g.s.turn.active, { type: "advancePhase", player: g.s.turn.active } as Action);
    }
    expect(g.obj(sang).prepared).toBeFalsy();
    expect(g.s.delayedTriggers ?? []).toEqual([]);
  });
});
