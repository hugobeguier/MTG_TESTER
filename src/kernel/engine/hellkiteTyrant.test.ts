// Hellkite Tyrant (soak run12 seed 12008): "gain control of all artifacts that player controls" resolved with "No visible effect" when the
// damaged player controlled no artifacts. Now: an honest log line when there is nothing to take; only artifacts change controller otherwise.
import { describe, expect, it } from "vitest";
import { G, base, lands } from "./aminatoukit";

const toAttackers = (g: G) => { for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do("p1", { type: "advancePhase", player: "p1" } as never); };
const attack = (artifacts: string[]) => {
  const m = base();
  const tyrant = m.give("p1", "Hellkite Tyrant", "battlefield");
  const arts = artifacts.map((n) => m.give("p2", n, "battlefield"));
  const creature = m.give("p2", "Ledger Shredder", "battlefield", { tapped: true });
  lands(m, "p2", "Forest", "Forest");
  const claim = m.give("p2", "Nature's Claim", "hand");
  const g = new G(m);
  toAttackers(g);
  g.do("p1", { type: "declareAttackers", player: "p1", attackers: [{ id: tyrant, defender: "p2" }] } as never);
  for (let i = 0; i < 12 && g.s.turn.phase !== "postcombat_main"; i++) {
    if (g.s.pending || (g.s.stack.length && g.s.priority)) { g.drive(); continue; }
    if (g.s.combat?.expect) { const ex = g.s.combat.expect as never as { kind: string; players?: string[] }; if (ex.kind === "blockers") for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as never); continue; }
    g.do("p1", { type: "advancePhase", player: "p1" } as never);
  }
  return { g, arts, creature, claim };
};

describe("Hellkite Tyrant", () => {
  it("opponent with 2 artifacts and a creature: only the artifacts change controller, owners unchanged, then a destroyed one goes to its owner's graveyard", () => {
    const { g, arts, creature, claim } = attack(["Sol Ring", "Arcane Signet"]);
    expect(g.noEffect(), g.log().join("\n")).toEqual([]);
    for (const a of arts) { expect(g.obj(a).controller).toBe("p1"); expect(g.obj(a).owner).toBe("p2"); }
    expect(g.obj(creature).controller).toBe("p2");
    expect(g.log().join("\n")).toMatch(/gains control of Sol Ring/);
    // p2 (the owner) destroys one of their stolen artifacts: it goes to p2's graveyard
    g.s.turn.active = "p2"; g.s.priority = "p2";
    g.cast("p2", claim, { targets: { t1: [arts[0]] } } as never, (p) => ({ ids: [arts[0]] }));
    expect(g.zone(arts[0])).toBe("graveyard");
    expect(g.pl("p2").graveyard).toContain(arts[0]);
    expect(g.pl("p1").graveyard).not.toContain(arts[0]);
  });
  it("opponent with no artifacts: an honest log line, not 'No visible effect'", () => {
    const { g } = attack([]);
    expect(g.unresolved()).toEqual([]);
    expect(g.noEffect(), g.log().join("\n")).toEqual([]);
    expect(g.log().join("\n")).toMatch(/controls no such permanents: nothing happens/);
  });
});
