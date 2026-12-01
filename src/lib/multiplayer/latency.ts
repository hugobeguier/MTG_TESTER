// Pure stage math for the friend-latency probe (latencyProbe.ts). A click on the friend's table travels:
//   guest: click (t0) -> POST /intent leaves after the send queue (t1) -> relay answered the POST (t2) -> the snapshot carrying that intent's ack arrives by SSE (t3) -> table re-rendered (t4)
//   host:  intent arrives by SSE -> handleIntent ran -> snapshot built (snapshotFor) -> JSON stringified -> POST /publish sent -> POST answered
// Guest and host clocks are different machines: a guest row never mixes with a host row. Times are performance.now() milliseconds on ONE machine.

export interface GuestMarks { seq: number; name: string; t0: number; t1?: number; t2?: number; t3?: number; t4?: number }
export interface GuestStages {
  /** waiting behind earlier intents (the send chain is one at a time) */
  queueMs?: number;
  /** the POST to the relay (request + relay forwarding + response) */
  postMs?: number;
  /** relay answered -> the snapshot with the ack arrived: host apply + debounce + build + publish + relay -> guest */
  hostLoopMs?: number;
  /** snapshot arrived -> table re-rendered */
  renderMs?: number;
  /** click -> table re-rendered: what the friend feels */
  totalMs?: number;
}

const span = (a: number | undefined, b: number | undefined): number | undefined => (a === undefined || b === undefined ? undefined : Math.max(0, Math.round((b - a) * 10) / 10));

export function guestStages(m: GuestMarks): GuestStages {
  return { queueMs: span(m.t0, m.t1), postMs: span(m.t1, m.t2), hostLoopMs: span(m.t2, m.t3), renderMs: span(m.t3, m.t4), totalMs: span(m.t0, m.t4) };
}

export interface HostMarks {
  seq: number;
  slot: string;
  name: string;
  /** the intent arrived on the host's SSE stream */
  arrivedAt: number;
  /** handleIntent returned (the game was changed) */
  handledAt?: number;
  /** the publish that carries this intent's ack started building its snapshot */
  buildStartAt?: number;
  buildMs?: number;
  stringifyMs?: number;
  /** POST /publish left / was answered */
  postStartAt?: number;
  postDoneAt?: number;
  bytes?: number;
}
export interface HostStages {
  /** SSE arrival -> handleIntent finished (applying the click to the game) */
  applyMs?: number;
  /** handleIntent finished -> the publish started building (the publishTiming debounce, plus any publish already in flight for that guest) */
  debounceMs?: number;
  buildMs?: number;
  stringifyMs?: number;
  /** the POST /publish round trip (host -> relay) */
  publishMs?: number;
  /** SSE arrival -> publish answered: everything the host adds */
  hostTotalMs?: number;
}

export function hostStages(m: HostMarks): HostStages {
  return { applyMs: span(m.arrivedAt, m.handledAt), debounceMs: span(m.handledAt, m.buildStartAt), buildMs: m.buildMs, stringifyMs: m.stringifyMs, publishMs: span(m.postStartAt, m.postDoneAt), hostTotalMs: span(m.arrivedAt, m.postDoneAt) };
}

export interface Summary { n: number; p50: number; p95: number; max: number }
/** median / 95th percentile / max of the defined values (nearest-rank); undefined when there are none */
export function summarize(values: Array<number | undefined>): Summary | undefined {
  const v = values.filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
  if (!v.length) return undefined;
  const at = (p: number) => v[Math.min(v.length - 1, Math.max(0, Math.ceil(p * v.length) - 1))];
  return { n: v.length, p50: at(0.5), p95: at(0.95), max: v[v.length - 1] };
}

/** One summary per stage over many rows (what the console table prints). */
export function summarizeStages<T extends object>(rows: T[], keys: Array<keyof T & string>): Record<string, Summary | undefined> {
  return Object.fromEntries(keys.map((k) => [k, summarize(rows.map((r) => r[k] as number | undefined))]));
}
