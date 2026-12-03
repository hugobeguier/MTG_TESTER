import { describe, expect, it } from "vitest";
import { zoneLabelPosition, zoneStripPosition, zoneStripRotation, type ZoneSeatArea, type ZoneSlot } from "./zonePlateLayout";

const AREAS: ZoneSeatArea[] = [
  { x: -8.6, z: 3.35, rot: 0, minX: -15.8, maxX: -1.4, minZ: 0.6, maxZ: 6.1 },
  { x: -8.6, z: -3.35, rot: Math.PI, minX: -15.8, maxX: -1.4, minZ: -6.1, maxZ: -0.6 },
  { x: 8.6, z: -3.35, rot: Math.PI, minX: 1.4, maxX: 15.8, minZ: -6.1, maxZ: -0.6 },
  { x: 8.6, z: 3.35, rot: 0, minX: 1.4, maxX: 15.8, minZ: 0.6, maxZ: 6.1 }
];
const SLOTS: ZoneSlot[] = [0, 1, 2, 3];

// Seat-local coordinates: outward (away from the table centre line x=0), depth (from the centre edge toward the player).
function local(area: ZoneSeatArea, p: { x: number; z: number }) {
  const outward = area.x < 0 ? -1 : 1;
  const edgeX = outward < 0 ? area.minX : area.maxX;
  const centreZ = area.rot === 0 ? area.minZ : area.maxZ;
  return { out: (p.x - edgeX) * outward, depth: (p.z - centreZ) * (area.rot === 0 ? 1 : -1) };
}

describe("zone plate layout", () => {
  it("every seat has the identical layout in its own local frame", () => {
    const ref = SLOTS.map((s) => local(AREAS[0], zoneStripPosition(AREAS[0], s)));
    for (const area of AREAS) {
      SLOTS.forEach((s, i) => {
        const l = local(area, zoneStripPosition(area, s));
        expect(l.out).toBeCloseTo(ref[i].out);
        expect(l.depth).toBeCloseTo(ref[i].depth);
      });
    }
  });

  it("slots are evenly spaced, commander nearest the centre, outside the battlefield", () => {
    for (const area of AREAS) {
      const d = SLOTS.map((s) => local(area, zoneStripPosition(area, s)).depth);
      expect(d[1] - d[0]).toBeCloseTo(d[2] - d[1]);
      expect(d[3] - d[2]).toBeCloseTo(d[2] - d[1]);
      expect(d[1]).toBeGreaterThan(d[0]);
      expect(local(area, zoneStripPosition(area, 0)).out).toBeGreaterThan(0);
    }
  });

  it("labels sit on the player's side of the pile and are upright for that seat", () => {
    for (const area of AREAS) {
      for (const s of SLOTS) {
        const pile = zoneStripPosition(area, s);
        const label = zoneLabelPosition(area, s);
        expect(label.x).toBeCloseTo(pile.x);
        expect(local(area, label).depth - local(area, pile).depth).toBeCloseTo(0.75);
      }
      expect(zoneStripRotation(area)).toBe(area.rot);
    }
  });
});
