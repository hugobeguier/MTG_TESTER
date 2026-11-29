// A player who loses (CR 104.3, 800.4) must never stay the actor: priority, the turn, open decisions and declarations all move on, and the game
// only ends when one player is left. Regression for soak run3 seed 3021: the active player drew from an empty library in the draw step and kept priority.
import { describe, expect, it } from "vitest";
import { filler } from "./famkit";
import { table, type Table } from "./testkit";
import type { CardDef } from "./types";

const POOL: Record<string, CardDef> = {
  Titan: { name: "Titan", manaCost: "{1}", types: ["creature"], power: 5, toughness: 5, kernel: { schemaVersion: 2, abilities: [] } },
  Rock: filler("Rock", ["artifact"], 0, 0)
};
const world = (players: string[], phase: "upkeep" | "precombat_main" = "precombat_main"): Table => table(players, { phase, extra: POOL });
const setLife = (t: Table, who: string, life: number) => { t.state = { ...t.state, players: t.state.players.map((p) => (p.id === who ? { ...p, life } : p)) }; };
const lost = (t: Table, who: string) => t.p(who).hasLost;
/** the whole table passes (in priority order) until the stack is empty again or the phase changes */
const passAll = (t: Table) => { const from = t.state.turn; for (let i = 0; i < 12 && !t.state.gameOver && !t.state.pending && t.state.priority && t.state.turn.number === from.number && t.state.turn.phase === from.phase; i++) t.ok({ type: "passPriority", player: t.state.priority }); };

describe("a player who loses stops being the actor", () => {
  it("3 players: drawing from an empty library in the draw step ends that turn and p2 plays next", () => {
    const t = world(["p1", "p2", "p3"], "upkeep");
    for (const id of ["p2", "p3"]) t.give(id, "Rock", "library");
    t.ok({ type: "advancePhase", player: "p1" }); // upkeep -> draw: p1 has no library
    expect(lost(t, "p1")).toBe(true);
    expect(t.state.gameOver).toBeNull();
    expect(t.state.turn.active).toBe("p2");
    expect(t.state.priority).toBe("p2");
    expect(t.state.turn.number).toBe(2);
  });

  it("2 players: the same loss ends the game", () => {
    const t = world(["p1", "p2"], "upkeep");
    t.state = { ...t.state, turn: { ...t.state.turn, number: 2 } }; // no draw on the very first turn of a 2-player game
    t.ok({ type: "advancePhase", player: "p1" });
    expect(t.state.gameOver).toMatchObject({ winner: "p2" });
    expect(t.state.priority).toBeNull();
  });

  it("3 players: the active player loses during their own main phase; priority moves on and the turn then passes to p2", () => {
    const t = world(["p1", "p2", "p3"]);
    setLife(t, "p1", 0);
    t.ok({ type: "playLand", player: "p1", cardId: t.give("p1", "Island", "hand") });
    expect(lost(t, "p1")).toBe(true);
    expect(t.state.priority).toBe("p2");
    passAll(t);
    expect(t.state.turn.active).toBe("p2");
    expect(t.state.priority).toBe("p2");
  });

  it("the active player loses when their spell resolves with the stack otherwise empty: the turn ends at once", () => {
    const t = world(["p1", "p2", "p3"]);
    t.lands("p1", "Island", 2);
    t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Rock", "hand") });
    setLife(t, "p1", 0);
    passAll(t);
    expect(lost(t, "p1")).toBe(true);
    expect(t.state.gameOver).toBeNull();
    expect(t.state.turn.active).toBe("p2");
    expect(t.state.priority).toBe("p2");
  });

  it("with another player's item still on the stack, priority goes to a living player, the item resolves, then the turn ends", () => {
    const t = world(["p1", "p2", "p3"]);
    t.lands("p1", "Island", 2);
    t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Rock", "hand") });
    const [mine] = t.state.stack;
    const theirs = t.give("p2", "Rock", "hand"); // p2's spell sits under p1's
    t.obj(theirs).zone = "stack"; t.state.players[1].hand = t.state.players[1].hand.filter((x) => x !== theirs);
    t.state = { ...t.state, stack: [{ ...mine, id: "sx", objectId: theirs, sourceId: theirs, controller: "p2" }, ...t.state.stack] };
    setLife(t, "p1", 0);
    const depth = t.state.stack.length; for (let i = 0; i < 6 && t.state.stack.length === depth; i++) t.ok({ type: "passPriority", player: t.state.priority! }); // p1's spell resolves, p1 loses
    expect(lost(t, "p1")).toBe(true);
    expect(t.state.stack.length).toBe(1);
    expect(t.state.priority).not.toBe("p1");
    expect(t.state.turn.active).toBe("p1"); // the turn only ends once the stack is empty
    passAll(t);
    expect(t.state.stack.length).toBe(0);
    expect(t.state.turn.active).toBe("p2");
  });

  it("combat damage kills a defender: the game continues, p1 keeps the turn and the dead player's turn is skipped", () => {
    const t = world(["p1", "p2", "p3"]);
    const big = t.give("p1", "Titan", "battlefield");
    setLife(t, "p2", 3);
    t.ok({ type: "advancePhase", player: "p1" }); t.ok({ type: "advancePhase", player: "p1" });
    t.ok({ type: "declareAttackers", player: "p1", attackers: [{ id: big, defender: "p2" }] });
    for (let i = 0; i < 12 && t.state.turn.phase !== "end_step" && t.state.turn.number === 1; i++) t.ok({ type: t.state.priority ? "passPriority" : "advancePhase", player: t.state.priority ?? t.state.turn.active });
    expect(lost(t, "p2")).toBe(true);
    expect(t.state.gameOver).toBeNull();
    expect(t.state.turn.active).toBe("p1");
    // finish the turn: the next turn belongs to p3 (p2 is out)
    for (let i = 0; i < 40 && t.state.turn.number === 1; i++) { const who = t.state.priority; t.ok(who ? { type: "passPriority", player: who } : { type: "advancePhase", player: t.state.turn.active }); }
    expect(t.state.turn.active).toBe("p3");
  });

  it("the last survivor of a 3-player game wins when a second player drops out", () => {
    const t = world(["p1", "p2", "p3"]);
    setLife(t, "p2", 0); setLife(t, "p3", 0);
    t.ok({ type: "playLand", player: "p1", cardId: t.give("p1", "Island", "hand") });
    expect(t.state.gameOver).toMatchObject({ winner: "p1" });
  });
});
