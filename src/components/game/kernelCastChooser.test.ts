// Damn (overload) through the real controller: one way = one click, several ways = the "how to cast" chooser with each way's cost, and the inspector lists the overload with its cost.
import { describe, expect, it } from "vitest";
import { ctxOf, realTable } from "@/kernel/engine/testdb";
import { famCards } from "@/kernel/engine/famkit";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelGameController } from "./kernelController";
import { castNeedsWayChoice } from "./kernelCastChooser";
import { payIfAsked } from "./kernelPaymentKit";

function game(lands: string[]) {
  const t = realTable(["p1", "p2"], { ...famCards });
  for (const l of lands) t.give("p1", l, "battlefield");
  t.give("p1", "Damn", "hand"); t.give("p2", "Gravecrawler", "battlefield");
  t.state = { ...t.state, turn: { ...t.state.turn, active: "p1", number: 2, phase: "precombat_main" }, priority: "p1", passes: [] };
  const ks = KernelSession.fromState(t.state, { ctx: ctxOf(t) as never, seats: { p1: { kind: "human" }, p2: { kind: "agent" } } } as never);
  const c = new KernelGameController(ks, { human: "p1", pace: () => 0 });
  return { ks, c, id: ks.state.players[0].hand.find((i) => ks.state.objects[i].cardName === "Damn")! };
}
const W = ["Plains", "Plains", "Plains", "Plains"], BBWW = ["Swamp", "Swamp", ...W];

describe("castNeedsWayChoice", () => {
  const a = (o?: string, extra: object = {}) => ({ option: o, ...extra }) as never;
  it("asks only when the ways differ", () => {
    expect(castNeedsWayChoice([a()])).toBe(false);
    expect(castNeedsWayChoice([a("overload")])).toBe(false);
    expect(castNeedsWayChoice([a("normal"), a("overload")])).toBe(true);
    expect(castNeedsWayChoice([a("normal"), a("c1", { free: true })])).toBe(false);
    expect(castNeedsWayChoice([a(undefined, { face: "A" }), a(undefined, { face: "B" })])).toBe(false);
  });
});

describe("Damn through the controller", () => {
  it("only overload payable: one click opens the payment for {2}{W}{W} and casts it", () => {
    const { c, id, ks } = game(W);
    c.playCard("p1", id);
    expect(ks.state.pending?.kind).toBe("pay_mana");
    payIfAsked(c);
    expect(ks.state.stack.length).toBe(1);
  });
  it("both payable: asks how to cast, with each cost, instead of silently casting normally", () => {
    const { c, id, ks } = game(BBWW);
    expect(c.cardActions(id).map((x) => x.label)).toEqual(["Cast Damn: Overload ({2}{W}{W}) - each instead of one target"]);
    c.playCard("p1", id);
    const p = ks.state.pending as any;
    expect(p.kind).toBe("choose_cast_option");
    expect(p.options.map((o: any) => o.label)).toEqual(["Pay its mana cost ({B}{B})", "Overload ({2}{W}{W}) - each instead of one target"]);
    expect(c.table().decision?.id).toBeTruthy();
    c.answer(c.table().decision!.id, { ids: ["overload"] });
    payIfAsked(c);
    expect(ks.state.stack.length).toBe(1);
    expect(JSON.stringify(ks.state.stack[0])).toContain("overload");
  });
  it("only the normal way payable: one click, no chooser", () => {
    const { c, id, ks } = game(["Swamp", "Swamp"]);
    c.playCard("p1", id);
    expect(ks.state.pending?.kind).toBe("choose_targets");
  });
});
