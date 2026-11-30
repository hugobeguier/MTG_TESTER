// A friend in a later seat must be stopped in their OWN main phases (the stop keys are relative to the human: 0 = their own turn), not auto-advanced to the end step.
// On someone else's turn nobody is asked to "pass priority" when they have nothing to answer with; their own turn keeps its ticked stops.
import { expect, it } from "vitest";
import { mini } from "@/kernel/integration/testgame";
import { DEFAULT_STOP_SETTINGS } from "@/lib/priorityStops";
import type { GameState, PlayerId } from "@/kernel/engine/types";
import type { LegalAction } from "@/kernel/engine/legal";
import { evaluateWindow } from "./kernelStops";

const PLAY_LAND = { id: "l1", kind: "playLand", label: "Play Island" } as LegalAction;
const CAST = { id: "c1", kind: "castSpell", label: "Cast something" } as LegalAction;

function verdict(human: PlayerId, active: PlayerId, phase: string, legal: LegalAction[] = [PLAY_LAND], settings = DEFAULT_STOP_SETTINGS) {
  const t = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
  const st: GameState = { ...t.state, turn: { ...t.state.turn, active, phase: phase as never }, priority: human, passes: [] };
  return evaluateWindow({ state: st, human, legal, settings, holdOnce: false });
}

it("every seat with something to do is stopped in its own precombat and postcombat main phase and declare attackers", () => {
  for (const p of ["p1", "p2", "p3"] as const) for (const phase of ["precombat_main", "declare_attackers", "postcombat_main"]) expect(verdict(p, p, phase)).toMatchObject({ stop: true, reason: "own_turn" });
});

it("a friend is not stopped in an empty main phase of someone else's turn", () => {
  expect(verdict("p3", "p1", "precombat_main", [CAST]).stop).toBe(false);
});

it("on their OWN turn the ticked stops open even with nothing to do", () => {
  for (const p of ["p1", "p2", "p3"] as const) for (const phase of ["precombat_main", "declare_attackers", "postcombat_main"]) expect(verdict(p, p, phase, [])).toMatchObject({ stop: true, reason: "own_turn" });
});

it("on someone else's turn nothing to answer with means no window", () => {
  for (const phase of ["precombat_main", "declare_attackers", "end_step"]) expect(verdict("p2", "p1", phase, []).stop).toBe(false);
});

it("Full Control still opens every own window, even with nothing to do", () => {
  expect(verdict("p1", "p1", "precombat_main", [], { ...DEFAULT_STOP_SETTINGS, fullControl: true })).toMatchObject({ stop: true, reason: "full_control" });
});
