"use client";
// A friend's (or spectator's) table for a game running on the KERNEL engine: the host's KernelGameTable fed by a RemoteKernelSource instead of a controller.
// /mp/join renders it when the host publishes a KernelSeatSnapshot (lib/multiplayer/kernelSnapshot.ts). Seated friends act through intents; spectators only watch.
import { useEffect, useRef, useState } from "react";
import type { KernelSeatSnapshot } from "@/lib/multiplayer/kernelSnapshot";
import { KernelGameTable } from "./KernelGameTable";
import { KernelTimerBar } from "./KernelTimerBar";
import { latencyProbe } from "@/lib/multiplayer/latencyProbe";
import { RemoteKernelSource, type KernelIntentSend } from "./game/remoteKernelSource";

export function RemoteKernelTable({ snapshot, send, lastSeq, onLeave }: { snapshot: KernelSeatSnapshot; send: KernelIntentSend; lastSeq?: () => number; onLeave: () => void }) {
  const sendRef = useRef(send);
  sendRef.current = send;
  const [source] = useState(() => new RemoteKernelSource(snapshot, (name, args) => sendRef.current(name, args), lastSeq));
  const applied = useRef(snapshot);
  useEffect(() => {
    if (applied.current === snapshot) return;
    applied.current = snapshot;
    source.apply(snapshot);
  }, [snapshot, source]);

  // Latency probe (off by default, lib/multiplayer/latencyProbe.ts): the table re-rendered this snapshot -> after the next paint, close the intents it acknowledges.
  const ackSeq = snapshot.ack?.seq;
  useEffect(() => {
    if (!latencyProbe.enabled) return;
    const raf = requestAnimationFrame(() => latencyProbe.guestRendered(ackSeq));
    return () => cancelAnimationFrame(raf);
  }, [snapshot, ackSeq]);

  // A clicked button that only the host can answer (cast, pass, confirm, ...) shows a subtle "sent ..." state until the next snapshot arrives or 1 s passed, so a click never looks dead.
  const pendingRef = useRef<Set<HTMLElement>>(new Set());
  const clearPending = () => { for (const el of pendingRef.current) el.classList.remove("mp-pending"); pendingRef.current.clear(); };
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest?.("button") as HTMLButtonElement | null;
      if (!btn || btn.disabled || source.spectator) return;
      btn.classList.add("mp-pending");
      pendingRef.current.add(btn);
      setTimeout(() => { btn.classList.remove("mp-pending"); pendingRef.current.delete(btn); }, 1000);
    };
    document.addEventListener("click", onClick, true);
    return () => { document.removeEventListener("click", onClick, true); clearPending(); };
  }, [source]);
  useEffect(() => { clearPending(); }, [snapshot]);

  const names = new Map(snapshot.view.table.session.seats.map((seat) => [seat.id, seat.name]));
  const timer = snapshot.timer ? <KernelTimerBar key={snapshot.rev} wire={snapshot.timer} seatName={names.get(snapshot.timer.seat) ?? snapshot.timer.seat} /> : null;
  return (
    <>
      {snapshot.absent?.length ? (
        <div role="status" className="kernel-absent-banner">
          Waiting for {snapshot.absent.join(", ")} to reconnect (the timer keeps running)
        </div>
      ) : null}
      <KernelGameTable controller={source} remote onBack={onLeave} timer={timer} />
    </>
  );
}
