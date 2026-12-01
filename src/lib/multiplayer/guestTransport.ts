// Pure decision logic for the guest's transport: the event stream (EventSource) is preferred, but when something between the two machines
// (Hamachi, antivirus, a proxy) buffers or blocks the long-lived response, the guest falls back to polling GET /api/mp/poll.

export type GuestTransport = "stream" | "poll";

export const STREAM_OPEN_TIMEOUT_MS = 5_000;
export const STREAM_MAX_ERRORS = 2;
export const POLL_INTERVAL_MS = 1_000;

export interface TransportInput {
  transport: GuestTransport;
  /** ms since the stream was opened. */
  elapsedMs: number;
  /** onopen or any message arrived on the stream. */
  heard: boolean;
  /** Number of EventSource errors so far. */
  errors: number;
  forcePoll?: boolean;
}

/** Which transport the guest should use now. Once polling, it stays polling for the session. */
export function chooseTransport(i: TransportInput): GuestTransport {
  if (i.transport === "poll" || i.forcePoll) return "poll";
  if (i.errors >= STREAM_MAX_ERRORS) return "poll";
  if (!i.heard && i.elapsedMs >= STREAM_OPEN_TIMEOUT_MS) return "poll";
  return "stream";
}

export interface GuestDiagnostics {
  transport: GuestTransport;
  /** Epoch ms of the join (undefined before joining). */
  joinedAt?: number;
  lastEventAt?: number;
  lastError?: string;
}

export const initialDiagnostics: GuestDiagnostics = { transport: "stream" };

export type DiagAction =
  | { type: "start"; now: number; transport: GuestTransport }
  | { type: "transport"; transport: GuestTransport }
  | { type: "event"; now: number }
  | { type: "error"; message: string };

export function diagnosticsReducer(state: GuestDiagnostics, action: DiagAction): GuestDiagnostics {
  switch (action.type) {
    case "start":
      return { transport: action.transport, joinedAt: action.now };
    case "transport":
      return { ...state, transport: action.transport };
    case "event":
      return { ...state, lastEventAt: action.now };
    case "error":
      return { ...state, lastError: action.message };
  }
}

/** Is the debug flag set (query `?mpForcePoll=1` or localStorage `mpForcePoll=1`)? */
export function forcePollRequested(search: string, stored: string | null | undefined): boolean {
  return new URLSearchParams(search).get("mpForcePoll") === "1" || stored === "1";
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// The guest's intent sender (pure; useMpGuest.ts gives it fetch). Intents leave ONE AT A TIME in click order, and the next POST starts as soon as the
// previous one was ANSWERED by the relay (not when the host's snapshot comes back). Why not pipeline: the host runs only intents whose clientSeq is newer
// than the last one it ran (useMpHost.ts / intentDispatch.ts IntentQueue drop older and duplicate seqs), so two POSTs that overtake each other on the
// network, or a retried one landing behind its successor, lose a click for good. A reorder buffer on the host would need a gap timeout (a refused or
// failed intent leaves a permanent hole in the seqs) and would hold every click back by that timeout in the very case it is for, so the safe choice is
// sequential delivery. The latency cost is one relay round trip per QUEUED click (a click on an idle chain pays nothing extra).

export interface DeliverResult { error?: string; retry: boolean }
export interface IntentSenderHooks {
  /** a POST for this intent is about to leave (called for each attempt; the probe keeps the first) */
  sent?: (seq: number) => void;
  /** the relay answered the intent's last POST */
  posted?: (seq: number) => void;
}
export interface IntentSenderOptions {
  /** one POST attempt */
  deliver: (name: string, args: unknown[], clientSeq: number) => Promise<DeliverResult>;
  nextSeq: () => number;
  sleep?: (ms: number) => Promise<void>;
  hooks?: IntentSenderHooks;
  maxAttempts?: number;
}

/** Returns sendIntent(name, args): resolves to an error text, or undefined when the relay accepted the intent. */
export function createIntentSender(o: IntentSenderOptions): (name: string, args: unknown[]) => Promise<string | undefined> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts = o.maxAttempts ?? 4;
  let chain: Promise<unknown> = Promise.resolve();
  return (name, args) => {
    const clientSeq = o.nextSeq();
    const run = async (): Promise<string | undefined> => {
      let last: DeliverResult = { retry: true };
      for (let attempt = 0; attempt < attempts && last.retry; attempt++) {
        if (attempt) await sleep(250 * attempt);
        o.hooks?.sent?.(clientSeq);
        last = await o.deliver(name, args, clientSeq);
      }
      o.hooks?.posted?.(clientSeq);
      return last.error;
    };
    const result = chain.then(run, run);
    chain = result.catch(() => undefined);
    return result;
  };
}
