"use client";
// The clocks for the HOST's own table: which seats have a plate, plus the current wait; re-reads whenever the timer starts / restarts / is extended (KernelSeatGroup.timerKey).
import { useSyncExternalStore } from "react";
import type { SeatClocks } from "@/lib/multiplayer/seatClockPlates";
import type { KernelSeatGroup } from "./kernelSeats";

export function useKernelHostTimer(group: KernelSeatGroup | null): SeatClocks | null {
  const key = useSyncExternalStore((fn) => (group ? group.subscribe(fn) : () => undefined), () => (group ? group.timerKey() : ""), () => "");
  if (!group) return null;
  const wire = group.timerWire();
  return { seats: group.timerSeats(), ...(wire ? { wire } : {}), key };
}
