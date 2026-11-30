// "Attacks each combat if able" (Toski) with attack taxes (Propaganda): a requirement never forces the player to pay, so with no mana the creature may stay home; with mana
// it still must attack. The AI declaration always contains every forced creature and never loops on a refused declaration. Real draft cards.
import { describe, expect, it } from "vitest";
import { G, lands } from "./aminatoukit";
import { mini } from "../integration/testgame";
import { chooseAiAction, freshMemory } from "../../components/game/kernelAi";
import { resolve } from "./resolve";
import { legalActions } from "./legal";

const world = (islands: number) => {
  const m = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
  const toski = m.give("p1", "Toski, Bearer of Secrets", "battlefield");
  const other = m.give("p1", "Ledger Shredder", "battlefield");
  m.give("p2", "Propaganda", "battlefield");
  m.give("p3", "Propaganda", "battlefield");
  lands(m, "p1", ...Array(islands).fill("Island"));
  const g = new G(m);
  for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do("p1", { type: "advancePhase", player: "p1" } as never);
  return { g, toski, other };
};

describe("forced attackers and attack taxes", () => {
  it("cannot pay any tax: Toski may stay home and is not listed as required", () => {
    const { g, toski } = world(0);
    const a = legalActions(g.s, "p1", g.ks.ctx).find((x) => x.kind === "declareAttackers")!;
    expect(a.mustAttack ?? []).not.toContain(toski);
    expect(g.ks.dispatch("p1", { type: "declareAttackers", player: "p1", attackers: [] } as never).ok).toBe(true);
  });
  it("can pay: Toski is required and the refusal names it", () => {
    const { g, toski } = world(2);
    const a = legalActions(g.s, "p1", g.ks.ctx).find((x) => x.kind === "declareAttackers")!;
    expect(a.mustAttack).toContain(toski);
    const r = g.ks.dispatch("p1", { type: "declareAttackers", player: "p1", attackers: [] } as never);
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("attack_requirement");
    expect(r.error?.message).toContain("Toski");
  });
  it("AI: with mana for one tax it sends Toski (never drops it), whatever else it plans", () => {
    const { g, toski } = world(2);
    const acts = legalActions(g.s, "p1", g.ks.ctx);
    const act = chooseAiAction(acts, g.s, g.ks.ctx, "p1", freshMemory()) as { type: string; attackers: Array<{ id: string }> };
    expect(act.type).toBe("declareAttackers");
    expect(act.attackers.map((x) => x.id)).toContain(toski);
    expect(resolve(g.s, act as never, g.ks.ctx).error).toBeUndefined();
  });
  it("AI: nothing payable declares nobody instead of looping on a refusal", () => {
    const { g } = world(0);
    const acts = legalActions(g.s, "p1", g.ks.ctx);
    const act = chooseAiAction(acts, g.s, g.ks.ctx, "p1", freshMemory()) as { attackers: unknown[] };
    expect(act.attackers).toEqual([]);
    expect(resolve(g.s, act as never, g.ks.ctx).error).toBeUndefined();
  });
});

// Soak stall (a creature under an "attacks each combat if able" requirement; the refusal message names every creature that way): the first listed defender is taxed (Propaganda) and the seat cannot pay, another defender is free.
// The requirement does not yield (an untaxed attack exists), so the minimal declaration and the AI must name the free defender instead of looping on a refusal.
describe("required attacker next to a taxed first defender", () => {
  const world2 = () => {
    const m = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
    const sai = m.give("p1", "Toski, Bearer of Secrets", "battlefield");
    const other = m.give("p1", "Ledger Shredder", "battlefield");
    m.give("p2", "Propaganda", "battlefield");
    const g = new G(m);
    for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do("p1", { type: "advancePhase", player: "p1" } as never);
    return { g, sai, other };
  };
  it("the engine's minimal declaration is legal and avoids the taxed defender", () => {
    const { g, sai } = world2();
    const a = legalActions(g.s, "p1", g.ks.ctx).find((x) => x.kind === "declareAttackers")!;
    expect(a.mustAttack).toContain(sai);
    expect(a.action).toBeDefined();
    const att = (a.action as { attackers: Array<{ id: string; defender: string }> }).attackers;
    expect(att.find((x) => x.id === sai)?.defender).toBe("p3");
  });
  it("AI never stalls: Toski attacks the free defender", () => {
    const { g, sai } = world2();
    const acts = legalActions(g.s, "p1", g.ks.ctx);
    const act = chooseAiAction(acts, g.s, g.ks.ctx, "p1", freshMemory()) as { attackers: Array<{ id: string; defender: string }> };
    expect(act.attackers.map((x) => x.id)).toContain(sai);
    expect(resolve(g.s, act as never, g.ks.ctx).error).toBeUndefined();
  });
});
