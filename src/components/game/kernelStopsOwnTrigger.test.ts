// "Stop on my own triggers when I can respond": off by default (your own trigger never stops you), on = the window opens when one of your own triggered abilities
// is on the stack and you have a real (non-mana) response, e.g. Manifold Key on Mana Vault before its draw-step damage.
import { expect, it } from "vitest";
import { mini } from "@/kernel/integration/testgame";
import { DEFAULT_STOP_SETTINGS, stopKey } from "@/lib/priorityStops";
import type { GameState, PlayerId } from "@/kernel/engine/types";
import type { LegalAction } from "@/kernel/engine/legal";
import { buildPriorityExplain, explainLine } from "./priorityExplain";
import { evaluateWindow } from "./kernelStops";

const CAST = { id: "c1", kind: "castSpell", label: "Cast something" } as LegalAction;
const ACT = { id: "a1", kind: "activateAbility", label: "Manifold Key: {1}, {T}: Untap another target artifact." } as LegalAction;
const MANA = { id: "m1", kind: "activateAbility", isMana: true, label: "Island: {T}: Add {U}." } as LegalAction;

function withTrigger(kind: "triggered" | "spell" | "activated", controller: PlayerId) {
  const t = mini(["p1", "p2"], { phase: "draw" as never });
  const st = { ...t.state, turn: { ...t.state.turn, active: "p1" }, priority: "p1", passes: [], stack: [{ id: "s1", kind, sourceId: "x", controller, abilityId: "a", parts: [], x: 0 }] } as unknown as GameState;
  return st;
}
const on = { ...DEFAULT_STOP_SETTINGS, stopOnOwnTrigger: true };

it("default: your own draw-step trigger does not stop you even with a response", () => {
  expect(evaluateWindow({ state: withTrigger("triggered", "p1"), human: "p1", legal: [ACT], settings: DEFAULT_STOP_SETTINGS, holdOnce: false }).stop).toBe(false);
});

it("setting on: stops for your own triggered ability when you can respond", () => {
  const state = withTrigger("triggered", "p1");
  const v = evaluateWindow({ state, human: "p1", legal: [ACT], settings: on, holdOnce: false });
  expect(v).toMatchObject({ stop: true, reason: "own_trigger" });
  const ex = buildPriorityExplain(state, [ACT], v, "p1")!;
  expect(explainLine(ex)).toMatch(/own triggered abilit/);
  expect(explainLine(ex)).toMatch(/Manifold Key/);
});

it("setting on: no real response (only a mana ability) means no stop", () => {
  expect(evaluateWindow({ state: withTrigger("triggered", "p1"), human: "p1", legal: [MANA], settings: on, holdOnce: false }).stop).toBe(false);
});

it("setting on: your own spell or activated ability does not stop you, and neither does an opponent's trigger rule change", () => {
  expect(evaluateWindow({ state: withTrigger("spell", "p1"), human: "p1", legal: [CAST], settings: on, holdOnce: false }).stop).toBe(false);
  expect(evaluateWindow({ state: withTrigger("activated", "p1"), human: "p1", legal: [CAST], settings: on, holdOnce: false }).stop).toBe(false);
});

it("the upkeep and draw step stops work in the grid: a ticked own draw step opens the empty-stack window", () => {
  const t = mini(["p1", "p2"], { phase: "draw" as never });
  const st: GameState = { ...t.state, turn: { ...t.state.turn, active: "p1" }, priority: "p1", passes: [] };
  const ticked = { ...DEFAULT_STOP_SETTINGS, phaseStops: { ...DEFAULT_STOP_SETTINGS.phaseStops, [stopKey("draw step", 0)]: true } };
  expect(evaluateWindow({ state: st, human: "p1", legal: [], settings: ticked, holdOnce: false })).toMatchObject({ stop: true, reason: "own_turn" });
  expect(evaluateWindow({ state: st, human: "p1", legal: [], settings: DEFAULT_STOP_SETTINGS, holdOnce: false }).stop).toBe(false);
  const up = mini(["p1", "p2"], { phase: "upkeep" });
  const su: GameState = { ...up.state, turn: { ...up.state.turn, active: "p1" }, priority: "p1", passes: [] };
  const tu = { ...DEFAULT_STOP_SETTINGS, phaseStops: { ...DEFAULT_STOP_SETTINGS.phaseStops, [stopKey("upkeep step", 0)]: true } };
  expect(evaluateWindow({ state: su, human: "p1", legal: [], settings: tu, holdOnce: false })).toMatchObject({ stop: true, reason: "own_turn" });
});
