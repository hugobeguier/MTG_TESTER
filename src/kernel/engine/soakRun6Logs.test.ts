// Soak run6: "No visible effect" cases that were legitimate no-ops now say so (Bojuka Bog on an empty graveyard, Hellkite Courser with no commander / a commander that
// already left), and the trigger audit credits a trigger that was removed for lack of a target in a later action (Bladewing the Risen).
import { describe, expect, it } from "vitest";
import { G, base, rich } from "./aminatoukit";
import { ctx } from "../integration/testgame";
import { TriggerAudit } from "../soak/triggerAudit";
import type { Action } from "./types";

const atEnd = (g: G) => {
  for (let i = 0; i < 80 && !(g.s.turn.phase === "end_step" && !g.s.stack.length && !g.s.pending); i++) {
    if (g.s.pending || (g.s.stack.length && g.s.priority)) { g.drive(); continue; }
    if (g.s.combat?.expect) { const ex = g.s.combat.expect as { kind: string; player?: string; players?: string[] }; if (ex.kind === "attackers") g.do(ex.player!, { type: "declareAttackers", player: ex.player!, attackers: [] } as Action); else for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action); continue; }
    g.do(g.s.turn.active, { type: "advancePhase", player: g.s.turn.active } as Action);
  }
};

describe("Bojuka Bog", () => {
  it("an empty graveyard: says so instead of 'No visible effect'", () => {
    const m = base();
    const bog = m.give("p1", "Bojuka Bog", "hand");
    const g = new G(m);
    g.land("p1", bog, (p) => ({ ids: p.options.filter((o) => o.id === "p2").map((o) => o.id) }));
    expect(g.noEffect()).toEqual([]);
    expect(g.log().some((l) => /graveyard is empty: nothing exiled/.test(l)), g.log().join("\n")).toBe(true);
  });
  it("a graveyard with cards: they are exiled and no empty-graveyard line appears", () => {
    const m = base();
    m.give("p2", "Island", "graveyard"); m.give("p2", "Swamp", "graveyard");
    const bog = m.give("p1", "Bojuka Bog", "hand");
    const g = new G(m);
    g.land("p1", bog, (p) => ({ ids: p.options.filter((o) => o.id === "p2").map((o) => o.id) }));
    expect(g.pl("p2").graveyard).toHaveLength(0);
    expect(g.pl("p2").exile).toHaveLength(2);
    expect(g.log().some((l) => /is empty/.test(l))).toBe(false);
  });
});

describe("Hellkite Courser delayed return", () => {
  const setup = (commander: boolean) => {
    const m = base(); rich(m); m.give("p1", "Mountain", "battlefield"); m.give("p1", "Mountain", "battlefield");
    const c = m.give("p1", "Hellkite Courser", "hand");
    const u = commander ? m.give("p1", "The Ur-Dragon", "hand") : undefined;
    const g = new G(m);
    if (u) { const p = g.pl("p1"); p.hand = p.hand.filter((x) => x !== u); p.command.push(u); g.s.objects[u].zone = "command"; g.s.objects[u].isCommander = true; }
    return { g, c, u };
  };
  it("no commander in the command zone: no do-nothing delayed trigger, no placeholder in the log", () => {
    const { g, c } = setup(false);
    g.cast("p1", c);
    expect(g.s.delayedTriggers ?? []).toEqual([]);
    atEnd(g);
    expect(g.noEffect()).toEqual([]);
    expect(g.log().join("\n")).not.toMatch(/__c/);
  });
  it("the commander left the battlefield before the end step: the delayed trigger says so", () => {
    const { g, c, u } = setup(true);
    g.cast("p1", c);
    expect(g.zone(u!)).toBe("battlefield");
    const p = g.pl("p1"); g.s.battlefield = g.s.battlefield.filter((x) => x !== u); p.hand.push(u!); g.s.objects[u!].zone = "hand";
    atEnd(g);
    expect(g.noEffect()).toEqual([]);
    expect(g.log().some((l) => /The Ur-Dragon is no longer on the battlefield: nothing happens/.test(l)), g.log().join("\n")).toBe(true);
  });
});

describe("trigger audit", () => {
  it("a targeted trigger removed in a later action than the one that met it is not flagged", () => {
    const m = base();
    const bw = m.give("p1", "Bladewing the Risen", "battlefield");
    const g = new G(m);
    const audit = new TriggerAudit(ctx);
    const ab = ctx.cards("Bladewing the Risen")!.kernel!.abilities.find((a) => a.kind === "triggered")!;
    audit.observe(g.s, [{ type: "etb", id: bw, player: "p1" } as never], 1);
    audit.observe(g.s, [{ type: "trigger_removed", source: bw, reason: "no legal target" } as never], 2);
    const row = audit.rows().find((r) => r.ability === ab.id)!;
    expect(row.met).toBe(1);
    expect(row.fired).toBe(1);
  });
});
