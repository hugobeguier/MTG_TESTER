import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import type { LegalAction } from "@/kernel/engine/legal";
import { DEFAULT_STOP_SETTINGS } from "@/lib/priorityStops";
import { KernelGameController } from "./kernelController";
import { buildPriorityExplain, explainLine, realResponses } from "./priorityExplain";

const act = (i: number, kind: LegalAction["kind"], label: string, extra: Partial<LegalAction> = {}): LegalAction => ({ id: `${kind}:${i}`, kind, player: "p1", label, ...extra });

function setup() {
  const t = mini(["p1", "p2"], { phase: "precombat_main" });
  for (let i = 0; i < 5; i++) { t.give("p1", "Swamp", "library"); t.give("p2", "Swamp", "library"); }
  t.give("p1", "Brainstorm", "hand");
  t.give("p2", "Undead Augur", "battlefield");
  t.state = { ...t.state, turn: { ...t.state.turn, active: "p2", number: 2 }, priority: "p1", passes: [] };
  return t;
}

describe("buildPriorityExplain", () => {
  it("returns nothing when the window does not stop", () => {
    expect(buildPriorityExplain(setup().state, [], { stop: false }, "p1")).toBeUndefined();
  });
  it("names Full Control and Stop Next", () => {
    const s = setup().state;
    expect(buildPriorityExplain(s, [], { stop: true, reason: "full_control" }, "p1")?.headline).toMatch(/Full Control/);
    expect(buildPriorityExplain(s, [], { stop: true, reason: "hold_once" }, "p1")?.headline).toMatch(/Stop Next/);
  });
  it("lists at most 5 real responses by name, ignoring mana and passing, with '+N more'", () => {
    const legal: LegalAction[] = [
      act(1, "castSpell", "Cast Counterspell"), act(2, "castSpell", "Cast Opt"), act(3, "castSpell", "Cast Shock"), act(4, "castSpell", "Cast Duress"), act(5, "castSpell", "Cast Dive Down"),
      act(6, "castSpell", "Cast Fog"), act(7, "activateAbility", "Sol Ring: {T}: Add {C}{C}.", { isMana: true }), act(8, "passPriority", "Pass priority")
    ];
    const e = buildPriorityExplain(setup().state, legal, { stop: true, reason: "stack_response" }, "p1")!;
    expect(e.responses).toEqual(["Cast Counterspell", "Cast Opt", "Cast Shock", "Cast Duress", "Cast Dive Down"]);
    expect(e.more).toBe(1);
    expect(explainLine(e)).toContain("You can respond with: Cast Counterspell");
    expect(explainLine(e)).toContain("+1 more");
  });
  it("realResponses is exactly what hasResponse counts (mana-only 'Add' abilities are not responses)", () => {
    const legal = [act(1, "activateAbility", "Treasure: {T}, Sacrifice this artifact: Add one mana of any color."), act(2, "castSpell", "Cast Opt")];
    expect(realResponses(legal, false).map((a) => a.label)).toEqual(["Cast Opt"]);
  });
  it("the controller explains nothing for a mana-less human whose window does not stop", () => {
    const ks = KernelSession.fromState(setup().state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "agent" } } });
    const c = new KernelGameController(ks, { human: "p1", pace: () => 0, stops: DEFAULT_STOP_SETTINGS });
    expect(c.priorityExplain()).toBeUndefined();
  });
});
