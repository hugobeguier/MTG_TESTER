// "Yield to End of Turn" on the kernel table: every priority window of the turn is passed (responses available, opponent's spells on the stack, end step), a real decision
// (declare blockers) still asks and the yield resumes afterwards, and it clears when the turn ends. A friend seat runs the same controller class (kernelSeats), so parity is by construction
// and checked here through a second controller bound to p2.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import type { PlayerId } from "@/kernel/engine/types";
import { KernelGameController } from "./kernelController";
import { DEFAULT_STOP_SETTINGS } from "@/lib/priorityStops";

interface Setup { phase?: "precombat_main"; active?: PlayerId; humanHand?: string[]; aiHand?: string[]; humanBoard?: string[]; aiBoard?: string[] }
function game(o: Setup = {}) {
  const t = mini(["p1", "p2"], { phase: o.phase ?? "precombat_main" });
  for (let i = 0; i < 12; i++) { t.give("p1", "Swamp", "library"); t.give("p2", "Swamp", "library"); }
  for (const n of ["Swamp", "Swamp", "Swamp"]) { t.give("p1", n, "battlefield"); t.give("p2", n, "battlefield"); }
  for (const n of o.humanHand ?? []) t.give("p1", n, "hand");
  for (const n of o.aiHand ?? []) t.give("p2", n, "hand");
  for (const n of o.humanBoard ?? []) t.give("p1", n, "battlefield", { fresh: false });
  for (const n of o.aiBoard ?? []) t.give("p2", n, "battlefield", { fresh: false });
  if (o.active === "p2") t.state = { ...t.state, turn: { ...t.state.turn, active: "p2", number: 2 }, priority: "p2", passes: [] };
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "agent" } } });
  const c = new KernelGameController(ks, { human: "p1", pace: () => 0, stops: DEFAULT_STOP_SETTINGS });
  return { ks, c };
}
const settle = (c: KernelGameController, max = 400): number => { let n = 0; while (n < max && c.needsStep() && c.step()) n++; return n; };

