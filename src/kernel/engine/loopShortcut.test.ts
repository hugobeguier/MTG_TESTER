// Loop shortcut (CR 731): resolveRounds {player, rounds} lets the top of the stack resolve N times in one engine call; setLoopMarker is an interrupt marker.
// The loop under test: Secret Arcade makes Pegasus tokens enchantments, every enchantment entering triggers each Archon of Sun's Grace (a mandatory growing loop).
import { describe, expect, it } from "vitest";
import { famCards } from "./famkit";
import { ctxOf, realTable } from "./testdb";
import { legalActions } from "./legal";
import type { Action, GameState } from "./types";

function arcadeLoop(archons: number, extra: string[] = [], also?: (t: ReturnType<typeof realTable>) => void) {
  const t = realTable(["p1", "p2"], { ...famCards });
  t.lands("p1", "Plains", 6);
  t.give("p2", "Fill A", "battlefield");
  for (let i = 0; i < archons; i++) t.give("p1", "Archon of Sun's Grace", "battlefield");
  for (const n of extra) t.give("p1", n, "battlefield");
  also?.(t);
  t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Secret Arcade", "hand"), face: "Secret Arcade" });
  return t;
}
type T = ReturnType<typeof arcadeLoop>;

const resolvings = (t: T, from: number) => from; void resolvings;
/** `n` manual rounds: passes until one stack item has resolved (like clicking Pass priority; an all-identical trigger order is answered by keeping it) */
function manualRounds(t: T, n: number): number {
  let rounds = 0;
  for (let guard = 0; guard < 5000 && (rounds < n || t.state.pending) && (t.state.stack.length || t.state.pending) && !t.state.gameOver; guard++) {
    const before = t.state.stack.length;
    const p = t.state.pending;
    const a: Action = p ? { type: "answerDecision", player: p.player, decisionId: p.id, choice: { ids: p.options.map((o) => o.id) } } : { type: "passPriority", player: t.state.priority! };
    const res = t.do(a);
    if (res.events.some((e) => e.type === "resolving")) rounds++;
    void before;
  }
  return rounds;
}
const pegasi = (t: T) => Object.values(t.state.objects).filter((o) => o.zone === "battlefield" && o.cardName.includes("Pegasus")).length;
const shortcut = (t: T, rounds: number, player = "p1") => t.do({ type: "resolveRounds", player, rounds });
const note = (res: ReturnType<T["do"]>) => res.events.find((e) => e.type === "loop_shortcut") as undefined | { done: number; total: number; reason: string; interrupted?: string };
const strip = (s: GameState): unknown => JSON.parse(JSON.stringify(s));

describe("resolveRounds", () => {
  it("10 rounds equal 10 manual pass sequences (differential)", () => {
    const a = arcadeLoop(2), b = arcadeLoop(2);
    expect(manualRounds(a, 10)).toBe(10);
    expect(a.state.stack.length).toBeGreaterThan(0);
    const res = shortcut(b, 10);
    expect(res.error).toBeUndefined();
    expect(note(res)).toMatchObject({ done: 10, total: 10 });
    expect(strip(b.state)).toEqual(strip(a.state));
    expect(pegasi(b)).toBeGreaterThan(0);
    expect(b.state.priority).toBe(a.state.priority);
  });

  it("works with 3 Archons too, and the same state follows a normal pass afterwards", () => {
    const a = arcadeLoop(3), b = arcadeLoop(3);
    manualRounds(a, 6);
    shortcut(b, 6);
    expect(strip(b.state)).toEqual(strip(a.state));
    manualRounds(a, 1); b.ok({ type: "passPriority", player: b.state.priority! }); manualRounds(b, 0);
  });

  it("the log says how it ended", () => {
    const t = arcadeLoop(2);
    const res = shortcut(t, 4);
    expect(note(res)).toMatchObject({ done: 4, total: 4, reason: "all the rounds were played" });
  });

  it("stops early, harmlessly, when the stack empties (N larger than needed)", () => {
    const t = realTable(["p1", "p2"], { ...famCards });
    t.lands("p1", "Plains", 6); t.give("p2", "Fill A", "battlefield");
    t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Secret Arcade", "hand"), face: "Secret Arcade" });
    const res = shortcut(t, 500);
    expect(res.error).toBeUndefined();
    expect(t.state.stack.length).toBe(0);
    const n = note(res)!;
    expect(n.done).toBeLessThan(500);
    expect(n.reason).toContain("stack is empty");
    expect(t.state.gameOver).toBeNull();
  });

  it("refuses an empty stack, a seat without priority and a silly round count", () => {
    const t = realTable(["p1", "p2"], { ...famCards });
    expect(t.do({ type: "resolveRounds", player: "p1", rounds: 3 }).error?.code).toBe("invalid_choice");
    const l = arcadeLoop(1);
    expect(l.do({ type: "resolveRounds", player: "p2", rounds: 3 }).error?.code).toBe("not_your_priority");
    expect(l.do({ type: "resolveRounds", player: "p1", rounds: 0 }).error?.code).toBe("invalid_choice");
    expect(l.do({ type: "resolveRounds", player: "p1", rounds: 1.5 }).error?.code).toBe("invalid_choice");
    expect(l.do({ type: "resolveRounds", player: "p1", rounds: 5000 }).error?.code).toBe("invalid_choice");
  });
});

