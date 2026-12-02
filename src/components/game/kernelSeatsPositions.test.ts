// Dragged battlefield positions are cosmetic but GROUP-WIDE: one store shared by the host's and every friend's controller, so a drop reaches everybody.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelGameController } from "./kernelController";
import { KernelSeatGroup } from "./kernelSeats";

function setup() {
  const t = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
  for (const p of ["p1", "p2", "p3"]) for (let i = 0; i < 4; i++) t.give(p, "Swamp", "library");
  t.give("p1", "Swamp", "battlefield");
  t.give("p2", "Swamp", "battlefield");
  t.state.turn.active = "p2";
  t.state.priority = "p2";
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human", remoteSlot: "g" }, p3: { kind: "human", remoteSlot: "h" } } });
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "g" }, { seatId: "p3", slot: "h" }], base: { pace: () => 0 } });
  const cardOf = (seat: string, table: { session: { seats: { id: string; board: { battlefield: { id: string; battlefieldPosition?: { x: number; z: number } }[] } }[] } }) =>
    table.session.seats.find((s) => s.id === seat)!.board.battlefield[0];
  const hostCard = (seat: string) => cardOf(seat, group.host.table());
  const snap = (slot: string, seat: string) => cardOf(seat, JSON.parse(JSON.stringify(group.snapshotFor(slot).view)).table);
  const drop = (slot: string, seat: string, id: string, pos: { x: number; z: number }) => group.handleIntent(slot, "onMoveBattlefieldCard", [seat, id, pos], 1);
  return { group, ks, hostCard, snap, drop };
}

describe("group-wide battlefield positions", () => {
  it("a friend's drop shows on the host's table, the other friend's snapshot and a spectator's snapshot", () => {
    const { group, hostCard, snap, drop } = setup();
    const id = hostCard("p2").id;
    let notified = 0;
    group.subscribe(() => { notified++; });
    expect(drop("g", "p2", id, { x: 3, z: 4 })).toEqual({ ok: true });
    expect(notified).toBeGreaterThan(0);
    expect(hostCard("p2").battlefieldPosition).toEqual({ x: 3, z: 4 });
    expect(snap("h", "p2").battlefieldPosition).toEqual({ x: 3, z: 4 });
    expect(snap("g", "p2").battlefieldPosition).toEqual({ x: 3, z: 4 });
    expect(snap("nobody", "p2").battlefieldPosition).toEqual({ x: 3, z: 4 });
  });

  it("the host's drop reaches the friends and spectators", () => {
    const { group, hostCard, snap } = setup();
    const id = hostCard("p1").id;
    group.host.moveBattlefieldCard("p1", id, { x: -2, z: 5 });
    expect(snap("g", "p1").battlefieldPosition).toEqual({ x: -2, z: 5 });
    expect(snap("h", "p1").battlefieldPosition).toEqual({ x: -2, z: 5 });
    expect(snap("nobody", "p1").battlefieldPosition).toEqual({ x: -2, z: 5 });
  });

  it("a friend cannot move a card they do not control", () => {
    const { group, hostCard, drop } = setup();
    const id = hostCard("p1").id;
    const was = hostCard("p1").battlefieldPosition;
    drop("g", "p2", id, { x: 9, z: 9 });
    expect(hostCard("p1").battlefieldPosition).toEqual(was);
    expect(group.controllerOfSeat("p2")!.refusal?.message).toMatch(/control/);
  });

  it("a friend cannot move a card that is not on the battlefield", () => {
    const { group, drop } = setup();
    const lib = group.ks.state.players.find((p) => p.id === "p2")!;
    expect(lib).toBeTruthy();
    expect(drop("g", "p2", "nonexistent", { x: 1, z: 1 })).toEqual({ ok: true });
    expect(group.controllerOfSeat("p2")!.refusal?.message).toMatch(/control/);
  });

  it("a solo controller keeps its own positions", () => {
    const t = mini(["p1", "p2"], { phase: "precombat_main" });
    t.give("p1", "Swamp", "battlefield");
    const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "agent" } } });
    const c = new KernelGameController(ks, { human: "p1", pace: () => 0 });
    const card = () => c.table().session.seats.find((s) => s.id === "p1")!.board.battlefield[0];
    c.moveBattlefieldCard("p1", card().id, { x: 1, z: 2 });
    expect(card().battlefieldPosition).toEqual({ x: 1, z: 2 });
  });
});
