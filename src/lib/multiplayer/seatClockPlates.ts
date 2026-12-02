// The decision clocks drawn ON THE TABLE: every human seat of a multiplayer game (the host's included; AI seats and solo games have none) gets a timer plate in its own
// player area, in the same family as its life plate but bigger. Pure model only (which seats, what each plate shows, where it sits); the drawing is components/game/seatClockPlates.ts.
import { TIMER_TOTAL_MS, TIMER_WARNING_MS, formatClock, type TimerWire } from "./decisionTimer";

/** what a table hands the 3D board: the seats that have a clock, the current wait (absent while nobody human is waited for) and a key that restarts the local countdown */
export interface SeatClocks {
  seats: string[];
  wire?: TimerWire;
  key: string | number;
}

/** life plate is 0.72 wide (~0.49 deep); the clock plate is about 2x as wide and 1.25x as deep, same canvas aspect family */
export const CLOCK_PLATE_WIDTH = 1.44;
export const CLOCK_PLATE_ASPECT = 188 / 440;

/** the seat ids that get a plate, in table order (ids the table does not seat are ignored; no clocks at all = no plates) */
export function clockPlateSeats(clocks: Pick<SeatClocks, "seats"> | undefined | null, tableSeatIds: string[]): string[] {
  if (!clocks || clocks.seats.length === 0) return [];
  const wanted = new Set(clocks.seats);
  return tableSeatIds.filter((id) => wanted.has(id));
}

export interface PlateArea { x: number; z: number; rot: number; minX: number; maxX: number; minZ: number; maxZ: number }

/**
 * Where the plate lies on the table: horizontally centred on the seat's battlefield rectangle, in the margin just OUTSIDE its near (player-side) edge, so it never covers
 * the land row. rot 0 seats sit on the +Z side (near edge = maxZ), rot PI seats on the -Z side (near edge = minZ). The table margin there is ~1.9 deep.
 */
export function plateWorldPosition(area: PlateArea): { x: number; z: number } {
  const offset = 0.8;
  return { x: (area.minX + area.maxX) / 2, z: area.rot === 0 ? area.maxZ + offset : area.minZ - offset };
}

export type PlateState = "idle" | "active" | "warning" | "expired";
export interface PlateDisplay {
  state: PlateState;
  text: string;
  /** the rope under the digits: share of the last 30 s still left (only in warning, else undefined) */
  rope: number | undefined;
}

/** What one seat's plate shows `elapsedMs` after the wire was received. Seats not being waited on show their full, dimmed clock. */
export function plateDisplay(seatId: string, wire: TimerWire | undefined, elapsedMs: number): PlateDisplay {
  if (!wire || wire.seat !== seatId) return { state: "idle", text: formatClock(TIMER_TOTAL_MS), rope: undefined };
  const remaining = Math.max(0, wire.remainingMs - Math.max(0, elapsedMs));
  if (remaining <= 0) return { state: "expired", text: formatClock(0), rope: 0 };
  if (remaining <= TIMER_WARNING_MS) return { state: "warning", text: formatClock(remaining), rope: remaining / TIMER_WARNING_MS };
  return { state: "active", text: formatClock(remaining), rope: undefined };
}
