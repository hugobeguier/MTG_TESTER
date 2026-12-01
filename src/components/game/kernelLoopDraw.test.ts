// A runaway mandatory loop (Secret Arcade + Archon of Sun's Grace) through the REAL controller path: human seat + AI seat, the driver's timers and the pacing clock.
// Without a possible response for anybody the game must end in a draw within a few dozen driver steps and with no waiting; a human holding a removal spell gets their windows.
import { describe, expect, it } from "vitest";
import { famCards } from "@/kernel/engine/famkit";
import { ctxOf, realTable } from "@/kernel/engine/testdb";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelGameController } from "./kernelController";
import { PacingClock } from "./kernelPacing";

function arcadeController(opts: { withSwords?: boolean; pacing?: boolean } = {}) {
  const t = realTable(["p1", "p2"], { ...famCards });
  t.lands("p1", "Plains", 6);
  t.give("p2", "Fill A", "battlefield");
  for (let i = 0; i < 26; i++) t.give("p1", "Archon of Sun's Grace", "battlefield");
  if (opts.withSwords) { t.lands("p1", "Plains", 1); t.give("p1", "Swords to Plowshares", "hand"); }
  t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Secret Arcade", "hand"), face: "Secret Arcade" });
  const ks = KernelSession.fromState(t.state, { ctx: ctxOf(t), seats: { p1: { kind: "human" }, p2: { kind: "agent" } } });
  let now = 0;
  const pacing = opts.pacing ? new PacingClock({ speed: "normal", now: () => now }) : undefined;
  const c = new KernelGameController(ks, { human: "p1", pace: (ms) => ms, ...(pacing ? { pacing } : {}) });
  return { ks, c, pacing, advance: (ms: number) => { now += ms; } };
}

/** run the driver on a fake clock: every timer the driver asks for is queued with its delay; returns the delays it asked for until the game ends / waits */
function drive(c: KernelGameController, advance: (ms: number) => void, maxTimers = 400) {
  const q: Array<{ fn: () => void; ms: number }> = [];
  const delays: number[] = [];
  const stop = c.startDriver((fn, ms) => { const h = { fn, ms }; q.push(h); delays.push(ms); return h as never; }, (h) => { const i = q.indexOf(h as never); if (i >= 0) q.splice(i, 1); });
  for (let i = 0; i < maxTimers && q.length; i++) { const h = q.shift()!; advance(h.ms); h.fn(); }
  stop();
  return delays;
}

describe("runaway loop through the controller", () => {
  it("nobody can respond: the draw reaches the table in few steps, and the driver stops waiting once the loop is running", () => {
    const { ks, c, advance } = arcadeController();
    const delays = drive(c, advance);
    expect(ks.state.gameOver).toMatchObject({ draw: true });
    expect(c.needsStep()).toBe(false);
    expect(delays.length).toBeLessThan(80);
    // the first few steps keep the normal pause, the rest of the loop runs with no delay at all
    expect(delays.slice(-10).every((d) => d === 0)).toBe(true);
    expect(c.table().session.status).toBe("complete");
  }, 120000);

  it("with pacing on, the per-item holds do not slow the loop down", () => {
    const { ks, c, advance } = arcadeController({ pacing: true });
    const delays = drive(c, advance);
    expect(ks.state.gameOver).toMatchObject({ draw: true });
    expect(delays.reduce((a, b) => a + b, 0)).toBeLessThan(60000);
    expect(delays.slice(-10).every((d) => d === 0)).toBe(true);
  }, 120000);

  it("the human holds a removal spell: no quick draw, the human is asked at a window", () => {
    const { ks, c, advance } = arcadeController({ withSwords: true });
    drive(c, advance, 200);
    expect(ks.state.gameOver).toBeNull();
    expect(ks.state.priority).toBe("p1");
    expect(c.needsStep()).toBe(false);
    expect(c.stopReason()).toBeDefined();
  }, 120000);
});
