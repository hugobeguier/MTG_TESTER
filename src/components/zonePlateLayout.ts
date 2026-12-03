// Layout of the zone strip beside each seat's battlefield (commander, library, graveyard, exile), defined ONCE in the
// seat's local frame and then mapped to the table by the seat's position/rotation. Every seat reads the same from its
// own side: slot 0 (commander) is nearest the table centre, slots run toward the player, the labels sit on the player's
// side of each pile, and the strip is on the OUTER side (away from the table centre line) of the battlefield.
export interface ZoneSeatArea {
  x: number;
  z: number;
  rot: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type ZoneSlot = 0 | 1 | 2 | 3;

export const ZONE_STRIP_OUTSET = 1.3;
export const ZONE_LABEL_OFFSET = 0.75;

// Local frame: outward = +1 toward the seat's outer side, depth = distance from the table centre line (z=0) toward the player.
function toTable(area: ZoneSeatArea, outwardLocal: number, depthLocal: number) {
  const outward = area.x < 0 ? -1 : 1;
  const nearCentreZ = area.rot === 0 ? area.minZ : area.maxZ;
  const towardPlayer = area.rot === 0 ? 1 : -1;
  const edgeX = outward < 0 ? area.minX : area.maxX;
  return { x: edgeX + outward * outwardLocal, z: nearCentreZ + towardPlayer * depthLocal };
}

export function zoneStripPosition(area: ZoneSeatArea, slot: ZoneSlot) {
  const depth = area.maxZ - area.minZ;
  return toTable(area, ZONE_STRIP_OUTSET, depth * ((slot + 0.5) / 4));
}

// Where the "Deck 92"-style label plate sits relative to its pile: on the player's side of the pile.
export function zoneLabelPosition(area: ZoneSeatArea, slot: ZoneSlot) {
  const pile = zoneStripPosition(area, slot);
  const towardPlayer = area.rot === 0 ? 1 : -1;
  return { x: pile.x, z: pile.z + towardPlayer * ZONE_LABEL_OFFSET };
}

// Rotation (about the vertical axis) shared by the piles, the commander card and the label so text is upright for the seat's player.
export function zoneStripRotation(area: ZoneSeatArea) {
  return area.rot;
}
