// Soak run3 (Cultivator Colossus, "No visible effect"): an Aura of p2's grants p1's creature "whenever this creature deals damage to an opponent, you may draw a card".
// The creature kills p2; p2's cards leave the game, but the trigger that already triggered must still resolve (CR 113.7a): p1 is asked and draws.
import { describe, expect, it } from "vitest";
import { filler } from "./famkit";
import { realTable } from "./testdb";

describe("a trigger granted by a leaving player's Aura still resolves", () => {
  it("p1 may draw from Snake Umbra's granted trigger after the Aura's owner lost to that very damage", () => {
    const t = realTable(["p1", "p2", "p3"], { Bear: filler("Bear", ["creature"], 2, 2) });
    const bear = t.give("p1", "Bear", "battlefield");
    const aura = t.give("p2", "Snake Umbra", "battlefield"); t.obj(aura).attachedTo = bear; t.obj(aura).attachedToTs = t.obj(bear).timestamp;
    t.give("p1", "Island", "library");
    t.state = { ...t.state, players: t.state.players.map((p) => (p.id === "p2" ? { ...p, life: 2 } : p)) };
    const hand = t.p("p1").hand.length;
    t.ok({ type: "advancePhase", player: "p1" }); t.ok({ type: "advancePhase", player: "p1" });
    t.ok({ type: "declareAttackers", player: "p1", attackers: [{ id: bear, defender: "p2" }] });
    let asked = false;
    for (let i = 0; i < 20 && t.state.turn.phase !== "end_step" && t.state.turn.number === 1; i++) {
      if (t.state.pending) { asked = asked || t.state.pending.kind === "choose_yes_no"; t.ok({ type: "answerDecision", player: t.state.pending.player, decisionId: t.state.pending.id, choice: { yes: true } }); continue; }
      if (t.state.combat?.expect) { const ex = t.state.combat.expect; if (ex.kind === "blockers") for (const p of ex.players) t.ok({ type: "declareBlockers", player: p, blocks: [] }); else break; continue; }
      t.ok(t.state.priority ? { type: "passPriority", player: t.state.priority } : { type: "advancePhase", player: t.state.turn.active });
    }
    expect(t.p("p2").hasLost).toBe(true);
    expect(t.obj(aura)).toBeUndefined();
    expect(asked).toBe(true);
    expect(t.p("p1").hand.length).toBe(hand + 1);
  });
});
