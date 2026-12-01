// When the host publishes after a game-state change. The old rule was a pure 150 ms debounce: every change restarted the timer, so a friend's click
// waited 150 ms plus the POST, and during a burst of changes (a card being dragged) nothing went out until the burst stopped. Now: the first change after a
// quiet period goes out after LEAD_MS (just enough to batch the several React state updates one action causes), and during a burst snapshots go out at
// most every MIN_INTERVAL_MS. A pending timer is never pushed back, so latency is bounded.
export const PUBLISH_LEAD_MS = 40;
export const PUBLISH_MIN_INTERVAL_MS = 120;

/** Milliseconds to wait before publishing, given when the previous publish started (undefined = never). */
export function publishDelayMs(now: number, lastPublishStartedAt: number | undefined): number {
  if (lastPublishStartedAt === undefined) return PUBLISH_LEAD_MS;
  return Math.max(PUBLISH_LEAD_MS, lastPublishStartedAt + PUBLISH_MIN_INTERVAL_MS - now);
}

// A friend's own click is different from background churn (AI turns, timers): that friend is staring at the screen waiting for the answer, so the host
// publishes THEIR snapshot right after running the intent, skipping the lead and the min interval above. Other guests and unrelated changes keep the throttle
// (a long AI turn must not flood the relay). Only an immediate publish for the same guest within IMMEDIATE_COALESCE_MS of the previous one waits for the rest
// of that window, so a burst of clicks arriving together becomes one or two snapshots instead of one per click.
export const IMMEDIATE_COALESCE_MS = 15;

/** Milliseconds to wait before an intent-caused publish for one guest (0 = now), given when that guest's previous intent-caused publish went out. */
export function immediatePublishDelayMs(now: number, lastImmediateAt: number | undefined): number {
  if (lastImmediateAt === undefined) return 0;
  return Math.max(0, lastImmediateAt + IMMEDIATE_COALESCE_MS - now);
}
