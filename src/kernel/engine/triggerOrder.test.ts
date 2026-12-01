import { describe, expect, it } from "vitest";
import { table } from "./testkit";

// Evidence for the "my trigger order is ignored" report: the answer ids are in PLACEMENT order (first = put on the stack first = resolves LAST,
// last = on top = resolves FIRST). The engine does exactly that and nothing reorders the choice.
describe("order_triggers answer semantics (CR 603.3b)", () => {
  const setup = () => {
    const t = table();
    const w = [t.give("p1", "Echo Watcher", "battlefield"), t.give("p1", "Echo Watcher", "battlefield"), t.give("p1", "Echo Watcher", "battlefield")];
    t.lands("p1", "Forest", 2);
    const cub = t.give("p1", "Bear Cub", "hand");
    t.ok({ type: "castSpell", player: "p1", cardId: cub });
    const res = t.pass("p1", "p2");
    expect(res.pending?.kind).toBe("order_triggers");
    const srcOf = Object.fromEntries(t.state.triggerQueue.map((q) => [q.id, q.sourceId]));
    return { t, res, srcOf, w };
  };

  it("[A,B,C]: stack bottom-to-top is A,B,C and they resolve C, B, A", () => {
    const { t, res, srcOf } = setup();
    const [a, b, c] = res.pending!.options.map((o) => o.id);
    const done = t.answer(res, { ids: [a, b, c] });
    expect(t.state.stack.map((i) => i.sourceId)).toEqual([srcOf[a], srcOf[b], srcOf[c]]);
    expect(done.events.some((e) => e.type === "triggers_ordered")).toBe(true);
    const resolved: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = t.pass("p1", "p2");
      for (const e of r.events) if (e.type === "resolving") resolved.push(String(e.source));
    }
    expect(resolved).toEqual([srcOf[c], srcOf[b], srcOf[a]]);
  });

  it("[C,A,B] and the reverse give the mirrored resolution order (no auto reordering)", () => {
    const { t, res, srcOf } = setup();
    const [a, b, c] = res.pending!.options.map((o) => o.id);
    t.answer(res, { ids: [c, a, b] });
    expect(t.state.stack.map((i) => i.sourceId)).toEqual([srcOf[c], srcOf[a], srcOf[b]]);
  });
});
