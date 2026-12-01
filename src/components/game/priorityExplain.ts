// "Why am I being asked?" for a kernel priority window: a pure view of the same inputs evaluateWindow used (state, the human's legal actions, the stop verdict).
// The controller exposes it, the seat wire (KernelSeatUi) carries it as plain JSON, and the left HUD box + the stack dock print it.
import type { LegalAction } from "@/kernel/engine/legal";
import type { GameState } from "@/kernel/engine/types";
import { legacyPhase } from "@/kernel/integration/toSession";
import { hasResponse, type WindowStop, type WindowVerdict } from "./kernelStops";

export interface PriorityExplain {
  /** "no_stop": the human holds priority but no stop applies (the game is not auto-passing: stalled, paused or degraded) */
  reason: WindowStop | "no_stop";
  /** one sentence: why this window stopped */
  headline: string;
  /** names (not rules text) of the real, non-mana actions available now, at most MAX_LISTED */
  responses: string[];
  /** how many more there are beyond `responses` */
  more: number;
}

const MAX_LISTED = 5;
const PHASE_NAMES: Record<string, string> = {
  "untap step": "untap", "upkeep step": "upkeep", "draw step": "draw", "precombat main phase": "first main phase", "beginning of combat step": "beginning of combat",
  "declare attackers step": "declare attackers", "declare blockers step": "declare blockers", "first strike damage step": "first-strike damage", "combat damage step": "combat damage",
  "end of combat step": "end of combat", "postcombat main phase": "second main phase", "end step": "end step", "cleanup step": "cleanup"
};

/** the legal actions that count as "something to do besides pass / tap for mana" (exactly the set hasResponse looks at) */
export function realResponses(legal: LegalAction[], ownEmptyStack: boolean): LegalAction[] {
  return legal.filter((a) => hasResponse([a], ownEmptyStack));
}

function nameOfAction(state: GameState, a: LegalAction): string {
  if (a.kind === "castSpell" || a.kind === "castPrepared" || a.kind === "turnFaceUp") return a.label.length > 48 ? `${a.label.slice(0, 45)}...` : a.label;
  if (a.kind === "playLand") return `Play ${a.objectId ? state.objects[a.objectId]?.cardName ?? "a land" : "a land"}`;
  const nm = a.objectId ? state.objects[a.objectId]?.cardName : undefined;
  return `Activate ${nm ?? a.label.split(":")[0]}`;
}

function headlineFor(reason: WindowStop | "no_stop", state: GameState, haveResponse: boolean): string {
  const phase = PHASE_NAMES[legacyPhase(state.turn.phase)] ?? state.turn.phase;
  switch (reason) {
    case "no_stop": return "No stop applies here, so the game should pass for you; if it does not, the auto-pass is stalled.";
    case "full_control": return "Full Control is on: every window stops.";
    case "hold_once": return "Stop Next is armed: this window opened on purpose.";
    case "own_turn": return `Your own turn: stop at the ${phase}.`;
    case "targeted_me":
    case "targeted": return "A spell or ability on the stack targets you or something you control.";
    case "attacked": return "You are being attacked.";
    case "stack_response": return haveResponse ? "The stack is not empty and you have a possible response." : "The stack is not empty.";
    case "phase_stop": return `A step stop you ticked: ${phase}.`;
    case "own_trigger": return "One of your own triggered abilities is on the stack and you can respond (the \"Stop on my own triggers\" setting).";
    case "choice_prompt": return "A choice for you is about to open.";
  }
}

/** undefined when the window does not stop the human */
export function buildPriorityExplain(state: GameState, legal: LegalAction[], verdict: WindowVerdict, human: string, stalled = false): PriorityExplain | undefined {
  if (!verdict.stop || !verdict.reason) {
    if (!stalled) return undefined;
    return { reason: "no_stop", headline: headlineFor("no_stop", state, false), responses: [], more: 0 };
  }
  const own = state.turn.active === human;
  const all = realResponses(legal, own && state.stack.length === 0);
  const names: string[] = [];
  for (const a of all) { const n = nameOfAction(state, a); if (!names.includes(n)) names.push(n); }
  return { reason: verdict.reason, headline: headlineFor(verdict.reason, state, names.length > 0), responses: names.slice(0, MAX_LISTED), more: Math.max(0, names.length - MAX_LISTED) };
}

/** the one-line form for the HUD / dock: "<headline> You can respond with: A, B +2 more." */
export function explainLine(e: PriorityExplain): string {
  if (!e.responses.length) return e.headline;
  return `${e.headline} You can respond with: ${e.responses.join(", ")}${e.more > 0 ? ` +${e.more} more` : ""}.`;
}
