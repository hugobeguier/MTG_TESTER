// Mandatory infinite loops (CR 104.4b / 726): the game is a draw. Secret Arcade makes every Pegasus token an enchantment, each enchantment entering triggers every Archon of Sun's Grace.
import { describe, expect, it } from "vitest";
import { famCards } from "./famkit";
import { realTable } from "./testdb";
import type { Action } from "./types";

function arcadeLoop(n: number) {
  const t = realTable(["p1", "p2"], { ...famCards });
  t.lands("p1", "Plains", 6);
  t.give("p2", "Fill A", "battlefield");
  for (let i = 0; i < n; i++) t.give("p1", "Archon of Sun's Grace", "battlefield");
  t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Secret Arcade", "hand"), face: "Secret Arcade" });
  return t;
}
/** Passes priority like two players clicking "pass" (answering a trigger-order question by keeping the order). Returns the number of actions taken. */
function passUntilOver(t: ReturnType<typeof arcadeLoop>, max = 2000): { actions: ReturnType<typeof Array<Action>>; steps: number } {
  const log: Action[] = [];
  let steps = 0;
  for (; steps < max && !t.state.gameOver; steps++) {
    const p = t.state.pending;
    const a: Action = p ? { type: "answerDecision", player: p.player, decisionId: p.id, choice: { ids: p.options.map((o) => o.id) } } : { type: "passPriority", player: t.state.priority! };
    log.push(a);
    t.do(a);
  }
  return { actions: log, steps };
}

describe("mandatory infinite loop is a draw", () => {
  for (const n of [3, 26]) {
    it(`${n} Archons + Secret Arcade: draw, no winner, logged`, () => {
      const t0 = Date.now();
      const t = arcadeLoop(n);
      const { steps } = passUntilOver(t);
      expect(t.state.gameOver).toMatchObject({ draw: true });
      expect(t.state.gameOver?.winner).toBeUndefined();
      expect(t.state.gameOver?.reason).toContain("CR 104.4b");
      expect(steps).toBeLessThan(2000);
      expect(Date.now() - t0).toBeLessThan(40000);
      const r = t.do({ type: "passPriority", player: "p1" });
      expect(r.error?.code).toBe("game_over");
    }, 60000);
  }

  it("quick draw: with nobody able to respond the draw comes after about 10 growth rounds, not 150", () => {
    const t = arcadeLoop(26);
    const { steps } = passUntilOver(t);
    expect(t.state.gameOver).toMatchObject({ draw: true });
    expect(steps).toBeLessThan(80);
  }, 60000);

  it("a player holding a possible response (a removal spell in hand) keeps the loop going past the quick-draw point", () => {
    const t = arcadeLoop(26);
    t.lands("p1", "Plains", 1);
    t.give("p1", "Swords to Plowshares", "hand");
    for (let i = 0; i < 400 && !t.state.gameOver && (t.state.loopWatch?.n ?? 0) < 40; i++) t.do({ type: "passPriority", player: t.state.priority! });
    expect(t.state.gameOver).toBeNull();
    expect(t.state.loopWatch?.n ?? 0).toBeGreaterThanOrEqual(40);
  }, 60000);

  it("fast-forward trips the same draw", () => {
    const t = arcadeLoop(26);
    const res = t.do({ type: "passPriority", player: t.state.priority!, fastForward: true });
    const res2 = res.error ? res : t.do({ type: "passPriority", player: t.state.priority!, fastForward: true });
    expect(res2.error?.code).toBe("loop_detected");
    expect(res2.state.gameOver?.draw).toBe(true);
    expect(res2.events.map((e) => e.type)).toContain("game_over");
  }, 60000);

  it("replay: the same actions reproduce the same draw", () => {
    const a = arcadeLoop(26), b = arcadeLoop(26);
    const { actions } = passUntilOver(a);
    for (const x of actions) b.do(x);
    expect(b.state.gameOver).toEqual(a.state.gameOver);
    expect(b.state.stack.length).toBe(a.state.stack.length);
  }, 60000);

});

const pegasi = (t: ReturnType<typeof arcadeLoop>) => Object.values(t.state.objects).filter((o) => o.zone === "battlefield" && o.cardName.includes("Pegasus")).length;
const settleStack = (t: ReturnType<typeof arcadeLoop>, max = 800) => { for (let i = 0; i < max && !t.state.gameOver && (t.state.stack.length || t.state.pending); i++) { const p = t.state.pending; t.do(p ? { type: "answerDecision", player: p.player, decisionId: p.id, choice: { ids: p.options.map((o) => o.id) } } : { type: "passPriority", player: t.state.priority! }); } };