describe("Yield to End of Turn (kernel)", () => {
  it("persists across phases while the player holds an instant (a response is available), and clears when the NEXT turn starts", () => {
    const { ks, c } = game({ humanHand: ["Go for the Throat"], aiBoard: ["Undead Augur"] });
    c.toggleYieldIntent();
    const seen = new Set<string>();
    let n = 0;
    while (n++ < 400 && ks.state.turn.number === 1) {
      if (c.needsStep()) { c.step(); seen.add(String(ks.state.turn.phase)); if (ks.state.turn.number === 1) expect(c.isYielding()).toBe(true); }
      else break;
    }
    // went through combat, the second main phase and the end step without ever stopping for the instant
    expect(seen.has("end_step")).toBe(true);
    expect(ks.state.turn.number).toBeGreaterThanOrEqual(2);
    expect(c.isYielding()).toBe(false);
    expect(ks.degraded).toBeUndefined();
  });

  it("pressed in the end step it still holds until the turn is over (the end step no longer cancels it)", () => {
    const { ks, c } = game({ humanHand: ["Go for the Throat"], aiBoard: ["Undead Augur"] });
    let n = 0;
    while (n++ < 100 && String(ks.state.turn.phase) !== "end_step") { if (c.needsStep()) c.step(); else if (ks.state.turn.active === "p1") c.endTurn(); else c.passPriority(); }
    expect(String(ks.state.turn.phase)).toBe("end_step");
    c.toggleYieldIntent();
    expect(c.isYielding()).toBe(true);
    c.passPriority();
    settle(c, 20);
    if (ks.state.turn.number === 1) expect(c.isYielding()).toBe(true);
  });

  it("persists while an opponent's spell sits on the stack (a creature spell, and a removal spell aimed at the player)", () => {
    const a = game({ active: "p2", aiHand: ["Undead Augur"], humanHand: ["Go for the Throat"], humanBoard: ["Gravecrawler"] });
    a.c.toggleYieldIntent();
    let sawStack = false;
    for (let i = 0; i < 400 && a.ks.state.turn.number === 2 && a.c.needsStep(); i++) { a.c.step(); if (a.ks.state.stack.length) { sawStack = true; expect(a.c.isYielding()).toBe(true); } }
    expect(sawStack).toBe(true);
    const b = game({ active: "p2", aiHand: ["Go for the Throat"], aiBoard: ["Undead Augur"], humanBoard: ["Gravecrawler"], humanHand: ["Go for the Throat"] });
    b.c.toggleYieldIntent();
    let targeted = false;
    for (let i = 0; i < 400 && b.ks.state.turn.number === 2 && b.c.needsStep(); i++) { b.c.step(); if (b.ks.state.stack.length) { targeted = true; expect(b.c.isYielding()).toBe(true); expect(b.c.stopReason()).toBeUndefined(); } }
    expect(targeted).toBe(true);
    // the instant resolved against the human's creature without a prompt
    expect(b.ks.state.players[0].graveyard.some((id) => b.ks.state.objects[id].cardName === "Gravecrawler")).toBe(true);
  });

  it("an opponent-turn yield clears at that turn's end", () => {
    const { ks, c } = game({ active: "p2", aiBoard: ["Undead Augur"], humanHand: ["Go for the Throat"] });
    c.toggleYieldIntent();
    settle(c, 400);
    expect(ks.state.turn.number).toBeGreaterThanOrEqual(3);
    expect(c.isYielding()).toBe(false);
  });

  it("declare blockers with a legal blocker is still a decision; after answering, the yield resumes", () => {
    const { ks, c } = game({ active: "p2", aiBoard: ["Undead Augur"], humanBoard: ["Elvish Mystic"], humanHand: ["Go for the Throat"] });
    c.toggleYieldIntent();
    let asked = false;
    for (let i = 0; i < 400 && ks.state.turn.number === 2; i++) {
      const att = ks.state.combat?.expect;
      if (att?.kind === "attackers" && att.player === "p2") { // force the attack (the AI may decline it)
        const a = ks.legal("p2").find((x) => x.kind === "declareAttackers")!.attackers![0];
        ks.dispatch("p2", { type: "declareAttackers", player: "p2", attackers: [{ id: a.id, defender: "p1" }] });
        continue;
      }
      if (c.needsStep()) { c.step(); continue; }
      const ex = ks.state.combat?.expect;
      if (ex?.kind === "blockers" && ex.players[0] === "p1") { asked = true; expect(c.isYielding()).toBe(true); ks.dispatch("p1", { type: "declareBlockers", player: "p1", blocks: [] }); continue; }
      break;
    }
    expect(asked).toBe(true); // Undead Augur attacks into the lone Elvish Mystic
    expect(ks.state.turn.number >= 2).toBe(true);
    // resumed: the rest of the turn is passed, and the yield ends only with the turn
    settle(c, 400);
    expect(c.isYielding()).toBe(false);
  });

  it("a friend seat (controller bound to p2) yields the same way and is cleared with the turn", () => {
    const t = mini(["p1", "p2"], { phase: "precombat_main" });
    for (let i = 0; i < 12; i++) { t.give("p1", "Swamp", "library"); t.give("p2", "Swamp", "library"); }
    for (const n of ["Swamp", "Swamp", "Swamp"]) { t.give("p1", n, "battlefield"); t.give("p2", n, "battlefield"); }
    t.give("p2", "Go for the Throat", "hand");
    const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human" } } });
    const friend = new KernelGameController(ks, { human: "p2", pace: () => 0, stops: DEFAULT_STOP_SETTINGS });
    friend.toggleYieldIntent();
    expect(friend.isYielding()).toBe(true);
    ks.dispatch("p1", { type: "advancePhase", player: "p1" });
    // the friend is passed through the rest of p1's turn even with an instant in hand
    for (let i = 0; i < 200 && ks.state.turn.number === 1; i++) {
      if (ks.state.priority === "p1") ks.dispatch("p1", ks.state.stack.length ? { type: "passPriority", player: "p1" } : { type: "advancePhase", player: "p1" });
      else if (friend.needsStep()) friend.step();
      else break;
    }
    if (ks.state.turn.number === 1) expect(friend.isYielding()).toBe(true);
    else expect(friend.isYielding()).toBe(false);
  });
});

