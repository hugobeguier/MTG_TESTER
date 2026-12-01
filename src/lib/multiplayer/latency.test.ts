import { describe, expect, it } from "vitest";
import { guestStages, hostStages, summarize } from "./latency";
import { LatencyProbe } from "./latencyProbe";

describe("stage math", () => {
  it("splits a guest round trip into queue / post / host loop / render / total", () => {
    expect(guestStages({ seq: 1, name: "x", t0: 100, t1: 130, t2: 180, t3: 400, t4: 416 })).toEqual({ queueMs: 30, postMs: 50, hostLoopMs: 220, renderMs: 16, totalMs: 316 });
  });
  it("leaves a stage undefined when a mark is missing (never NaN) and never goes negative", () => {
    const s = guestStages({ seq: 1, name: "x", t0: 100, t1: 90, t3: 300 });
    expect(s.queueMs).toBe(0);
    expect(s.postMs).toBeUndefined();
    expect(s.totalMs).toBeUndefined();
  });
  it("splits the host side into apply / debounce / build / stringify / publish", () => {
    const s = hostStages({ seq: 1, slot: "g", name: "x", arrivedAt: 10, handledAt: 14, buildStartAt: 54, buildMs: 6, stringifyMs: 3, postStartAt: 63, postDoneAt: 93 });
    expect(s).toEqual({ applyMs: 4, debounceMs: 40, buildMs: 6, stringifyMs: 3, publishMs: 30, hostTotalMs: 83 });
  });
  it("summarizes with nearest-rank percentiles and ignores undefined", () => {
    expect(summarize([undefined])).toBeUndefined();
    expect(summarize([10, undefined, 30, 20, 100])).toEqual({ n: 4, p50: 20, p95: 100, max: 100 });
  });
});

describe("LatencyProbe", () => {
  const make = (on = true) => {
    let t = 0;
    const lines: string[] = [];
    const probe = new LatencyProbe({ now: () => t, enabled: () => on, log: (l) => lines.push(l) });
    return { probe, lines, at: (x: number) => { t = x; } };
  };
  it("is silent and records nothing while off", () => {
    const { probe, lines } = make(false);
    probe.guestClick(1, "a"); probe.guestSnapshot(1); probe.guestRendered(1); probe.hostArrived(1, "g", "a");
    expect(lines).toEqual([]); expect(probe.guest).toEqual([]);
  });
  it("correlates a guest click with the snapshot that acks it (or a later ack) and prints one line", () => {
    const { probe, lines, at } = make();
    at(0); probe.guestClick(5, "onTapForMana");
    at(10); probe.guestSent(5);
    at(60); probe.guestPosted(5);
    at(200); probe.guestSnapshot(4); // an older ack does not close it
    probe.guestRendered(4);
    expect(probe.guest).toHaveLength(0);
    at(260); probe.guestSnapshot(6);
    at(270); probe.guestRendered(6);
    expect(probe.guest).toEqual([{ seq: 5, name: "onTapForMana", queueMs: 10, postMs: 50, hostLoopMs: 200, renderMs: 10, totalMs: 270 }]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("total=270");
  });
  it("keeps the first POST attempt as t1 (a retry does not reset the queue time)", () => {
    const { probe, at } = make();
    at(0); probe.guestClick(1, "a"); at(5); probe.guestSent(1); at(300); probe.guestSent(1);
    at(310); probe.guestPosted(1); probe.guestSnapshot(1); probe.guestRendered(1);
    expect(probe.guest[0].queueMs).toBe(5);
  });
  it("times the host: arrival -> apply -> build -> publish, per clientSeq and slot", () => {
    const { probe, lines, at } = make();
    at(0); probe.hostArrived(7, "g1", "onPassPriority"); probe.hostArrived(7, "g2", "other");
    at(3); probe.hostHandled(7, "g1");
    at(43); probe.hostBuilt("g1", 7, { startAt: 43, buildMs: 5, stringifyMs: 2 });
    probe.hostPublished("g1", 7, { startAt: 50, doneAt: 80, bytes: 1234 });
    expect(probe.host).toEqual([{ seq: 7, slot: "g1", name: "onPassPriority", bytes: 1234, applyMs: 3, debounceMs: 40, buildMs: 5, stringifyMs: 2, publishMs: 30, hostTotalMs: 80 }]);
    expect(lines[0]).toContain("[mp-host] #7");
  });
});
