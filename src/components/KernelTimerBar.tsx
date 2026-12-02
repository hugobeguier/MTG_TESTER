"use client";
// The multiplayer decision countdown everyone sees (lib/multiplayer/decisionTimer.ts), in two places:
//   - KernelTimerBar: "Name: 2:05" + the burning rope in the top-left HUD under the turn panel;
//   - BoardSeatClock: a big round-cornered badge ON THE TABLE next to the waited-for seat's life plate (ThreeGameTable anchors it, see kernelTimer.board).
// The host's table, every friend's table and spectators render the same thing; the clock is local (remainingMs as of when the component mounted / was re-keyed).
import { useEffect, useState, type ReactNode } from "react";
import { TIMER_WARNING_MS, formatClock, type TimerWire } from "@/lib/multiplayer/decisionTimer";

/** what a table needs to show the clock: the HUD bar plus the board badge for `seatId` */
export interface KernelTimerUi { bar: ReactNode; board?: { seatId: string; node: ReactNode } }

/** remaining ms, ticking locally from the wire's remainingMs (re-key the component per new wire to restart) */
function useCountdown(wire: TimerWire | undefined): number {
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  return wire ? Math.max(0, wire.remainingMs - (now - startedAt)) : 0;
}

export function KernelTimerBar({ wire, seatName }: { wire: TimerWire | undefined; seatName: string }) {
  const remaining = useCountdown(wire);
  if (!wire) return null;
  const warning = remaining <= TIMER_WARNING_MS;
  const fraction = warning ? remaining / TIMER_WARNING_MS : 1;
  return (
    <div data-testid="kernel-timer" data-warning={warning ? "1" : "0"} className={`kernel-timer${warning ? " kernel-timer-warning" : ""}`} title="A player who does not act in time is passed on automatically">
      <span>{seatName}: {formatClock(remaining)}</span>
      {warning ? (
        <span className="kernel-timer-track">
          <span className="kernel-timer-rope" style={{ width: `${Math.round(fraction * 100)}%` }} />
        </span>
      ) : null}
    </div>
  );
}

/** the clock on the board beside a seat's life plate: bigger than the life number, red and pulsing in the last 30 s with the rope under it */
export function BoardSeatClock({ wire, seatName }: { wire: TimerWire | undefined; seatName: string }) {
  const remaining = useCountdown(wire);
  if (!wire) return null;
  const warning = remaining <= TIMER_WARNING_MS;
  const fraction = warning ? remaining / TIMER_WARNING_MS : 1;
  return (
    <div data-testid="board-seat-clock" data-warning={warning ? "1" : "0"} className={`board-seat-clock${warning ? " board-seat-clock-warning" : ""}`}>
      <span className="board-seat-clock-name">{seatName}</span>
      <span className="board-seat-clock-time">{formatClock(remaining)}</span>
      {warning ? (
        <span className="kernel-timer-track">
          <span className="kernel-timer-rope" style={{ width: `${Math.round(fraction * 100)}%` }} />
        </span>
      ) : null}
    </div>
  );
}

/** both clocks for one wire (undefined wire = no clock anywhere); `key` restarts the local countdown when the wire changes */
export function kernelTimerUi(wire: TimerWire | undefined, seatName: string, key: string | number): KernelTimerUi | null {
  if (!wire) return null;
  return { bar: <KernelTimerBar key={key} wire={wire} seatName={seatName} />, board: { seatId: wire.seat, node: <BoardSeatClock key={key} wire={wire} seatName={seatName} /> } };
}
