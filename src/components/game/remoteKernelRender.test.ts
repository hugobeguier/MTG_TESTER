// What a friend's table pays per update: guest snapshots keep the identity of unchanged cards (structural sharing), and a drag does not change the scene's render key.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelSeatGroup } from "./kernelSeats";
import { RemoteKernelSource } from "./remoteKernelSource";
import { buildTableRenderKey } from "./tableRenderKey";

function setup(perSeat = 40) {
  const t = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
  for (const p of ["p1", "p2", "p3"]) {
    for (let i = 0; i < 4; i++) t.give(p, "Swamp", "library");
    for (let i = 0; i < perSeat; i++) t.give(p, "Swamp", "battlefield");
  }
  t.state.turn.active = "p2";
  t.state.priority = "p2";
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human", remoteSlot: "g" }, p3: { kind: "agent" } } });
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "g" }], base: { pace: () => 0 } });
  let rev = 1, seq = 100;
  const wire = () => JSON.parse(JSON.stringify({ ...group.snapshotFor("g"), rev: ++rev }));
  const source = new RemoteKernelSource(wire(), () => undefined, () => seq++);
  return { source, wire };
}

describe("friend table render cost", () => {
  it("a new snapshot of an unchanged game keeps every card's identity", () => {
    const { source, wire } = setup();
    const before = source.table().session;
    source.apply(wire());
    const after = source.table().session;
    for (let i = 0; i < before.seats.length; i++) {
      expect(after.seats[i]).toBe(before.seats[i]);
      expect(after.seats[i].board.battlefield).toBe(before.seats[i].board.battlefield);
    }
  });

  it("only the changed card is a new object when one card changes", () => {
    const { source, wire } = setup();
    const before = source.table().session;
    const next = wire();
    const seat = next.view.table.session.seats.find((s: { id: string }) => s.id === "p2");
    seat.board.battlefield[3].tapped = true;
    source.apply(next);
    const after = source.table().session;
    const b = before.seats.find((s) => s.id === "p2")!.board.battlefield, a = after.seats.find((s) => s.id === "p2")!.board.battlefield;
    expect(a[3]).not.toBe(b[3]);
    expect(a.filter((c, i) => c === b[i]).length).toBe(a.length - 1);
    expect(after.seats.find((s) => s.id === "p3")).toBe(before.seats.find((s) => s.id === "p3"));
  });

  it("a drag of 50 pointer moves leaves the scene render key unchanged; the drop changes it once", () => {
    const { source } = setup(5);
    const session = source.table().session;
    const mine = session.seats.find((s) => s.kind === "human")!;
    const id = mine.board.battlefield[0].id;
    const start = buildTableRenderKey(session, undefined, id);
    const keys = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const moved = { ...session, seats: session.seats.map((s) => (s.id !== mine.id ? s : { ...s, board: { ...s.board, battlefield: s.board.battlefield.map((c) => (c.id === id ? { ...c, battlefieldPosition: { x: i, z: i } } : c)) } })) };
      keys.add(buildTableRenderKey(moved, undefined, id));
    }
    expect([...keys]).toEqual([start]);
    const dropped = { ...session, seats: session.seats.map((s) => (s.id !== mine.id ? s : { ...s, board: { ...s.board, battlefield: s.board.battlefield.map((c) => (c.id === id ? { ...c, battlefieldPosition: { x: 9, z: 9 } } : c)) } })) };
    expect(buildTableRenderKey(dropped, undefined)).not.toBe(buildTableRenderKey(session, undefined));
  });

  it("micro-benchmark: table() after an overlay change and a new snapshot", () => {
    const { source, wire } = setup(60);
    const props = source.tableProps().onMoveBattlefieldCard as (...a: unknown[]) => void;
    const id = source.table().session.seats.find((s) => s.kind === "human")!.board.battlefield[0].id;
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) { props("p2", id, { x: i / 10, z: 1 }, "drag"); source.table(); }
    const dragMs = (performance.now() - t0) / 200;
    const snaps = Array.from({ length: 50 }, wire);
    const t1 = performance.now();
    for (const s of snaps) { source.apply(s); source.table(); }
    const snapMs = (performance.now() - t1) / 50;
    console.info(`[bench] bytes=${JSON.stringify(snaps[0]).length} table()+drag-move=${dragMs.toFixed(3)} ms; apply()+table() per snapshot=${snapMs.toFixed(3)} ms`);
    expect(dragMs).toBeLessThan(50);
  });
});
