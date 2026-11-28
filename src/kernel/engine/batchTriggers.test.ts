// Trigger batching (config.batchTriggers): many identical, decision-free triggers (Scute Swarm landfall x20) become ONE stack item with a count.
import { describe, expect, it } from "vitest";
import { G } from "./aminatoukit";
import { mini } from "../integration/testgame";
import { batchableAbility, collapseQueue } from "./batchTriggers";
import type { Ability } from "../schema";
import type { Action, QueuedTrigger } from "./types";

/** n Scute Swarms + `lands` Forests on the battlefield, a Forest in hand; batching on / off */
function scute(n: number, o: { batch?: boolean; lands?: number; extra?: string[] } = {}) {
  const m = mini(["p1", "p2"], { config: { batchTriggers: o.batch !== false } });
  for (let i = 0; i < 12; i++) for (const p of ["p1", "p2"]) m.give(p, i % 2 ? "Island" : "Swamp", "library");
  for (let i = 0; i < (o.lands ?? 5); i++) m.give("p1", "Forest", "battlefield");
  for (let i = 0; i < n; i++) m.give("p1", "Scute Swarm", "battlefield");
  for (const x of o.extra ?? []) m.give("p1", x, "battlefield");
  const land = m.give("p1", "Forest", "hand");
  return { m, g: new G(m), land };
}
const playLand = (g: G, id: string) => { g.do("p1", { type: "playLand", player: "p1", cardId: id } as Action); const p = g.s.pending; if (p?.kind === "order_triggers") g.do(p.player, { type: "answerDecision", player: p.player, decisionId: p.id, choice: { ids: p.options.map((o) => o.id) } } as Action); }; // an unbatched game asks the trigger order first
const swarms = (g: G) => g.bf("Scute Swarm", "p1").length;

describe("batched triggers", () => {
  it("20 Scute Swarm landfall triggers are one stack item with count 20", () => {
    const { g, land } = scute(20);
    playLand(g, land);
    expect(g.s.stack).toHaveLength(1);
    expect(g.s.stack[0].count).toBe(20);
    expect(g.s.stack[0].sources).toHaveLength(20);
    const ev = g.events.find((e) => e.type === "trigger_on_stack")!;
    expect(ev.count).toBe(20);
    expect(g.log().some((t) => t.includes("x20"))).toBe(true);
  });

  it("resolves to the same final state as the one-by-one run, with one respond window", () => {
    const a = scute(20, { batch: true }), b = scute(20, { batch: false });
    playLand(a.g, a.land); playLand(b.g, b.land);
    expect(b.g.s.stack).toHaveLength(20);
    let passesA = 0, passesB = 0;
    for (const [x, n] of [[a.g, 0], [b.g, 1]] as const) {
      for (let i = 0; i < 400 && x.s.stack.length; i++) { x.do(x.s.priority!, { type: "passPriority", player: x.s.priority! }); if (n === 0) passesA++; else passesB++; }
    }
    expect(swarms(a.g)).toBe(40); // six lands: every trigger copies the Swarm
    expect(swarms(b.g)).toBe(40);
    expect(passesA).toBeLessThan(passesB / 10);
    // same permanents either way (compare by card name counts)
    const count = (g: G) => Object.values(g.s.objects).filter((o) => o.zone === "battlefield").map((o) => o.cardName).sort().join(",");
    expect(count(a.g)).toBe(count(b.g));
  });

  it("quantities are read again for every trigger (below six lands an Insect, the sixth land makes copies for the rest)", () => {
    const { g, land } = scute(8, { lands: 3 }); // 3 lands + the one played = 4: Insects
    playLand(g, land); g.drive();
    expect(g.find("Insect Token", "battlefield", "p1").length + g.find("Insect", "battlefield", "p1").length).toBe(8);
    expect(swarms(g)).toBe(8);
  });

  it("a response goes on top and resolves first; the batch stays one item", () => {
    const { m, land } = scute(10);
    m.give("p1", "Mountain", "battlefield");
    const bolt = m.give("p1", "Lightning Bolt", "hand");
    const g2 = new G(m); // built after the extra cards were given
    playLand(g2, land);
    g2.do("p1", { type: "castSpell", player: "p1", cardId: bolt, targets: { t1: ["p2"] }, autoPay: true } as Action);
    expect(g2.s.stack.map((i) => i.kind)).toEqual(["triggered", "spell"]);
    expect(g2.s.stack[0].count).toBe(10);
    const life = g2.pl("p2").life;
    for (let i = 0; i < 2; i++) g2.do(g2.s.priority!, { type: "passPriority", player: g2.s.priority! });
    expect(g2.pl("p2").life).toBe(life - 3);
    expect(g2.s.stack).toHaveLength(1);
    expect(swarms(g2)).toBe(10); // the batch has not resolved yet: no copies so far
    g2.drive();
    expect(swarms(g2)).toBe(20);
  });

  it("fewer than four identical triggers stay separate", () => {
    const { g, land } = scute(3);
    playLand(g, land);
    expect(g.s.pending?.kind === "order_triggers" || g.s.stack.length === 3).toBe(true);
    g.drive(); expect(swarms(g)).toBe(6);
  });

  it("triggers of different cards do not merge (the batch and Tatyova's trigger are two entries)", () => {
    const { g, land } = scute(12, { extra: ["Tatyova, Benthic Druid"] });
    g.do("p1", { type: "playLand", player: "p1", cardId: land } as Action); // raw: the order decision is the point
    const p = g.s.pending;
    expect(p?.kind).toBe("order_triggers");
    expect(p!.options).toHaveLength(2);
    expect(p!.options.some((o) => o.label.startsWith("x12 "))).toBe(true);
    g.drive();
    expect(swarms(g)).toBe(24);
    expect(g.pl("p1").life).toBe(41);
  });

  it("Ancient Greenwarden doubling: 3 Swarms trigger twice each, and the six identical triggers batch", () => {
    const { g, land } = scute(3, { extra: ["Ancient Greenwarden"] });
    playLand(g, land);
    expect(g.s.stack).toHaveLength(1);
    expect(g.s.stack[0].count).toBe(6);
    g.drive();
    expect(swarms(g)).toBe(9); // 6 copies (each doubled trigger copies)
  });

  it("replay determinism: the same actions give the same game; a state without the flag is unbatched", () => {
    const run = (batch: boolean | undefined) => {
      const { m, land } = scute(12, { batch: true });
      const st = structuredClone(m.state); if (batch === undefined) delete st.config.batchTriggers; else st.config.batchTriggers = batch;
      m.state = st; const g = new G(m);
      playLand(g, land); const stackAfterLand = g.s.stack.length; g.drive();
      return { stackAfterLand, json: JSON.stringify(g.s), events: g.events.length };
    };
    const x = run(true), y = run(true);
    expect(x.json).toBe(y.json);
    expect(x.stackAfterLand).toBe(1);
    expect(run(undefined).stackAfterLand).toBe(12); // an old replay (no flag in the initial state) plays one trigger per stack item
  });
});

