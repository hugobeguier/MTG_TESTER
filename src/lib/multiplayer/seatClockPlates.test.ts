// The clock plates' pure model: which seats get one, what each shows, where it lies on the table.
import { describe, expect, it } from "vitest";
import { clockPlateSeats, plateDisplay, plateWorldPosition } from "./seatClockPlates";
import { TIMER_TOTAL_MS } from "./decisionTimer";

// same geometry as PLAYER_AREAS in ThreeGameTable.tsx
const AREAS = [
  { x: -8.6, z: 3.35, rot: 0, minX: -15.8, maxX: -1.4, minZ: 0.6, maxZ: 6.1 },
  { x: -8.6, z: -3.35, rot: Math.PI, minX: -15.8, maxX: -1.4, minZ: -6.1, maxZ: -0.6 },
  { x: 8.6, z: -3.35, rot: Math.PI, minX: 1.4, maxX: 15.8, minZ: -6.1, maxZ: -0.6 },
  { x: 8.6, z: 3.35, rot: 0, minX: 1.4, maxX: 15.8, minZ: 0.6, maxZ: 6.1 }
];
const wire = (remainingMs: number, seat = "p2") => ({ seat, remainingMs, totalMs: TIMER_TOTAL_MS, warning: remainingMs <= 30_000 });

describe("which seats get a plate", () => {
  it("only the seats the clocks name, in table order", () => {
    expect(clockPlateSeats({ seats: ["p3", "p1"] }, ["p1", "p2", "p3", "p4"])).toEqual(["p1", "p3"]);
  });
  it("no clocks (solo game, legacy table) = no plates; unknown ids are ignored", () => {
    expect(clockPlateSeats(undefined, ["p1", "p2"])).toEqual([]);
    expect(clockPlateSeats(null, ["p1", "p2"])).toEqual([]);
    expect(clockPlateSeats({ seats: [] }, ["p1", "p2"])).toEqual([]);
    expect(clockPlateSeats({ seats: ["ghost"] }, ["p1"])).toEqual([]);
  });
});

describe("plate display", () => {
  it("a seat nobody waits for shows the full clock, idle", () => {
    expect(plateDisplay("p1", wire(90_000), 0)).toEqual({ state: "idle", text: "3:00", rope: undefined });
    expect(plateDisplay("p1", undefined, 5000)).toEqual({ state: "idle", text: "3:00", rope: undefined });
  });
  it("the waited-for seat counts down from the wire plus local elapsed time", () => {
    expect(plateDisplay("p2", wire(161_000), 0)).toEqual({ state: "active", text: "2:41", rope: undefined });
    expect(plateDisplay("p2", wire(161_000), 11_000)).toEqual({ state: "active", text: "2:30", rope: undefined });
  });
  it("the last 30 s warn and carry the rope", () => {
    const d = plateDisplay("p2", wire(31_000), 16_000);
    expect(d.state).toBe("warning");
    expect(d.text).toBe("0:15");
    expect(d.rope).toBeCloseTo(0.5);
  });
  it("at zero it is expired and never goes negative", () => {
    expect(plateDisplay("p2", wire(5_000), 9_000)).toEqual({ state: "expired", text: "0:00", rope: 0 });
  });
});

describe("plate position", () => {
  it("is centred along the seat, outside the near edge (front seats below, back seats above), never over the battlefield", () => {
    for (const area of AREAS) {
      const p = plateWorldPosition(area);
      expect(p.x).toBeCloseTo((area.minX + area.maxX) / 2);
      expect(p.z > area.maxZ || p.z < area.minZ).toBe(true);
      expect(Math.abs(p.z)).toBeLessThan(8 - 0.4); // stays on the 16-deep table
      expect(p.z > 0).toBe(area.rot === 0);
    }
  });
});