describe("a player can break the loop (so it is not a draw yet)", () => {
  it("one Archon: a removal spell in response to the loop ends it; the Pegasus count stops growing", () => {
    const t = realTable(["p1", "p2"], { ...famCards });
    t.lands("p1", "Plains", 6); t.give("p2", "Fill A", "battlefield");
    t.lands("p1", "Plains", 1);
    const archon = t.give("p1", "Archon of Sun's Grace", "battlefield");
    t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Secret Arcade", "hand"), face: "Secret Arcade" });
    for (let i = 0; i < 40 && !(pegasi(t) >= 4 && t.state.priority === "p1"); i++) t.do({ type: "passPriority", player: t.state.priority! });
    expect(pegasi(t)).toBeGreaterThanOrEqual(4);
    expect(t.state.gameOver).toBeNull();
    t.give("p1", "Plains", "battlefield");
    const sw = t.give("p1", "Swords to Plowshares", "hand");
    t.ok({ type: "castSpell", player: "p1", cardId: sw, targets: { t1: [archon] } });
    settleStack(t);
    expect(t.obj(archon).zone).toBe("exile");
    const n = pegasi(t);
    for (let i = 0; i < 10; i++) t.do({ type: "passPriority", player: t.state.priority! });
    expect(pegasi(t)).toBe(n);
    expect(t.state.gameOver).toBeNull();
  }, 60000);

  it("26 Archons + Demon of Fate's Design: sacrificing Secret Arcade mid-loop stops it", () => {
    const t = arcadeLoop(26);
    t.give("p1", "Demon of Fate's Design", "battlefield");
    t.lands("p1", "Swamp", 3);
    for (let i = 0; i < 40 && !(pegasi(t) >= 4 && t.state.priority === "p1"); i++) t.do({ type: "passPriority", player: t.state.priority! });
    const demon = Object.values(t.state.objects).find((o) => o.cardName === "Demon of Fate's Design")!;
    const arcade = Object.values(t.state.objects).find((o) => o.cardName.startsWith("Secret Arcade"))!;
    const res = t.do({ type: "activateAbility", player: "p1", sourceId: demon.id, abilityId: "a4", autoPay: true });
    expect(res.error).toBeUndefined();
    if (t.state.pending) t.do({ type: "answerDecision", player: "p1", decisionId: t.state.pending.id, choice: { ids: [arcade.id] } });
    settleStack(t, 1500);
    expect(t.obj(arcade.id).zone).not.toBe("battlefield");
    expect(t.state.gameOver).toBeNull();
    expect(t.state.stack.length).toBe(0);
    const n = pegasi(t);
    for (let i = 0; i < 6; i++) t.do({ type: "passPriority", player: t.state.priority! });
    expect(pegasi(t)).toBe(n);
  }, 120000);

  it("any accepted player action restarts the watch (the loop only counts while everybody just passes)", () => {
    const t = arcadeLoop(26);
    t.lands("p1", "Mountain", 1);
    const bolt = t.give("p1", "Lightning Bolt", "hand"); // a possible response: the loop is not "unstoppable", so no quick draw
    for (let i = 0; i < 60 && !(t.state.loopWatch && t.state.loopWatch.n >= 20 && t.state.priority === "p1"); i++) t.do({ type: "passPriority", player: t.state.priority! });
    expect(t.state.loopWatch?.n ?? 0).toBeGreaterThanOrEqual(20);
    t.ok({ type: "castSpell", player: "p1", cardId: bolt, targets: { t1: ["p2"] } });
    expect(t.state.loopWatch).toBeUndefined();
  }, 60000);
});

describe("a huge but FINITE resolution is never a draw", () => {
  it("30 Scute Swarms + landfall: hundreds of copies, fully resolved, game goes on", async () => {
    const { mini } = await import("../integration/testgame");
    const { G } = await import("./aminatoukit");
    const m = mini(["p1", "p2"], { config: { batchTriggers: true } });
    for (let i = 0; i < 12; i++) for (const p of ["p1", "p2"]) m.give(p, i % 2 ? "Island" : "Swamp", "library");
    for (let i = 0; i < 6; i++) m.give("p1", "Forest", "battlefield");
    for (let i = 0; i < 30; i++) m.give("p1", "Scute Swarm", "battlefield");
    const land = m.give("p1", "Forest", "hand");
    const g = new G(m);
    g.do("p1", { type: "playLand", player: "p1", cardId: land } as Action);
    for (let i = 0; i < 2000 && g.s.stack.length && !g.s.gameOver; i++) { const p = g.s.pending; g.do(p ? p.player : g.s.priority!, p ? { type: "answerDecision", player: p.player, decisionId: p.id, choice: { ids: p.options.map((o) => o.id) } } as Action : { type: "passPriority", player: g.s.priority! }); }
    expect(g.s.gameOver).toBeNull();
    expect(g.s.stack.length).toBe(0);
    expect(g.bf("Scute Swarm", "p1").length).toBeGreaterThanOrEqual(60);
  }, 120000);
});
