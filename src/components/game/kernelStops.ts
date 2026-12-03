// Priority stops for a kernel game (plan phase 6): "does THIS priority window interrupt the human, or is it passed for them?"
// Reuses the legacy pure policy (src/lib/priorityStops.ts shouldStopForPriority, src/engine/yieldPolicy.ts) so the settings, the defaults and the stop UI mean the
// same thing in both engines. Pure: reads kernel state + the human's legal actions, never mutates (the controller owns the yield / stop-next flags).
import type { LegalAction } from "@/kernel/engine/legal";
import type { GameState, PlayerId } from "@/kernel/engine/types";
import { legacyPhase } from "@/kernel/integration/toSession";
import { shouldStopForPriority, stopKey, type PriorityStopSettings, type StopReason } from "@/lib/priorityStops";
import { yieldCancelReason, type SeatYield, type YieldMoment } from "@/engine/yieldPolicy";

export type WindowStop = StopReason | "own_turn" | "targeted_me";

export interface WindowVerdict {
  /** true = wait for the human, false = pass / advance for them */
  stop: boolean;
  reason?: WindowStop;
  /** the yield no longer holds (the controller clears it and logs "Yield ended: ...") */
  yieldEnded?: string;
}

const RESPONSE_KINDS = new Set<LegalAction["kind"]>(["castSpell", "activateAbility", "turnFaceUp", "castPrepared"]);

/** an "activated" ability whose whole effect is adding mana (a Treasure, a conditional mana rock): a mana ability in the rules, never an answer to the stack */
export function isManaOnlyAbility(label: string): boolean {
  const text = label.includes(": ") ? label.slice(label.indexOf(": ") + 2) : label;
  const colon = text.indexOf(":");
  const effect = colon >= 0 ? text.slice(colon + 1).trim() : text.trim();
  return /^add\b/i.test(effect) && !/\btarget\b/i.test(effect);
}

/** does the human have anything to do besides passing and tapping for mana? (a land drop only counts on their own empty-stack turn) */
export function hasResponse(legal: LegalAction[], ownEmptyStack: boolean): boolean {
  return legal.some((a) => (RESPONSE_KINDS.has(a.kind) && !a.isMana && !(a.kind === "activateAbility" && isManaOnlyAbility(a.label))) || (ownEmptyStack && a.kind === "playLand"));
}

function targetsMe(s: GameState, human: PlayerId, item: GameState["stack"][number]): boolean {
  for (const part of item.parts) for (const ids of Object.values(part.targets)) for (const id of ids) {
    if (id === human) return true;
    if (id.startsWith("#") && s.objects[id]?.controller === human && s.objects[id]?.zone === "battlefield") return true;
  }
  return false;
}

function beingAttacked(s: GameState, human: PlayerId): boolean {
  return !!s.combat?.attackers.some((a) => a.defender === human || s.objects[a.defender]?.controller === human);
}

export interface WindowInput {
  state: GameState;
  human: PlayerId;
  legal: LegalAction[];
  settings: PriorityStopSettings;
  yielding?: SeatYield;
  /** "Stop Next" is armed and a window has opened since */
  holdOnce: boolean;
}

/** The verdict for the human's current priority window (the caller has already checked that the human holds priority and no decision / declaration is open). */
export function evaluateWindow(i: WindowInput): WindowVerdict {
  const { state: s, human, settings } = i;
  const top = s.stack[s.stack.length - 1];
  const own = s.turn.active === human;
  // the stop settings are keyed by the active player's position RELATIVE to the human (0 = their own turn, 1 = the next seat, ...). In solo the human is seat 0 so this is the table
  // index; a friend in seat 2 must still get their own main phases as stops (their own turn is relative index 0), not the host's keys.
  const humanIndex = Math.max(0, s.players.findIndex((p) => p.id === human));
  const activeIndex = s.players.findIndex((p) => p.id === s.turn.active);
  const seatIndex = activeIndex < 0 || !s.players.length ? activeIndex : (activeIndex - humanIndex + s.players.length) % s.players.length;
  const phase = legacyPhase(s.turn.phase);
  const attacked = beingAttacked(s, human);
  const targeted = !!top && top.controller !== human && targetsMe(s, human, top);

  const moment: YieldMoment = {
    seatId: human, turn: s.turn.number, phase, activeSeatId: s.turn.active, beingAttacked: attacked, fullControl: settings.fullControl, holdOnce: i.holdOnce,
    ...(top ? { pending: { controllerSeatId: top.controller, targetSeatIds: targeted ? [human] : [], sourceName: s.objects[top.sourceId]?.cardName } } : {})
  };
  let yieldEnded: string | undefined;
  if (i.yielding) {
    // Kernel yield = "pass everything until the turn ends": the end step, an attack, an opponent's spell aimed at the player (or anything on the stack) do NOT end it. A real
    // decision (declare blockers, targets, modes ...) is never a priority window, so it is asked regardless and the yield simply carries on afterwards. Only the turn
    // changing, Full Control and Stop Next (both explicit player requests) end it.
    yieldEnded = yieldCancelReason(i.yielding, { ...moment, phase: "", beingAttacked: false, pending: undefined });
    if (!yieldEnded) return { stop: false };
  }
  const ended = yieldEnded ? { yieldEnded } : {};

  const ownEmpty = own && !top;
  // does the human have anything to DO in this window (cast, activate, play a land on their own empty-stack turn)? On SOMEONE ELSE's turn nobody says "I pass priority" when they have nothing to do:
  // without a real action that window is passed for them. Their own turn keeps its ticked stops, and Full Control / Stop Next open every window
  const response = hasResponse(i.legal, ownEmpty);

  // the human is the target of an opponent's spell / ability: worth a look when there is something to answer it with, unless they turned the rule off
  if (targeted && settings.stopOnTargeted && response) return { stop: true, reason: "targeted_me", ...ended };

  if (i.holdOnce) return { stop: true, reason: "hold_once", ...ended }; // "Stop Next": the very next window opens, response or not
  if (ownEmpty) {
    // the human's OWN steps with nothing on the stack: Full Control and the ticked steps (default: both main phases, declare attackers) always open the window, even with nothing to do
    if (settings.fullControl) return { stop: true, reason: "full_control", ...ended };
    if (settings.phaseStops[stopKey(phase, seatIndex)]) return { stop: true, reason: "own_turn", ...ended };
    return { stop: false, ...ended };
  }
  const reason = shouldStopForPriority({
    settings, phase, turnOwnerSeatIndex: seatIndex, actionType: top ? (top.kind === "spell" ? "spell" : "trigger") : "phase",
    actionIsMine: top ? top.controller === human : own, hasLegalResponse: response, isDefendingPlayer: attacked, actionAffectsMe: targeted, holdOnce: i.holdOnce,
    actionIsTriggered: top?.kind === "triggered"
  });
  return reason ? { stop: true, reason, ...ended } : { stop: false, ...ended };
}
