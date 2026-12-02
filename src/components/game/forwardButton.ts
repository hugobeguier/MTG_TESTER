// The one "way forward" control of the kernel table. Passing priority with an EMPTY stack just ends the step (CR 117.4), which is easy to press by accident, so
// "Pass priority" (and the Space key) only exists while something is on the stack; with an empty stack the dock and the left panel show this button instead, whose label
// names where it leads. Pure: inputs are plain facts both the host table and the friend's table already have (snapshot stack length, step, active seat).
import { normalizePhase } from "./turnIndicatorView";

export type ForwardMode = "pass" | "step" | "endTurn" | "letPass";
export interface ForwardButton {
  mode: ForwardMode;
  label: string;
  /** tooltip */
  title: string;
}
export interface ForwardInput {
  stackLen: number;
  /** legacy phase string or kernel step id */
  phase: string;
  activeSeatId?: string;
  viewerSeatId?: string;
}

const SHORT: Record<string, string> = {
  "untap step": "Untap", "upkeep step": "Upkeep", "draw step": "Draw", "precombat main phase": "First main", "beginning of combat step": "Beginning of combat",
  "declare attackers step": "Declare attackers", "declare blockers step": "Declare blockers", "first strike damage step": "First-strike damage", "combat damage step": "Combat damage",
  "end of combat step": "End of combat", "postcombat main phase": "Second main", "end step": "End step", "cleanup step": "Cleanup"
};
// the label of "go on" from each step of YOUR turn; null = passing from here ends the turn
const OWN_LABEL: Record<string, string | null> = {
  "untap step": "Next step: Upkeep", "upkeep step": "Next step: Draw", "draw step": "Go to main phase", "precombat main phase": "Go to combat",
  "beginning of combat step": "Next step: Declare attackers", "declare attackers step": "Done attacking", "declare blockers step": "Next step: Combat damage",
  "first strike damage step": "Next step: Combat damage", "combat damage step": "Next step: End of combat", "end of combat step": "Go to second main",
  "postcombat main phase": null, "end step": null, "cleanup step": null
};

export function forwardButton(i: ForwardInput): ForwardButton {
  if (i.stackLen > 0) return { mode: "pass", label: "Pass priority (Space)", title: "Pass priority (Space): passes once; the top item resolves when every player passes in turn" };
  const phase = normalizePhase(i.phase);
  const own = i.activeSeatId !== undefined && i.activeSeatId === i.viewerSeatId;
  if (!own) {
    const step = SHORT[phase] ?? "this step";
    return { mode: "letPass", label: `Let ${step.toLowerCase()} pass`, title: "Nothing is on the stack: this lets the current step end and stops at the next window." };
  }
  const label = OWN_LABEL[phase];
  if (label === null) return { mode: "endTurn", label: "End turn", title: "Nothing is on the stack: this ends your turn (stops at a question or a declaration)." };
  return { mode: "step", label: label ?? "Next step", title: "Nothing is on the stack: this moves the game on to the next step and stops at the next window." };
}

/** what Space does at the table: pass priority only with a non-empty stack; with an empty stack nothing (a hint), unless the player opted in */
export type SpaceAction = "pass" | "advance" | "hint" | "none";
export function shouldSpacePass(i: { kernel: boolean; stackLen: number; holdsPriority: boolean; spaceAdvances?: boolean }): SpaceAction {
  if (!i.holdsPriority) return "none";
  if (!i.kernel) return "pass";
  if (i.stackLen > 0) return "pass";
  return i.spaceAdvances ? "advance" : "hint";
}

/** the "Your priority" box hint */
export function passHintFor(stackLen: number, forwardLabel: string): string {
  return stackLen > 0 ? "Press Space or click Pass priority to let it resolve." : `Use "${forwardLabel}" when you are done.`;
}
