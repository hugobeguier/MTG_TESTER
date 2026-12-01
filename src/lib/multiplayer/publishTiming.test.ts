import { describe, expect, it } from "vitest";
import { IMMEDIATE_COALESCE_MS, PUBLISH_LEAD_MS, PUBLISH_MIN_INTERVAL_MS, immediatePublishDelayMs, publishDelayMs } from "./publishTiming";

describe("publishDelayMs", () => {
  it("publishes quickly after a quiet period (the old debounce always waited 150 ms)", () => {
    expect(publishDelayMs(1000, undefined)).toBe(PUBLISH_LEAD_MS);
    expect(publishDelayMs(10_000, 1000)).toBe(PUBLISH_LEAD_MS);
    expect(PUBLISH_LEAD_MS).toBeLessThan(150);
  });
  it("spaces publishes during a burst, never longer than the min interval", () => {
    expect(publishDelayMs(1050, 1000)).toBe(PUBLISH_MIN_INTERVAL_MS - 50);
    expect(publishDelayMs(1000, 1000)).toBe(PUBLISH_MIN_INTERVAL_MS);
    for (let now = 1000; now < 1300; now += 7) expect(publishDelayMs(now, 1000)).toBeLessThanOrEqual(PUBLISH_MIN_INTERVAL_MS);
  });
});

describe("immediatePublishDelayMs (a friend's own click)", () => {
  it("publishes at once when that guest had no intent-caused publish just before, ignoring the lead and min interval", () => {
    expect(immediatePublishDelayMs(1000, undefined)).toBe(0);
    expect(immediatePublishDelayMs(1000, 1000 - IMMEDIATE_COALESCE_MS)).toBe(0);
    expect(immediatePublishDelayMs(1000, 100)).toBe(0);
    expect(IMMEDIATE_COALESCE_MS).toBeLessThan(PUBLISH_LEAD_MS);
  });
  it("only coalesces a publish that follows within the coalesce window, and never waits longer than it", () => {
    expect(immediatePublishDelayMs(1005, 1000)).toBe(IMMEDIATE_COALESCE_MS - 5);
    expect(immediatePublishDelayMs(1000, 1000)).toBe(IMMEDIATE_COALESCE_MS);
    for (let now = 1000; now < 1100; now += 3) expect(immediatePublishDelayMs(now, 1000)).toBeLessThanOrEqual(IMMEDIATE_COALESCE_MS);
  });
});
