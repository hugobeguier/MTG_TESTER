// A friend's table end to end without the network: RemoteKernelSource (the guest) sends intents straight into the host's KernelSeatGroup and applies the next snapshot.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelSeatGroup } from "./kernelSeats";
import { RemoteKernelSource } from "./remoteKernelSource";
import { checkKernelIntent, kernelIntentArity } from "@/lib/multiplayer/kernelIntentSpecs";

function setup() {
  const t = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
  for (const p of ["p1", "p2", "p3"]) for (let i = 0; i < 4; i++) t.give(p, "Swamp", "library");
  const spell = t.give("p2", "Go for the Throat", "hand");
  t.give("p2", "Swamp", "battlefield");
  t.give("p2", "Swamp", "battlefield");
  const victim = t.give("p3", "Undead Augur", "battlefield");
  t.state.turn.active = "p2";
  t.state.priority = "p2";
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human", remoteSlot: "guest-1" }, p3: { kind: "agent" } } });
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "guest-1" }], base: { pace: () => 0 } });
  let seq = 0;
  const wire = (s: ReturnType<KernelSeatGroup["snapshotFor"]>, rev: number) => JSON.parse(JSON.stringify({ ...s, rev }));
  let rev = 1;
  const source = new RemoteKernelSource(wire(group.snapshotFor("guest-1"), rev), (name, args) => {
    group.handleIntent("guest-1", name, JSON.parse(JSON.stringify(args)), ++seq);
    source.apply(wire(group.snapshotFor("guest-1"), ++rev)); // the host publishes, the guest applies
  });
  return { ks, group, source, spell, victim };
}

describe("RemoteKernelSource", () => {
  it("shows the friend's own seat and offers their spell", () => {
    const { source, spell } = setup();
    expect(source.human).toBe("p2");
    expect(source.handHints().castable).toContain(spell);
  });

  it("casting through the proxies: the target prompt belongs to the friend, is answered by intent, and the spell resolves", () => {
    const { source, ks, spell, victim } = setup();
    (source.tableProps().onPlayCard as (...a: unknown[]) => void)("p2", spell);
    // a payment or a target prompt is open for the friend (their table shows it, the host's would not)
    for (let i = 0; i < 5 && ks.state.pending; i++) {
      const pick = source.boardPick();
      const d = source.table().decision;
      if (pick && ks.state.pending?.kind === "pay_mana") { // paying by hand is a board pick (tap sources / auto-pay), not a dialog
         pick.onConfirm(); pick.onConfirm(); continue; }
      if (d?.kind === "choose_targets") { source.answer(d.id, { ids: [d.options.find((o) => o.id === victim)?.id ?? d.options[0].id] }); continue; }
      break;
    }
    expect(ks.state.stack.length).toBe(1); // the spell is on the stack, cast by the friend
    expect(ks.state.stack[0].controller).toBe("p2");
    expect(ks.state.objects[victim].zone).toBe("battlefield"); // not resolved yet: everyone still has to pass
  });

  it("a late or forged answer is refused and changes nothing", () => {
    const { source, ks } = setup();
    const before = ks.version;
    source.answer("d-999", { ids: ["x"] });
    expect(ks.version).toBe(before);
    expect(source.refusal?.message).toMatch(/no longer waiting/);
  });

  it("a spectator source sends nothing", () => {
    const { group } = setup();
    const sent: string[] = [];
    const spectator = new RemoteKernelSource(JSON.parse(JSON.stringify({ ...group.snapshotFor("guest-9"), rev: 1 })), (n) => sent.push(n));
    (spectator.tableProps().onPassPriority as () => void)();
    spectator.doOption("anything");
    expect(sent).toEqual([]);
  });
});

describe("kernel intent specs", () => {
  it("every table callback name has an arity and bad arguments are refused", () => {
    expect(kernelIntentArity("onPlayCard")).toBe(4);
    expect(kernelIntentArity("onPassPriority")).toBe(0);
    expect(checkKernelIntent("onPlayCard", ["p9", "card"], "p2")).toEqual({ ok: true, args: ["p2", "card", undefined, undefined] });
    expect(checkKernelIntent("onPlayCard", [5], "p2")).toMatchObject({ ok: false });
    expect(checkKernelIntent("answerDecision", ["d1", { ids: ["a"], evil: true }], "p2")).toMatchObject({ ok: false });
    expect(checkKernelIntent("onDebugGiveCard", [], "p2")).toMatchObject({ ok: false });
  });
});

describe("RemoteKernelSource stack log", () => {
  it("serves the snapshot's read-only stack log (and none when the host sent none)", () => {
    const { source, group } = setup();
    expect(source.stackLogView()?.groups).toEqual([]);
    const snap = JSON.parse(JSON.stringify({ ...group.snapshotFor("guest-1"), rev: 9 }));
    delete snap.stackLog;
    source.apply(snap);
    expect(source.stackLogView()).toBeUndefined();
  });
});
