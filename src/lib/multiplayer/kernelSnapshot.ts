// What the host publishes to one friend (or spectator) in a KERNEL game, and the guards the guest uses to recognise it. The relay treats it as opaque JSON.
// It rides the same publish channel as the legacy MpSnapshot; `engine: "kernel-mp"` tells them apart. Types only point at components/game (no runtime import).
import type { KernelRemoteView } from "@/kernel/integration/kernelMultiplayer";
import type { KernelSeatUi } from "@/components/game/kernelTableSource";
import type { StackLogWire } from "@/kernel/integration/stackLog";
import type { TimerWire } from "./decisionTimer";

export const KERNEL_SNAPSHOT_VERSION = 1 as const;

export interface KernelSeatSnapshot {
  v: typeof KERNEL_SNAPSHOT_VERSION;
  engine: "kernel-mp";
  /** strictly increasing per slot (the publish gate stamps it) */
  rev: number;
  /** the redacted table + the seat's legal actions (KernelMultiplayerBridge.view) */
  view: KernelRemoteView;
  /** the seat controller's table state as plain data (absent for spectators) */
  ui?: KernelSeatUi;
  /** the last intent the host processed for this guest, and why it was refused (the table toasts it) */
  ack?: { seq: number; error?: string };
  /** the read-only stack / trigger log as THIS seat may see it (built from that seat's filtered events; no hidden cards, no debug lines) */
  stackLog?: StackLogWire;
  /** who the game is waiting for and how long they have left (public) */
  timer?: TimerWire;
  /** ids of the seats that have a decision clock (every human seat, the host's included): each gets a clock plate on the board, idle until the game waits on it */
  timerSeats?: string[];
  /** names of seated friends who are disconnected (the game waits for them; the timer applies) */
  absent?: string[];
  /** build id of the host page (buildInfo.ts); the friend warns when its own page differs */
  hostBuild?: string;
}

export function isKernelSnapshot(value: unknown): value is KernelSeatSnapshot {
  const s = value as Partial<KernelSeatSnapshot> | null;
  return Boolean(s && typeof s === "object" && s.engine === "kernel-mp" && s.v === KERNEL_SNAPSHOT_VERSION && typeof s.rev === "number" && (s.timerSeats === undefined || (Array.isArray(s.timerSeats) && s.timerSeats.every((id) => typeof id === "string"))) && s.view && typeof s.view === "object" && s.view.table?.session);
}
