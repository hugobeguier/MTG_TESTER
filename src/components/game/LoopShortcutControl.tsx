import { useState } from "react";
import { clampRounds, SHORTCUT_DEFAULT_ROUNDS, SHORTCUT_MAX_ROUNDS, shortcutPanel } from "./loopShortcutModel";

/**
 * Loop shortcut controls under the stack (CR 731): the priority holder types a number and lets the top of the stack resolve that many times in a row ("Resolve [10] times"),
 * every other seat can set "Stop me after [k] rounds" so that the shortcut pauses after round k and gives them priority. Runs for the host and for a friend (intents
 * onResolveRounds / onSetLoopMarker). The game still gives everybody a normal window when the shortcut ends.
 */
export function LoopShortcutControl(props: { stackSize: number; hasPriority: boolean; marker?: number; onRun?: (rounds: number) => void; onSetMarker?: (afterRounds: number) => void }) {
  const [rounds, setRounds] = useState(SHORTCUT_DEFAULT_ROUNDS);
  const [mark, setMark] = useState(props.marker ?? 10);
  const panel = shortcutPanel({ stackSize: props.stackSize, hasPriority: props.hasPriority, canRun: !!props.onRun, canMark: !!props.onSetMarker, marker: props.marker, draft: rounds });
  if (panel.kind === "none") return null;
  if (panel.kind === "run") {
    return (
      <form className="stack-loop-shortcut" data-testid="loop-shortcut-run" onSubmit={(e) => { e.preventDefault(); props.onRun?.(panel.rounds); }} title="Let the top of the stack resolve this many times in a row, like clicking Pass priority that often. It stops early at a question, when the stack is empty, or when another player asked for priority.">
        <small>Resolve</small>
        <input type="number" min={1} max={SHORTCUT_MAX_ROUNDS} value={rounds} onChange={(e) => setRounds(clampRounds(Number(e.target.value)))} aria-label="Number of times to resolve" style={{ width: "5em" }} />
        <small>times</small>
        <button type="submit">Go</button>
      </form>
    );
  }
  return (
    <form className="stack-loop-shortcut" data-testid="loop-shortcut-marker" onSubmit={(e) => { e.preventDefault(); props.onSetMarker?.(clampRounds(mark)); }} title="If somebody resolves the stack several times in a row, the shortcut pauses after this many rounds and you get priority to respond.">
      <small>Stop me after</small>
      <input type="number" min={1} max={SHORTCUT_MAX_ROUNDS} value={mark} onChange={(e) => setMark(clampRounds(Number(e.target.value)))} aria-label="Stop the shortcut after this many rounds" style={{ width: "5em" }} />
      <small>rounds</small>
      <button type="submit">Set</button>
      {panel.marker ? <button type="button" onClick={() => props.onSetMarker?.(0)}>Clear</button> : null}
      <small>{panel.label}</small>
    </form>
  );
}
