import { describe, expect, it } from "vitest";
import { TIMER_EXTENSION_MS, TIMER_MAX_MS, TIMER_TOTAL_MS, TIMER_WARNING_MS, formatClock, stepTimer, timeoutChoice, timerExpired, timerInWarning, timerRemainingMs, timerWire, type WaitInfo } from "./decisionTimer";

const wait = (over: Partial<WaitInfo> = {}): WaitInfo => ({ seat: "p2", kind: "decision", id: "d1", stackSize: 0, ...over });

describe("decision timer", () => {
  it("starts at 3:00 for a new wait and clears when nobody is waited for", () => {
    const m = stepTimer(undefined, wait(), 1000)!;
    expect(timerRemainingMs(m, 1000)).toBe(TIMER_TOTAL_MS);
    expect(stepTimer(m, undefined, 2000)).toBeUndefined();
  });

  it("keeps the same deadline while the same window stays open, and restarts on a new decision / seat", () => {
    const m = stepTimer(undefined, wait(), 0)!;
    expect(stepTimer(m, wait(), 50_000)).toBe(m);
    expect(stepTimer(m, wait({ id: "d2" }), 50_000)!.deadline).toBe(50_000 + TIMER_TOTAL_MS);
    expect(stepTimer(m, wait({ seat: "p3" }), 50_000)!.deadline).toBe(50_000 + TIMER_TOTAL_MS);
  });

  it("warns for the last 30 seconds and expires at zero", () => {
    const m = stepTimer(undefined, wait(), 0)!;
    expect(timerInWarning(m, TIMER_TOTAL_MS - TIMER_WARNING_MS - 1)).toBe(false);
    expect(timerInWarning(m, TIMER_TOTAL_MS - TIMER_WARNING_MS)).toBe(true);
    expect(timerExpired(m, TIMER_TOTAL_MS - 1)).toBe(false);
    expect(timerExpired(m, TIMER_TOTAL_MS)).toBe(true);
    expect(timerWire(m, TIMER_TOTAL_MS - 10_000)).toEqual({ seat: "p2", remainingMs: 10_000, totalMs: TIMER_TOTAL_MS, warning: true });
  });

  it("adds 15 seconds per item that lands on the stack during the wait, up to a cap", () => {
    const base = stepTimer(undefined, wait({ kind: "priority", id: "t1:main" }), 0)!;
    const one = stepTimer(base, wait({ kind: "priority", id: "t1:main", stackSize: 1 }), 10_000)!;
    expect(one.deadline).toBe(TIMER_TOTAL_MS + TIMER_EXTENSION_MS);
    const back = stepTimer(one, wait({ kind: "priority", id: "t1:main", stackSize: 0 }), 20_000)!;
    expect(back.deadline).toBe(one.deadline); // a resolution takes nothing away
    let m = back;
    for (let i = 1; i <= 30; i++) m = stepTimer(m, wait({ kind: "priority", id: "t1:main", stackSize: i }), 30_000)!;
    expect(m.deadline).toBeLessThanOrEqual(TIMER_MAX_MS);
  });

  it("formats the clock", () => {
    expect(formatClock(125_000)).toBe("2:05");
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(29_001)).toBe("0:30");
  });
});

describe("timeoutChoice", () => {
  const d = (over: object) => ({ cancellable: false, options: [], min: 0, kind: "choose_cards" as const, ...over });
  it("cancels what can be cancelled, declines yes/no, abandons a payment", () => {
    expect(timeoutChoice(d({ cancellable: true }))).toEqual({ cancel: true });
    expect(timeoutChoice(d({ kind: "choose_yes_no" }))).toEqual({ yes: false });
    expect(timeoutChoice(d({ kind: "pay_mana", cancellable: true }))).toEqual({ ids: ["cancel"] });
  });
  it("takes the smallest legal selection otherwise", () => {
    const options = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(timeoutChoice(d({ options, min: 2 }))).toEqual({ ids: ["a", "b"] });
    expect(timeoutChoice(d({ options, min: 0 }))).toEqual({ ids: [] });
    expect(timeoutChoice(d({ kind: "choose_number", min: 3 }))).toEqual({ number: 3 });
  });
});
