"use client";
// The countdown bar for the HOST's own table: re-reads the group's timer whenever it starts / restarts / is extended (KernelSeatGroup.timerKey).
import { useSyncExternalStore, type ReactNode } from "react";
import { KernelTimerBar } from "../KernelTimerBar";
import type { KernelSeatGroup } from "./kernelSeats";

export function useKernelHostTimer(group: KernelSeatGroup | null): ReactNode {
  const key = useSyncExternalStore((fn) => (group ? group.subscribe(fn) : () => undefined), () => (group ? group.timerKey() : ""), () => "");
  const wire = group?.timerWire();
  if (!group || !wire) return null;
  const name = group.ks.state.players.find((p) => p.id === wire.seat)?.name ?? wire.seat;
  return <KernelTimerBar key={key} wire={wire} seatName={name} />;
}
