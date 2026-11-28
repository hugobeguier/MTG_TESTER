// Timers that keep their pace when the HOST's tab is hidden or the window unfocused. Browsers clamp setTimeout / setInterval in a background tab to once a second
// (and, after a few minutes hidden, to once a MINUTE for chained timers): the host's driver (AI turns, automatic passes), its decision timer and its publish loop all
// run on timers, so a friend would watch the game crawl while the host looks at another window. A dedicated Web Worker's timers are not clamped, so the clock lives in
// a worker and the main thread only runs the callbacks (messages from a worker are delivered at full speed). No Worker (tests, old browsers, a blocked blob URL) =
// plain setTimeout, i.e. the old behaviour.
export type TimerHandle = ReturnType<typeof setTimeout>;
export interface Timers {
  setT(fn: () => void, ms: number): TimerHandle;
  clearT(handle: TimerHandle): void;
  /** true when the clock runs in a worker (not clamped in background tabs) */
  readonly background: boolean;
}

/** The transport to the clock thread: `post` sends {op, id, ms}; the clock answers {id} when a timer fires. */
export interface ClockPort {
  post(msg: { op: "set" | "clear"; id: number; ms?: number }): void;
  onFire(fn: (id: number) => void): void;
}

/** Pure: timer bookkeeping over a ClockPort (a worker in the browser, a fake in tests). */
export function timersOverPort(port: ClockPort): Timers {
  let next = 0;
  const live = new Map<number, () => void>();
  port.onFire((id) => { const fn = live.get(id); if (!fn) return; live.delete(id); try { fn(); } catch { /* a callback must never break the clock */ } });
  return {
    background: true,
    setT: (fn, ms) => { const id = ++next; live.set(id, fn); port.post({ op: "set", id, ms: Math.max(0, ms) }); return id as unknown as TimerHandle; },
    clearT: (handle) => { const id = handle as unknown as number; if (live.delete(id)) port.post({ op: "clear", id }); }
  };
}

/** the worker's own code: one setTimeout per id, answers {id} when it fires */
export const CLOCK_WORKER_SOURCE = `const t=new Map();onmessage=(e)=>{const m=e.data;if(m.op==="set"){t.set(m.id,setTimeout(()=>{t.delete(m.id);postMessage({id:m.id});},m.ms));}else if(m.op==="clear"){clearTimeout(t.get(m.id));t.delete(m.id);}};`;

const plain: Timers = { background: false, setT: (fn, ms) => setTimeout(fn, ms), clearT: (h) => clearTimeout(h) };

let shared: Timers | undefined;
/** the host's shared background-safe timers (created on first use; falls back to plain timers anywhere a Worker cannot be built) */
export function backgroundTimers(): Timers {
  if (shared) return shared;
  try {
    if (typeof Worker === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return (shared = plain);
    const worker = new Worker(URL.createObjectURL(new Blob([CLOCK_WORKER_SOURCE], { type: "text/javascript" })));
    let fire: (id: number) => void = () => undefined;
    worker.onmessage = (e: MessageEvent<{ id: number }>) => fire(e.data.id);
    worker.onerror = () => { shared = plain; }; // a broken worker: later users get plain timers (timers already set on it are lost, so the callers re-arm on the next change)
    shared = timersOverPort({ post: (m) => worker.postMessage(m), onFire: (fn) => { fire = fn; } });
  } catch {
    shared = plain;
  }
  return shared;
}
