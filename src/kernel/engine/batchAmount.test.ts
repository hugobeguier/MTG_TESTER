// "Whenever one or more Dragons you control attack, draw that many cards": the batch count (event_amount) counts the matching attackers only.
import { describe, expect, it } from "vitest";
import { G, base } from "./aminatoukit";

const toAttackers = (g: G) => { const a = g.s.turn.active; for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do(a, { type: "advancePhase", player: a } as never); };
function run(extra: string[]) {
  const m = base({ lib: false });
  for (let i = 0; i < 10; i++) m.give("p1", "Island", "library");
  const ur = m.give("p1", "The Ur-Dragon", "battlefield");
  const others = extra.map((n) => m.give("p1", n, "battlefield"));
  const g = new G(m); const h = g.pl("p1").hand.length;
  toAttackers(g);
  g.do("p1", { type: "declareAttackers", player: "p1", attackers: [ur, ...others].map((id) => ({ id, defender: "p2" })) } as never);
  g.drive((p) => (p.kind === "choose_yes_no" ? { yes: false } : undefined));
  return { g, drew: g.pl("p1").hand.length - h };
}
describe("batch attack trigger amount", () => {
  it("one attacking Dragon draws 1", () => { const { g, drew } = run([]); expect(drew, g.log().join("\n")).toBe(1); });
  it("two attacking Dragons draw 2", () => { expect(run(["Shivan Dragon"]).drew).toBe(2); });
  it("a non-Dragon attacking alongside does not count", () => { expect(run(["Grizzly Bears"]).drew).toBe(1); });
});
