import { describe, expect, it } from "vitest";
import { chooseTransport, createIntentSender, diagnosticsReducer, forcePollRequested, initialDiagnostics } from "./guestTransport";

describe("chooseTransport", () => {
  const base = { transport: "stream" as const, elapsedMs: 0, heard: false, errors: 0 };
  it("keeps the stream while it is young or has been heard", () => {
    expect(chooseTransport(base)).toBe("stream");
    expect(chooseTransport({ ...base, elapsedMs: 4999 })).toBe("stream");
    expect(chooseTransport({ ...base, elapsedMs: 60_000, heard: true })).toBe("stream");
  });
  it("falls back to polling when nothing arrives within 5s", () => {
    expect(chooseTransport({ ...base, elapsedMs: 5000 })).toBe("poll");
  });
  it("falls back after two errors, but not after one", () => {
    expect(chooseTransport({ ...base, heard: true, errors: 1 })).toBe("stream");
    expect(chooseTransport({ ...base, heard: true, errors: 2 })).toBe("poll");
  });
  it("stays on poll once switched, and honours the force flag", () => {
    expect(chooseTransport({ ...base, transport: "poll", heard: true })).toBe("poll");
    expect(chooseTransport({ ...base, forcePoll: true })).toBe("poll");
  });
});

describe("diagnostics and flag", () => {
  it("tracks transport, events and errors", () => {
    let d = diagnosticsReducer(initialDiagnostics, { type: "start", now: 10, transport: "stream" });
    d = diagnosticsReducer(d, { type: "event", now: 20 });
    d = diagnosticsReducer(d, { type: "error", message: "boom" });
    d = diagnosticsReducer(d, { type: "transport", transport: "poll" });
    expect(d).toEqual({ transport: "poll", joinedAt: 10, lastEventAt: 20, lastError: "boom" });
  });
  it("reads the force-poll flag from the query or storage", () => {
    expect(forcePollRequested("?code=A&mpForcePoll=1", null)).toBe(true);
    expect(forcePollRequested("", "1")).toBe(true);
    expect(forcePollRequested("?mpForcePoll=0", null)).toBe(false);
  });
});

describe("createIntentSender (sequential, in click order)", () => {
  const defer = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; };
  const counter = () => { let n = 0; return () => ++n; };

  it("never starts a POST before the previous one was answered, so the host sees the clientSeqs strictly in order even when the first answer is slow", async () => {
    const gates = [defer<{ retry: boolean }>(), defer<{ retry: boolean }>(), defer<{ retry: boolean }>()];
    const started: number[] = [];
    let seq = 100;
    const send = createIntentSender({ nextSeq: () => ++seq, sleep: async () => undefined, deliver: (_n, _a, clientSeq) => { started.push(clientSeq); return gates[clientSeq - 101].promise; } });
    const results = [send("a", []), send("b", []), send("c", [])];
    await Promise.resolve(); await Promise.resolve();
    expect(started).toEqual([101]); // b and c wait
    gates[0].resolve({ retry: false });
    await results[0];
    await Promise.resolve(); await Promise.resolve();
    expect(started).toEqual([101, 102]); // started when the relay ANSWERED a, not when a snapshot came back
    gates[1].resolve({ retry: false }); gates[2].resolve({ retry: false });
    await Promise.all(results);
    expect(started).toEqual([101, 102, 103]);
  });

  it("retries a transient failure before the next intent goes out (a retried intent never lands behind its successor)", async () => {
    const calls: string[] = [];
    let fails = 2;
    const send = createIntentSender({ nextSeq: counter(), sleep: async () => undefined, deliver: async (name) => { calls.push(name); if (name === "a" && fails-- > 0) return { error: "busy", retry: true }; return { retry: false }; } });
    const r = await Promise.all([send("a", []), send("b", [])]);
    expect(calls).toEqual(["a", "a", "a", "b"]);
    expect(r).toEqual([undefined, undefined]);
  });

  it("gives up after the attempts and reports the error, then keeps sending later intents", async () => {
    const calls: string[] = [];
    const send = createIntentSender({ nextSeq: counter(), sleep: async () => undefined, deliver: async (name) => { calls.push(name); return name === "a" ? { error: "down", retry: true } : { retry: false }; } });
    const r = await Promise.all([send("a", []), send("b", [])]);
    expect(r).toEqual(["down", undefined]);
    expect(calls.filter((c) => c === "a")).toHaveLength(4);
  });

  it("calls the timing hooks per attempt and once when the relay answered", async () => {
    const log: string[] = [];
    const send = createIntentSender({ nextSeq: () => 9, sleep: async () => undefined, hooks: { sent: (s) => log.push(`sent${s}`), posted: (s) => log.push(`posted${s}`) }, deliver: async () => ({ retry: false }) });
    await send("a", []);
    expect(log).toEqual(["sent9", "posted9"]);
  });

  it("documents why overtaking POSTs lose clicks: the host's newer-seq-only rule drops the older intent that arrives second", () => {
    // the rule in useMpHost.ts: run an intent only when its clientSeq is greater than the last one run for that seat
    let last: number | undefined;
    const ran: number[] = [];
    for (const seq of [102, 101, 103]) { if (last === undefined || seq > last) { last = seq; ran.push(seq); } }
    expect(ran).toEqual([102, 103]); // 101 lost: hence sequential delivery
  });
});