describe("collapseQueue / batchableAbility", () => {
  const ab = (o: Partial<Ability> = {}): Ability => ({ id: "a1", kind: "triggered", text: "t", trigger: { event: "etb" }, steps: [{ kind: "draw_cards", amount: 1 }], ...o } as unknown as Ability);
  const q = (n: number, o: Partial<QueuedTrigger> = {}): QueuedTrigger[] => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, sourceId: `#${i}`, abilityId: "a1", controller: "p1", ctx: { eventObj: "#9" }, label: "x", ...o }));
  const info = (a: Ability) => () => ({ ability: a, identity: "same" });

  it("merges identical triggers from several sources and keeps the sources in order", () => {
    const out = collapseQueue(q(6), info(ab()));
    expect(out).toHaveLength(1);
    expect(out[0].count).toBe(6);
    expect(out[0].sources).toEqual(["#0", "#1", "#2", "#3", "#4", "#5"]);
  });
  it("keeps a different event context, controller or source identity apart", () => {
    const list = [...q(3), ...q(3).map((t, i) => ({ ...t, id: `r${i}`, ctx: { eventObj: "#8" } }))];
    expect(collapseQueue(list, info(ab()))).toHaveLength(6); // 3 + 3 < 4 each
    let n = 0;
    expect(collapseQueue(q(6), () => ({ ability: ab(), identity: String(n++ % 2) }))).toHaveLength(6); // 3 + 3 of two identities
  });
  it("never batches abilities with targets, optional, modes, decisions or an intervening if", () => {
    expect(batchableAbility(ab())).toBe(true);
    expect(batchableAbility(ab({ targets: [{ id: "t1" }] } as never))).toBe(false);
    expect(batchableAbility(ab({ optional: true }))).toBe(false);
    expect(batchableAbility(ab({ trigger: { event: "etb", interveningIf: { check: "always" } } } as never))).toBe(false);
    expect(batchableAbility(ab({ steps: [{ kind: "scry", amount: 1 }] } as never))).toBe(false);
    expect(batchableAbility(ab({ steps: [{ kind: "draw_cards", amount: 1, optional: true }] } as never))).toBe(false);
    expect(batchableAbility(ab({ steps: [{ kind: "discard", amount: 1 }] } as never))).toBe(false);
    expect(collapseQueue(q(6), info(ab({ optional: true })))).toHaveLength(6);
  });
  it("does not merge delayed triggers", () => {
    expect(collapseQueue(q(6, { delayed: { steps: [], targets: {} } }), info(ab()))).toHaveLength(6);
  });
});

