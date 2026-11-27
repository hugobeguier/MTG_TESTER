// Tiny external store that hands the host's KernelSeatGroup (set by useKernelGame when a multiplayer kernel game starts) to the multiplayer publisher
// (useMpHost), which lives in a different hook of AppFlow. useSyncExternalStore-compatible. Null = no kernel multiplayer game.
import type { KernelSeatGroup } from "./kernelSeats";

let current: KernelSeatGroup | null = null;
const listeners = new Set<() => void>();

export const kernelHostStore = {
  get: (): KernelSeatGroup | null => current,
  set(next: KernelSeatGroup | null): void {
    if (current === next) return;
    current = next;
    for (const l of [...listeners]) l();
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }
};
