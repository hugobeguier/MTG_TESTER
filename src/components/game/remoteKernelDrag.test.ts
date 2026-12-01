// A friend dragging a permanent: the table shows it at the dropped spot at once, only the DROP is sent, and the host's snapshot takes the overlay over without a flicker.
import { describe, expect, it, vi } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelSeatGroup } from "./kernelSeats";
import { RemoteKernelSource } from "./remoteKernelSource";

function setup() {
  const t = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
  for (const p of ["p1", "p2", "p3"]) for (let i = 0; i < 4; i++) t.give(p, "Swamp", "library");
  t.give("p2", "Swamp", "battlefield");
  t.state.turn.active = "p2";
  t.state.priority = "p2";
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human", remoteSlot: "g" }, p3: { kind: "agent" } } });
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "g" }], base: { pace: () => 0 } });
  let rev = 1, seq = 100;
  const wire = () => JSON.parse(JSON.stringify({ ...group.snapshotFor("g"), rev: ++rev }));
  const sent: { name: string; args: unknown[]; seq: number }[] = [];
  const source = new RemoteKernelSource(wire(), (name, args) => { sent.push({ name, args, seq: ++seq }); }, () => seq); // the host answers later, by hand
  const mine = () => source.table().session.seats.find((s) => s.id === "p2" || s.kind === "human")!;
  const card = () => mine().board.battlefield[0];
  return { group, source, sent, wire, card };
}

describe("friend-side optimistic drag", () => {
  it("shows the card where it is dragged, sends nothing until the drop, then ONE intent", () => {
    const { source, sent, card } = setup();
    const id = card().id;
    const props = source.tableProps().onMoveBattlefieldCard as (...a: unknown[]) => void;
    props("p2", id, { x: 1, z: 1 }, "drag");
    props("p2", id, { x: 2, z: 2 }, "drag");
    expect(sent).toHaveLength(0);
    expect(card().battlefieldPosition).toEqual({ x: 2, z: 2 });
    props("p2", id, { x: 3, z: 4 }, "drop");
    expect(sent.map((s) => s.name)).toEqual(["onMoveBattlefieldCard"]);
    expect(sent[0].args[2]).toEqual({ x: 3, z: 4 });
    expect(card().battlefieldPosition).toEqual({ x: 3, z: 4 });
  });

  it("keeps the drop through a snapshot published before the host ran it, and releases it once the host's snapshot shows the spot", () => {
    const { source, sent, card, group, wire } = setup();
    const id = card().id;
    const props = source.tableProps().onMoveBattlefieldCard as (...a: unknown[]) => void;
    props("p2", id, { x: 3, z: 4 }, "drop");
    source.apply(wire()); // old position, no ack yet
    expect(card().battlefieldPosition).toEqual({ x: 3, z: 4 });
    const before = source.table();
    group.handleIntent("g", "onMoveBattlefieldCard", JSON.parse(JSON.stringify(sent[0].args)), sent[0].seq);
    source.apply(wire());
    expect(card().battlefieldPosition).toEqual({ x: 3, z: 4 }); // the host's own value now
    expect(source.table()).not.toBe(before);
    source.apply(wire()); // nothing left to overlay: the snapshot alone drives the table
    expect(card().battlefieldPosition).toEqual({ x: 3, z: 4 });
  });

  it("a refused drop (answered with an error) snaps back to the host's position", () => {
    const { source, sent, card, group, wire } = setup();
    const id = card().id;
    const was = card().battlefieldPosition;
    const props = source.tableProps().onMoveBattlefieldCard as (...a: unknown[]) => void;
    props("p2", id, { x: 3, z: 4 }, "drop");
    group.handleIntent("g", "onMoveBattlefieldCard", ["p3", id, { x: "far", z: 0 }], sent[0].seq); // refused by validation
    source.apply(wire());
    expect(card().battlefieldPosition).toEqual(was);
  });

  it("forgets an unanswered drop after the timeout", () => {
    vi.useFakeTimers();
    try {
      const { source, card } = setup();
      const was = card().battlefieldPosition;
      (source.tableProps().onMoveBattlefieldCard as (...a: unknown[]) => void)("p2", card().id, { x: 3, z: 4 }, "drop");
      expect(card().battlefieldPosition).toEqual({ x: 3, z: 4 });
      vi.advanceTimersByTime(4200);
      expect(card().battlefieldPosition).toEqual(was);
    } finally { vi.useRealTimers(); }
  });

  it("ignores moves of someone else's card seat and a spectator's drags", () => {
    const { source, sent, card } = setup();
    const was = card().battlefieldPosition;
    (source.tableProps().onMoveBattlefieldCard as (...a: unknown[]) => void)("p3", card().id, { x: 3, z: 4 }, "drop");
    expect(sent).toHaveLength(0);
    expect(card().battlefieldPosition).toEqual(was);
  });
});
