// Pure model of the loop-shortcut controls in the stack dock (no React): "Resolve [N] times" for the priority holder and "Stop me after [k] rounds" for everybody else.
// The engine side is the kernel actions resolveRounds / setLoopMarker (src/kernel/engine/resolve.ts); the clamp here mirrors MAX_SHORTCUT_ROUNDS.

export const SHORTCUT_DEFAULT_ROUNDS = 10;
export const SHORTCUT_MIN_ROUNDS = 1;
export const SHORTCUT_MAX_ROUNDS = 1000;

/** what the number box means: a whole number from 1 to 1000 (garbage -> the default) */
export function clampRounds(n: number): number {
  if (!Number.isFinite(n)) return SHORTCUT_DEFAULT_ROUNDS;
  return Math.max(SHORTCUT_MIN_ROUNDS, Math.min(SHORTCUT_MAX_ROUNDS, Math.floor(n)));
}

export type ShortcutPanel =
  | { kind: "run"; rounds: number; label: string }
  | { kind: "marker"; marker: number | undefined; label: string }
  | { kind: "none" };

/** which control the dock shows: the priority holder can run a shortcut; a seat that is waiting for the holder can leave an interrupt marker; nothing without a stack */
export function shortcutPanel(o: { stackSize: number; hasPriority: boolean; canRun: boolean; canMark: boolean; marker?: number; draft: number }): ShortcutPanel {
  if (o.stackSize < 1) return { kind: "none" };
  if (o.hasPriority && o.canRun) return { kind: "run", rounds: clampRounds(o.draft), label: `Resolve ${clampRounds(o.draft)} times` };
  if (!o.hasPriority && o.canMark) return { kind: "marker", marker: o.marker, label: o.marker ? `You will get priority after round ${o.marker} of a shortcut` : "Stop a shortcut after a number of rounds to respond" };
  return { kind: "none" };
}
