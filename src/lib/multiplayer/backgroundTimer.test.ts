import { describe, expect, it } from "vitest";
import { CLOCK_WORKER_SOURCE, backgroundTimers, timersOverPort, type ClockPort } from "./backgroundTimer";

function fake() {
  const sent: any[] = []; let fire: (id: number) => void = () => undefined;
  const port: ClockPort = { post: (m) => sent.push(m), onFire: (fn) => { fire = fn; } };
  return { sent, port, fire: (id: number) => fire(id) };
}

describe("timersOverPort", () => {
  it("runs the callback when the clock fires its id, once", () => {
    const f = fake(); const t = timersOverPort(f.port); let n = 0;
    const h = t.setT(() => n++, 250);
    expect(f.sent).toEqual([{ op: "set", id: 1, ms: 250 }]);
    f.fire(1); f.fire(1);
    expect(n).toBe(1);
    void h;
  });
  it("a cleared timer never runs and tells the clock to drop it", () => {
    const f = fake(); const t = timersOverPort(f.port); let n = 0;
    const h = t.setT(() => n++, 10);
    t.clearT(h); f.fire(1);
    expect(n).toBe(0);
    expect(f.sent[1]).toEqual({ op: "clear", id: 1 });
  });
  it("a throwing callback does not stop later timers; negative delays are clamped", () => {
    const f = fake(); const t = timersOverPort(f.port); let n = 0;
    t.setT(() => { throw new Error("x"); }, -5); t.setT(() => n++, 0);
    f.fire(1); f.fire(2);
    expect(n).toBe(1);
    expect(f.sent[0].ms).toBe(0);
  });
  it("the worker source is valid JavaScript", () => { expect(() => new Function(CLOCK_WORKER_SOURCE)).not.toThrow(); });
  it("without a Worker (node) the plain timers are used", async () => {
    const t = backgroundTimers(); expect(t.background).toBe(false);
    await new Promise<void>((res) => { t.setT(res, 1); });
  });
});
