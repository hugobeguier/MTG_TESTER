// Mana Vault + Manifold Key (Karn, Legacy Reforged deck): the controller may untap a tapped Mana Vault in their upkeep, or in response to the draw-step trigger,
// and then takes no damage; if they do nothing the trigger deals 1 damage (intervening "if" checked on trigger and on resolution, CR 603.4).
import { describe, expect, it } from "vitest";
import { G, base, abId, lands, type Answerer } from "./aminatoukit";
import type { Action } from "./types";

const targetVault = (v: string): Answerer => (p) => (p.kind === "choose_targets" ? { ids: [v] } : undefined);

function setup() {
  const m = base({ phase: "upkeep" });
  lands(m, "p1", "Island", "Island");
  const vault = m.give("p1", "Mana Vault", "battlefield", { tapped: true });
  const key = m.give("p1", "Manifold Key", "battlefield");
  const g = new G(m);
  return { g, vault, key, life: g.pl("p1").life };
}

describe("Mana Vault and Manifold Key", () => {
  it("untapping Mana Vault in the upkeep: the draw-step trigger never triggers, no damage", () => {
    const { g, vault, key, life } = setup();
    g.act("p1", key, abId("Manifold Key", /^\{1\}, \{T\}: Untap/), {}, targetVault(vault));
    expect(g.obj(vault).tapped).toBe(false);
    g.do("p1", { type: "advancePhase", player: "p1" } as Action);
    expect(g.s.stack.length).toBe(0);
    g.drive();
    expect(g.pl("p1").life).toBe(life);
  });

  it("untapping it in response to the draw-step trigger: the trigger does nothing on resolution", () => {
    const { g, vault, key, life } = setup();
    g.do("p1", { type: "advancePhase", player: "p1" } as Action);
    expect(g.s.turn.phase).toBe("draw");
    expect(g.s.stack.length).toBe(1); // the trigger is on the stack and p1 holds priority
    expect(g.s.priority).toBe("p1");
    g.act("p1", key, abId("Manifold Key", /^\{1\}, \{T\}: Untap/), {}, targetVault(vault));
    expect(g.obj(vault).tapped).toBe(false);
    expect(g.pl("p1").life).toBe(life);
  });

  it("without a response the draw-step trigger deals 1 damage", () => {
    const { g, life } = setup();
    g.do("p1", { type: "advancePhase", player: "p1" } as Action);
    g.drive();
    expect(g.pl("p1").life).toBe(life - 1);
  });
});