describe("batch response markers and auto-pause", () => {
  const raw = (g: G, p: string, a: Record<string, unknown>) => g.do(p, a as unknown as Action);
  const mark = (g: G, p: string, positions: number[]) => raw(g, p, { type: "setBatchMarker", player: p, itemId: g.s.stack[g.s.stack.length - 1].id, positions });
  const pass2 = (g: G) => { raw(g, "p1", { type: "passPriority", player: "p1" }); raw(g, "p2", { type: "passPriority", player: "p2" }); };
  const start = (n: number, extra: string[] = []) => { const s = scute(n, { extra }); s.m.give("p1", "Mountain", "battlefield"); const bolt = s.m.give("p1", "Lightning Bolt", "hand"); const g = new G(s.m); playLand(g, s.land); return { g, bolt }; };

  it("a marker at k stops the batch after exactly k triggers and gives that player priority; a response resolves first, then the batch continues", () => {
    const { g, bolt } = start(10);
    mark(g, "p1", [4]);
    pass2(g);
    expect(swarms(g)).toBe(14); // 10 + 4 copies
    expect(g.s.stack).toHaveLength(1);
    expect(g.s.stack[0].count).toBe(6);
    expect(g.s.priority).toBe("p1");
    expect(g.s.stack[0].markers).toBeUndefined(); // the marker was used up
    raw(g, "p1", { type: "castSpell", player: "p1", cardId: bolt, targets: { t1: ["p2"] }, autoPay: true });
    expect(g.s.stack.map((i) => i.kind)).toEqual(["triggered", "spell"]);
    const life = g.pl("p2").life;
    pass2(g);
    expect(g.pl("p2").life).toBe(life - 3);
    expect(swarms(g)).toBe(14); // the batch had not moved
    g.drive();
    expect(swarms(g)).toBe(20);
  });

  it("two players set their own markers; each gets a window at their place", () => {
    const { g } = start(10);
    mark(g, "p1", [3]);
    raw(g, "p1", { type: "passPriority", player: "p1" });
    mark(g, "p2", [6]);
    raw(g, "p2", { type: "passPriority", player: "p2" });
    expect(swarms(g)).toBe(13);
    expect(g.s.priority).toBe("p1");
    expect(g.s.stack[0].count).toBe(7);
    expect(g.s.stack[0].markers).toEqual({ p2: [3] }); // moved with the rest of the batch
    pass2(g);
    expect(swarms(g)).toBe(16);
    expect(g.s.priority).toBe("p2");
    g.drive();
    expect(swarms(g)).toBe(20);
  });

  it("refuses bad markers, and markers on something that is not a batch", () => {
    const { g } = start(10);
    expect(() => mark(g, "p1", [0])).toThrow();
    expect(() => mark(g, "p1", [10])).toThrow();
    expect(() => mark(g, "p2", [2])).toThrow(); // not p2's priority
    mark(g, "p1", [2]); mark(g, "p1", []); // set and clear
    expect(g.s.stack[0].markers).toBeUndefined();
  });

  it("an iteration that queues a trigger pauses the batch every time (Corpse Knight: the trigger goes on top, the batch waits below)", () => {
    const { g } = start(6, ["Corpse Knight"]);
    expect(g.s.stack).toHaveLength(1);
    pass2(g);
    expect(swarms(g)).toBe(7); // one copy, then the batch stops
    expect(g.s.stack).toHaveLength(2);
    expect(g.s.stack[1].kind).toBe("triggered"); // Corpse Knight's trigger above the rest of the batch
    expect(g.s.stack[0].count).toBe(5);
    g.drive();
    expect(swarms(g)).toBe(12);
    expect(g.pl("p2").life).toBe(40 - 6);
  });

  it("markers are plain recorded actions: the same action list replays to the same game", () => {
    const play = () => { const { g } = start(10); mark(g, "p1", [5]); pass2(g); g.drive(); return { json: JSON.stringify(g.s), n: g.events.filter((e) => e.type === "batch_marker").length }; };
    const a = play(), b = play();
    expect(a.json).toBe(b.json);
    expect(a.n).toBe(1);
  });
});
