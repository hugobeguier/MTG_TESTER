// The decision clock reaches EVERY viewer: a friend's snapshot, a spectator's snapshot and (through timerKey) the host's publish fingerprint.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelSeatGroup } from "./kernelSeats";
import { isKernelSnapshot } from "@/lib/multiplayer/kernelSnapshot";
import { TIMER_TOTAL_MS } from "@/lib/multiplayer/decisionTimer";

function setup(active: "p1" | "p2" | "p3") {
  const t = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
  for (const p of ["p1", "p2", "p3"]) for (let i = 0; i < 4; i++) t.give(p, "Swamp", "library");
  t.give("p2", "Swamp", "battlefield");
  t.state.turn.active = active; t.state.priority = active;
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human", remoteSlot: "guest-1" }, p3: { kind: "agent" } } });
  let clock = 5_000_000;
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "guest-1" }], base: { pace: () => 0 }, now: () => clock });
  group.setConnectedSlots(["guest-1"]);
  return { group, advance: (ms: number) => { clock += ms; } };
}

describe("decision timer on the wire", () => {
  it("starting the clock notifies subscribers (so the host publishes) and changes timerKey", () => {
    const { group } = setup("p2");
    let notified = 0;
    group.subscribe(() => { notified++; });
    const keyBefore = group.timerKey();
    group.tick();
    expect(group.timerKey()).not.toBe(keyBefore);
    expect(notified).toBeGreaterThan(0);
  });

  it("the waited-for friend, another friend/spectator and the wire all carry the same clock", () => {
    const { group, advance } = setup("p2");
    group.tick();
    advance(10_000);
    const friend = group.snapshotFor("guest-1");
    const spectator = group.snapshotFor("guest-9"); // a slot without a seat
    for (const snap of [friend, spectator]) {
      expect(snap.timer).toMatchObject({ seat: "p2", warning: false });
      expect(snap.timer!.remainingMs).toBe(TIMER_TOTAL_MS - 10_000);
    }
    expect(JSON.parse(JSON.stringify(friend)).timer.seat).toBe("p2"); // survives the JSON relay
  });

  it("friends and spectators receive the clock with the host's seat name while the game waits on the host", () => {
    const { group } = setup("p1");
    group.tick();
    for (const slot of ["guest-1", "guest-9"]) expect(group.snapshotFor(slot).timer).toMatchObject({ seat: "p1", warning: false });
  });

  it("no clock while the game waits on an AI seat, but every human seat still has its plate", () => {
    const { group } = setup("p3");
    group.tick();
    expect(group.snapshotFor("guest-1").timer).toBeUndefined();
    expect(group.snapshotFor("guest-9").timer).toBeUndefined();
    for (const slot of ["guest-1", "guest-9"]) expect(group.snapshotFor(slot).timerSeats).toEqual(["p1", "p2"]); // host + friend; the AI seat p3 has none
    expect(JSON.parse(JSON.stringify(group.snapshotFor("guest-1"))).timerSeats).toEqual(["p1", "p2"]);
  });

  it("isKernelSnapshot rejects a malformed timerSeats", () => {
    const { group } = setup("p1");
    const good = { ...group.snapshotFor("guest-1"), rev: 1 };
    expect(isKernelSnapshot(good)).toBe(true);
    expect(isKernelSnapshot({ ...good, timerSeats: [1, 2] })).toBe(false);
    expect(isKernelSnapshot({ ...good, timerSeats: "p1" })).toBe(false);
  });
});