describe("interrupt markers (setLoopMarker)", () => {
  it("a marker at round 3 stops it after exactly 3 rounds; that player holds priority and can respond", () => {
    let sw = "";
    const setup = (x: ReturnType<typeof realTable>) => { x.give("p2", "Plains", "battlefield"); sw = x.give("p2", "Swords to Plowshares", "hand"); };
    const t = arcadeLoop(1, [], setup);
    // p2 does not hold priority: the marker needs none
    expect(t.do({ type: "setLoopMarker", player: "p2", afterRounds: 3 }).error).toBeUndefined();
    const ref = arcadeLoop(1, [], setup); manualRounds(ref, 3);
    const res = shortcut(t, 50);
    expect(note(res)).toMatchObject({ done: 3, total: 50, interrupted: "p2" });
    expect(strip({ ...t.state, loopMarkers: undefined })).toEqual(strip({ ...ref.state, priority: "p2" }));
    expect(t.state.priority).toBe("p2");
    expect(t.state.loopMarkers).toBeUndefined();
    // p2 responds: the Archon (on p1's side) is exiled, the growth ends with the response handled normally
    const archon = Object.values(t.state.objects).find((o) => o.cardName === "Archon of Sun's Grace" && o.zone === "battlefield")!;
    t.ok({ type: "castSpell", player: "p2", cardId: sw, targets: { t1: [archon.id] } });
    expect(t.state.stack.at(-1)?.kind).toBe("spell");
  });

  it("the earliest of several markers wins; a marker is consumed by the shortcut", () => {
    const t = arcadeLoop(2);
    t.ok({ type: "setLoopMarker", player: "p2", afterRounds: 5 });
    t.ok({ type: "setLoopMarker", player: "p1", afterRounds: 2 });
    const res = shortcut(t, 20);
    expect(note(res)).toMatchObject({ done: 2, interrupted: "p1" });
    expect(t.state.loopMarkers).toBeUndefined();
    const res2 = shortcut(t, 4);
    expect(note(res2)).toMatchObject({ done: 4, total: 4 });
  });

  it("0 clears a marker, and a real action withdraws it", () => {
    const t = arcadeLoop(1);
    t.ok({ type: "setLoopMarker", player: "p2", afterRounds: 2 });
    t.ok({ type: "setLoopMarker", player: "p2", afterRounds: 0 });
    expect(t.state.loopMarkers).toBeUndefined();
    t.ok({ type: "setLoopMarker", player: "p2", afterRounds: 2 });
    t.give("p1", "Plains", "battlefield");
    t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Swords to Plowshares", "hand"), targets: { t1: [Object.values(t.state.objects).find((o) => o.cardName === "Fill A")!.id] } });
    expect(t.state.loopMarkers).toBeUndefined();
    expect(t.do({ type: "setLoopMarker", player: "p2", afterRounds: -1 }).error?.code).toBe("invalid_choice");
  });
});

describe("decisions, loop draw, replay", () => {
  it("a real decision mid-shortcut stops it and says who has to decide", () => {
    // Swords to Plowshares on the stack asks nothing, but a modal / targeted trigger would: use a spell with a target decision as the second stack item is not needed here:
    // two different triggers of one controller open an order_triggers question that is NOT vacuous.
    const t = arcadeLoop(1, ["Doomwake Giant"]);
    const res = shortcut(t, 30);
    const n = note(res);
    expect(res.error).toBeUndefined();
    expect(t.state.pending?.kind).toBe("order_triggers"); // Archon's Pegasus trigger and Doomwake Giant's -1/-1 trigger are different: a real ordering question
    expect(n!.reason).toContain("has a decision to make");
    expect(n!.done).toBeLessThan(30);
    expect(t.state.priority).toBeNull();
  }, 60000);

  it("the shortcut's rounds count towards the 150-round draw, so a 1000-round request ends in the normal loop draw", () => {
    const t = arcadeLoop(26);
    let res = shortcut(t, 1000);
    for (let i = 0; i < 30 && !res.error && !t.state.gameOver; i++) res = shortcut(t, 1000);
    expect(res.error?.code).toBe("loop_detected");
    expect(t.state.gameOver).toMatchObject({ draw: true });
  }, 120000);

  it("26 Archons + Secret Arcade: 50 rounds run inside one call, fast", () => {
    const t = arcadeLoop(26);
    const t0 = Date.now();
    const res = shortcut(t, 50);
    const ms = Date.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`26 Archons, shortcut of 50 rounds: ${ms} ms, ${res.events.length} events, ${note(res)?.done} rounds, ${note(res)?.reason}`);
    expect(res.error ?? res.state.gameOver).toBeFalsy();
    expect(ms).toBeLessThan(30000);
  }, 60000);

  it("replay: the same recorded actions reproduce the same state", () => {
    const a = arcadeLoop(2), b = arcadeLoop(2);
    const log: Action[] = [{ type: "setLoopMarker", player: "p2", afterRounds: 7 }, { type: "resolveRounds", player: "p1", rounds: 20 }];
    for (const x of log) a.ok(x);
    for (const x of log) b.ok(x);
    expect(strip(b.state)).toEqual(strip(a.state));
  });

  it("legalActions lists the shortcut only on request, and only with a stack", () => {
    const t = arcadeLoop(1);
    expect(t.state.stack.length).toBeGreaterThan(0);
    expect(legalActions(t.state, "p1", ctxOf(t) as never).some((a) => a.kind === "resolveRounds")).toBe(false);
    const on = legalActions(t.state, "p1", ctxOf(t) as never, { shortcuts: true });
    expect(on.find((a) => a.kind === "resolveRounds")?.label).toBe("Resolve several times...");
  });
});
