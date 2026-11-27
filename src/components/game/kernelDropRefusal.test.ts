// A drag from the hand that the rules refuse must say why on screen (controller.refusal feeds the RefusalToast), and in debug "Cast for free" mode a dropped permanent keeps its spot.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelGameController } from "./kernelController";

function setup(phase: "precombat_main" | "upkeep") {
  const t = mini(["p1", "p2"], { phase });
  for (let i = 0; i < 3; i++) { t.give("p1", "Swamp", "library"); t.give("p2", "Swamp", "library"); }
  t.give("p1", "Swamp", "hand");
  t.give("p1", "Sol Ring", "hand");
  const ks = KernelSession.fromState(t.state, { ctx, display: (() => undefined) as never, seats: { p1: { kind: "human" }, p2: { kind: "agent" } } } as never);
  const c = new KernelGameController(ks, { human: "p1", pace: () => 0 });
  const hand = (n: string) => ks.state.players[0].hand.find((id) => ks.state.objects[id].cardName === n)!;
  return { ks, c, hand };
}

describe("refused drops are surfaced", () => {
  it("a land dropped outside the main phase sets a visible refusal, with a new id each time", () => {
    const { c, hand } = setup("upkeep");
    c.table();
    expect(c.refusal).toBeUndefined();
    c.playCard("p1", hand("Swamp"), { x: 0, z: 0 });
    expect(c.refusal?.message).toMatch(/main phase|priority/i);
    const first = c.refusal!.id;
    c.playCard("p1", hand("Swamp"), { x: 0, z: 0 });
    expect(c.refusal!.id).not.toBe(first);
  });
  it("the table's onDropIgnored prop turns an ignored drop into a refusal", () => {
    const { c } = setup("precombat_main");
    (c.tableProps().onDropIgnored as (m: string) => void)("Drop ignored: test");
    expect(c.refusal?.message).toBe("Drop ignored: test");
  });
  it("an accepted land play sets no refusal", () => {
    const { c, hand } = setup("precombat_main");
    c.table();
    c.playCard("p1", hand("Swamp"), { x: 0, z: 0 });
    expect(c.refusal).toBeUndefined();
  });
});

describe("dragging a multi-face spell", () => {
  it("opens the face prompt for Virtue of Persistence instead of requiring the inspector", () => {
    const t = mini(["p1", "p2"], { phase: "precombat_main" });
    for (let i = 0; i < 8; i++) { t.give("p1", "Swamp", "library"); t.give("p2", "Swamp", "library"); }
    for (let i = 0; i < 7; i++) t.give("p1", "Swamp", "battlefield");
    const virtue = t.give("p1", "Virtue of Persistence", "hand");
    t.give("p2", "Spore Frog", "battlefield");
    const ks = KernelSession.fromState(t.state, { ctx, display: (() => undefined) as never, seats: { p1: { kind: "human" }, p2: { kind: "agent" } } } as never);
    const c = new KernelGameController(ks, { human: "p1", pace: () => 0 });

    c.playCard("p1", virtue, { x: 1.25, z: -0.5 });

    const decision = c.table().decision;
    expect(decision?.kind).toBe("choose_cast_option");
    expect(decision?.title).toMatch(/which face/i);
    expect(decision?.options.map((option) => option.label)).toEqual(expect.arrayContaining(["Virtue of Persistence", "Locthwain Scorn"]));
    expect(c.refusal).toBeUndefined();
  });
});

describe("debug Cast for free keeps the dropped spot", () => {
  it("a land dropped with free-cast ON lands where it was dropped", () => {
    const { c, hand } = setup("precombat_main");
    c.setDebug(true);
    c.toggleFreeCast();
    c.table();
    c.playCard("p1", hand("Swamp"), { x: 1.5, z: -0.75 });
    const land = c.table().session.seats[0].board.battlefield.find((x) => x.name === "Swamp");
    expect(land?.battlefieldPosition).toEqual({ x: 1.5, z: -0.75 });
  });
});
