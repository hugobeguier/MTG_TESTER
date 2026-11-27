"use client";
// The multiplayer decision countdown everyone sees (lib/multiplayer/decisionTimer.ts): "Name: 2:05" and, for the last 30 seconds, a burning rope that shrinks.
// The host's table and every friend's table render the same bar; the clock is local (remainingMs as of when this component mounted / re-keyed).
import { useEffect, useState } from "react";
import { TIMER_WARNING_MS, formatClock, type TimerWire } from "@/lib/multiplayer/decisionTimer";

export function KernelTimerBar({ wire, seatName }: { wire: TimerWire | undefined; seatName: string }) {
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  if (!wire) return null;
  const remaining = Math.max(0, wire.remainingMs - (now - startedAt));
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
