// Attack taxes (Propaganda family) charge creatures that attack the TAXER (its controller; Sphere of Safety / Archangel of Tithes / Nils also its
// planeswalkers), never the taxer's own creatures attacking someone else, and never attacks on a third player who has no taxer.
// Regression: the human owned Propaganda and was charged {2} to attack an opponent (the real draft JSON omits `protects`, which meant "everyone").
// Real draft cards through KernelSession (the same path as a live game).
import { describe, expect, it } from "vitest";
import { G, lands } from "./aminatoukit";
import { mini } from "../integration/testgame";

const world = (players: string[], setup: (give: (p: string, n: string) => string) => void, islands = 0) => {
  const m = mini(players, { phase: "precombat_main" });
  setup((p, n) => m.give(p, n, "battlefield"));
  lands(m, "p1", ...Array(islands).fill("Island"));
  return new G(m);
};
const tapped = (g: G) => g.s.battlefield.filter((id) => g.obj(id).cardName === "Island" && g.obj(id).tapped).length;
const declare = (g: G, atks: Array<[string, string]>, extra: object = {}) => {
  for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do("p1", { type: "advancePhase", player: "p1" } as never);
  return g.ks.dispatch("p1", { type: "declareAttackers", player: "p1", attackers: atks.map(([id, defender]) => ({ id, defender })), ...extra } as never);
};
const taxed = (r: { events: Array<{ type: string }> }) => r.events.some((e) => e.type === "tax_paid");

describe("attack tax relation", () => {
  for (const [card, per] of [["Propaganda", 2], ["Ghostly Prison", 2], ["Windborn Muse", 2], ["Archangel of Tithes", 1]] as const) {
    describe(card, () => {
      it("own taxer: attacking other players is free, no mana needed", () => {
        let a = "", b = "";
        const g = world(["p1", "p2", "p3"], (give) => { give("p1", card); a = give("p1", "Ledger Shredder"); b = give("p1", "Ledger Shredder"); });
        const r = declare(g, [[a, "p2"], [b, "p3"]]);
        expect(r.ok, JSON.stringify(r.error)).toBe(true);
        expect(taxed(r)).toBe(false);
      });
      it("opponent's taxer: costs per attacking creature; no mana is refused naming the card and tapping nothing", () => {
        let a = "", b = "";
        const g = world(["p1", "p2", "p3"], (give) => { give("p2", card); a = give("p1", "Ledger Shredder"); b = give("p1", "Ledger Shredder"); }, per);
        const r = declare(g, [[a, "p2"], [b, "p2"]]);
        expect(r.ok).toBe(false);
        expect(r.error?.code).toBe("cannot_pay");
        expect(r.error?.message).toContain(card);
        expect(tapped(g)).toBe(0);
        const ok = g.ks.dispatch("p1", { type: "declareAttackers", player: "p1", attackers: [{ id: a, defender: "p2" }], autoPay: true } as never);
        expect(ok.ok, JSON.stringify(ok.error)).toBe(true);
        expect(tapped(g)).toBe(per);
        expect(g.log().some((l) => l.includes(card) && /tax/i.test(l)), g.log().join("\n")).toBe(true);
      });
      it("third player without a taxer: no tax; only the creature aimed at the taxer pays", () => {
        let a = "", b = "";
        const g = world(["p1", "p2", "p3"], (give) => { give("p2", card); a = give("p1", "Ledger Shredder"); b = give("p1", "Ledger Shredder"); }, per * 2);
        const r = declare(g, [[a, "p3"], [b, "p2"]], { autoPay: true });
        expect(r.ok, JSON.stringify(r.error)).toBe(true);
        expect(tapped(g)).toBe(per);
      });
    });
  }

  it("both players own a taxer: attacking the opponent costs only the opponent's tax", () => {
    let a = "";
    const g = world(["p1", "p2"], (give) => { give("p1", "Propaganda"); give("p2", "Ghostly Prison"); a = give("p1", "Ledger Shredder"); }, 4);
    expect(declare(g, [[a, "p2"]], { autoPay: true }).ok).toBe(true);
    expect(tapped(g)).toBe(2);
  });

  it("Sphere of Safety: X = enchantments its controller controls (Sphere + Greed = 2), only for attacks on its controller", () => {
    let a = "", b = "";
    const g = world(["p1", "p2", "p3"], (give) => { give("p2", "Sphere of Safety"); give("p2", "Greed"); a = give("p1", "Ledger Shredder"); b = give("p1", "Ledger Shredder"); }, 6);
    expect(declare(g, [[a, "p2"], [b, "p3"]], { autoPay: true }).ok).toBe(true);
    expect(tapped(g)).toBe(2);
  });
  it("Sphere of Safety, own creatures free", () => {
    let a = "";
    const g = world(["p1", "p2"], (give) => { give("p1", "Sphere of Safety"); a = give("p1", "Ledger Shredder"); });
    const r = declare(g, [[a, "p2"]]);
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    expect(taxed(r)).toBe(false);
  });
});
