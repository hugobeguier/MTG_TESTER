// The multiplayer decision timer (user's design, memory "multiplayer design decisions"): a friend who sits on a decision gets 3:00; at 2:30 (30 s left) a
// final countdown shows to everyone; at 0 the game moves on by itself (the seat's default: pass priority / decline / the smallest legal answer) and the next
// wait starts a fresh 3:00. Casting a spell or activating an ability while the seat waits adds 15 s. AI seats have no timer (the host's seat does, in a multiplayer game).
// Pure and clock-driven: the host's KernelSeatGroup feeds it "who is the game waiting for right now" and the clock; this file never touches a timer or React.
import type { DecisionView } from "@/kernel/integration/tableState";
import type { Choice } from "@/kernel/engine/types";

export const TIMER_TOTAL_MS = 180_000;
export const TIMER_WARNING_MS = 30_000;
export const TIMER_EXTENSION_MS = 15_000;
/** never let +15 s bonuses stack the wait beyond this */
export const TIMER_MAX_MS = 300_000;

/** What the game is waiting for, as far as the timer cares. `id` identifies the window: a new id is a new wait (fresh 3:00). */
export interface WaitInfo {
  seat: string;
  kind: "decision" | "priority" | "declaration";
  id: string;
  /** stack size at this moment; growth within the same window = the seat (or someone) cast / activated: +15 s */
  stackSize: number;
}

export interface TimerModel {
  wait: WaitInfo;
  startedAt: number;
  deadline: number;
  lastStack: number;
}

/** what every table shows (JSON-safe; the client counts down from `remainingMs` on its own clock) */
export interface TimerWire {
  seat: string;
  remainingMs: number;
  totalMs: number;
  warning: boolean;
}

/** Fold the current wait into the model. Returns the new model (undefined when nobody is being waited for). */
export function stepTimer(model: TimerModel | undefined, wait: WaitInfo | undefined, now: number): TimerModel | undefined {
  if (!wait) return undefined;
  if (!model || model.wait.seat !== wait.seat || model.wait.kind !== wait.kind || model.wait.id !== wait.id) {
    return { wait, startedAt: now, deadline: now + TIMER_TOTAL_MS, lastStack: wait.stackSize };
  }
  if (wait.stackSize > model.lastStack) {
    const bonus = wait.stackSize - model.lastStack;
    const deadline = Math.min(model.startedAt + TIMER_MAX_MS, model.deadline + bonus * TIMER_EXTENSION_MS);
    return { ...model, deadline, lastStack: wait.stackSize };
  }
  return wait.stackSize === model.lastStack ? model : { ...model, lastStack: wait.stackSize };
}

export const timerRemainingMs = (model: TimerModel, now: number): number => Math.max(0, model.deadline - now);
export const timerExpired = (model: TimerModel, now: number): boolean => now >= model.deadline;
export const timerInWarning = (model: TimerModel, now: number): boolean => timerRemainingMs(model, now) <= TIMER_WARNING_MS;

export function timerWire(model: TimerModel | undefined, now: number): TimerWire | undefined {
  if (!model) return undefined;
  return { seat: model.wait.seat, remainingMs: timerRemainingMs(model, now), totalMs: model.deadline - model.startedAt, warning: timerInWarning(model, now) };
}

/** "2:05" */
export function formatClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * The default answer when a decision times out: cancel when the decision allows it, "no" to a yes/no question, otherwise the smallest legal selection
 * (the first `min` options; zero when nothing is required). A payment is cancelled. The engine validates it like any answer.
 */
export function timeoutChoice(d: Pick<DecisionView, "cancellable" | "options" | "min" | "numeric" | "kind">): Choice {
  if (d.kind === "pay_mana") return { ids: ["cancel"] }; // a payment in progress is abandoned (kernelPayment.ts)
  if (d.cancellable) return { cancel: true };
  if (d.kind === "choose_yes_no" || d.kind === "pay_unless") return { yes: false };
  if (d.numeric || d.kind === "choose_number" || d.kind === "choose_x") return { number: Math.max(0, d.min) };
  const ids = d.options.map((o) => o.id);
  return { ids: ids.slice(0, Math.max(0, d.min)) };
}