// a yield is bound to the turn it was pressed in (turn number + active seat), whatever step it was pressed in; the user's own next turn must honour the ticked stops
describe("Yield leak across turns (4 players)", () => {
  const IDS: PlayerId[] = ["p1", "p2", "p3", "p4"];
  function four(startActive: PlayerId, phase: string) {
    const t = mini(IDS, { phase: "precombat_main" });
    for (const id of IDS) { for (let i = 0; i < 12; i++) t.give(id, "Swamp", "library"); for (let i = 0; i < 3; i++) t.give(id, "Swamp", "battlefield"); }
    t.give("p1", "Go for the Throat", "hand");
    const idx = IDS.indexOf(startActive);
    t.state = { ...t.state, turn: { ...t.state.turn, active: startActive, number: idx + 1, phase: phase as never }, priority: startActive, passes: [] };
    const seats: Record<string, { kind: "human" | "agent" }> = { p1: { kind: "human" }, p2: { kind: "agent" }, p3: { kind: "agent" }, p4: { kind: "agent" } };
    const ks = KernelSession.fromState(t.state, { ctx, seats });
    const c = new KernelGameController(ks, { human: "p1", pace: () => 0, stops: DEFAULT_STOP_SETTINGS });
    return { ks, c };
  }
  const phasesOnOwn = (ks: KernelSession, c: KernelGameController): string[] => {
    const stopped: string[] = [];
    for (let i = 0; i < 1500; i++) {
      if (ks.state.turn.active === "p1" && ks.state.turn.number > 1) { stopped.push(String(ks.state.turn.phase)); return stopped; }
      if (c.needsStep()) c.step(); else c.passPriority();
    }
    return stopped;
  };
  for (const phase of ["upkeep", "precombat_main", "beginning_of_combat", "postcombat_main", "end_step", "cleanup"]) {
    it(`pressed during p4's turn at ${phase}: p1's next turn is not yielding and stops at main 1`, () => {
      const { ks, c } = four("p4", phase);
      c.toggleYieldIntent();
      expect(c.isYielding()).toBe(true);
      const first = phasesOnOwn(ks, c);
      expect(ks.state.turn.active).toBe("p1");
      expect(c.isYielding()).toBe(false);
      expect(first.length).toBe(1);
      // the human is asked at their first stop of their own turn (main 1), not carried past it
      for (let i = 0; i < 50 && c.needsStep(); i++) c.step();
      expect(String(ks.state.turn.phase)).toBe("precombat_main");
      expect(ks.state.turn.active).toBe("p1");
      expect(c.isYielding()).toBe(false);
    });
  }
  it("pressed on p1's own turn: the next turn (p2's) and p1's following turn are clean", () => {
    const { ks, c } = four("p1", "precombat_main");
    c.toggleYieldIntent();
    for (let i = 0; i < 1500 && !(ks.state.turn.active === "p1" && ks.state.turn.number > 4); i++) { if (c.needsStep()) c.step(); else if (ks.state.turn.active === "p1") c.endTurn(); else c.passPriority(); }
    expect(c.isYielding()).toBe(false);
    for (let i = 0; i < 50 && c.needsStep(); i++) c.step();
    expect(String(ks.state.turn.phase)).toBe("precombat_main");
  });
});

describe("Yield leak: pressed at every step of an opponent's turn, driven by the real driver loop", () => {
  const IDS: PlayerId[] = ["p1", "p2", "p3", "p4"];
  for (let pressAt = 0; pressAt < 14; pressAt++) {
    it(`press after ${pressAt} automatic steps of p4's turn`, () => {
      const t = mini(IDS, { phase: "precombat_main" });
      for (const id of IDS) { for (let i = 0; i < 12; i++) t.give(id, "Swamp", "library"); for (let i = 0; i < 3; i++) t.give(id, "Swamp", "battlefield"); }
      t.give("p1", "Go for the Throat", "hand");
      t.give("p4", "Undead Augur", "battlefield", { fresh: false });
      t.state = { ...t.state, turn: { ...t.state.turn, active: "p4", number: 4, phase: "untap" as never }, priority: "p4", passes: [] };
      const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "agent" }, p3: { kind: "agent" }, p4: { kind: "agent" } } });
      const c = new KernelGameController(ks, { human: "p1", pace: () => 0, stops: DEFAULT_STOP_SETTINGS });
      let steps = 0;
      while (steps < pressAt && ks.state.turn.active === "p4") { if (c.needsStep()) c.step(); else c.passPriority(); steps++; }
      c.toggleYieldIntent();
      const pressedTurn = ks.state.turn.number;
      for (let i = 0; i < 2000 && !(ks.state.turn.active === "p1" && ks.state.turn.number > pressedTurn); i++) { if (c.needsStep()) c.step(); else if (ks.state.turn.active !== "p1") c.passPriority(); else break; }
      expect(ks.state.turn.active).toBe("p1");
      expect(c.isYielding()).toBe(false);
      for (let i = 0; i < 50 && c.needsStep(); i++) c.step();
      expect(String(ks.state.turn.phase)).toBe("precombat_main");
    });
  }
});

describe("Yield: a stale yield never survives into the next press", () => {
  it("a press after the turn changed starts a fresh yield for the new turn (does not toggle the old one off)", () => {
    const { ks, c } = game({ active: "p2", aiBoard: ["Undead Augur"] });
    c.toggleYieldIntent();
    // advance the engine directly (no controller call in between: nothing has had a chance to expire the yield)
    for (let i = 0; i < 200 && ks.state.turn.number === 2; i++) ks.dispatch(ks.actor!, ks.state.stack.length || ks.actor !== ks.state.turn.active ? { type: "passPriority", player: ks.actor! } : { type: "advancePhase", player: ks.actor! });
    expect(ks.state.turn.number).toBeGreaterThan(2);
    c.toggleYieldIntent();
    expect(c.isYielding()).toBe(true);
    expect(ks.state.turn.number).toBeGreaterThan(2);
  });
});
