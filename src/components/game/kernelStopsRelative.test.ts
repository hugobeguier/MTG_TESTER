// A friend in a later seat must be stopped in their OWN main phases (the stop keys are relative to the human: 0 = their own turn), not auto-advanced to the end step.
import { expect, it } from "vitest";
import { mini } from "@/kernel/integration/testgame";
import { DEFAULT_STOP_SETTINGS } from "@/lib/priorityStops";
import type { GameState, PlayerId } from "@/kernel/engine/types";
import { evaluateWindow } from "./kernelStops";

function verdict(human: PlayerId, active: PlayerId, phase: string) {
  const t = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
  const st: GameState = { ...t.state, turn: { ...t.state.turn, active, phase: phase as never }, priority: human, passes: [] };
  return evaluateWindow({ state: st, human, legal: [], settings: DEFAULT_STOP_SETTINGS, holdOnce: false });
}

it("every seat is stopped in its own precombat and postcombat main phase and declare attackers", () => {
  for (const p of ["p1", "p2", "p3"] as const) for (const phase of ["precombat_main", "declare_attackers", "postcombat_main"]) expect(verdict(p, p, phase)).toMatchObject({ stop: true, reason: "own_turn" });
});

it("a friend is not stopped in an empty main phase of someone else's turn", () => {
  expect(verdict("p3", "p1", "precombat_main").stop).toBe(false);
});
