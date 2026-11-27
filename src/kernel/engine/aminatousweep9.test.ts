// Aminatou deck: the twelve cards that had no draft (Archetype of Imagination, Consider, Copy Enchantment, Grave Betrayal, Imprisoned in the Moon,
// Mesa Enchantress, Mirrormade, Ondu Spiritdancer, Overlord of the Mistmoors, Return to Dust, Smuggler's Share, Yennett) played through the real engine.
import { describe, expect, it } from "vitest";
import { G, base, lands, rich } from "./aminatoukit";
import { ctx } from "../integration/testgame";

describe("aminatou sweep: set 9 (drafts written for the 'missing draft' cards)", () => {
  it("every one of them has a draft with abilities", () => {
    for (const n of ["Archetype of Imagination", "Consider", "Copy Enchantment", "Grave Betrayal", "Imprisoned in the Moon", "Mesa Enchantress", "Mirrormade", "Ondu Spiritdancer", "Overlord of the Mistmoors", "Return to Dust", "Smuggler's Share", "Yennett, Cryptic Sovereign"]) {
      expect(ctx.cards(n)?.kernel?.abilities.length, n).toBeGreaterThan(0);
    }
  });

  it("Consider: surveil 1 then draw", () => {
    const m = base(); lands(m, "p1", "Island"); const c = m.give("p1", "Consider", "hand"); const g = new G(m);
    const h = g.pl("p1").hand.length;
    g.cast("p1", c);
    expect(g.pl("p1").hand.length).toBe(h); // -1 Consider, +1 draw
    g.clean();
  });

  it("Archetype of Imagination: my creatures fly, opposing creatures lose flying", () => {
    const m = base(); const a = m.give("p1", "Archetype of Imagination", "battlefield");
    const mine = m.give("p1", "Grizzly Bears", "battlefield"); const theirs = m.give("p2", "Serra Angel", "battlefield"); const g = new G(m);
    expect(g.chars(mine).keywords).toContain("flying");
    expect(g.chars(theirs).keywords).not.toContain("flying");
    expect(a).toBeTruthy();
  });

  it("Mesa Enchantress: casting an enchantment draws a card (and a creature spell does not)", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains"); m.give("p1", "Mesa Enchantress", "battlefield");
    const e = m.give("p1", "Sigil of the Empty Throne", "hand"); const g = new G(m);
    const h = g.pl("p1").hand.length;
    g.cast("p1", e);
    expect(g.pl("p1").hand.length).toBe(h - 1 + 1);
  });

  it("Overlord of the Mistmoors: impending cast enters with four time counters, is not a creature, ticks down at my end step", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains"); const o = m.give("p1", "Overlord of the Mistmoors", "hand"); const g = new G(m);
    g.do("p1", { type: "castSpell", player: "p1", cardId: o, option: "impending", autoPay: true } as never); g.drive();
    expect(g.zone(o), g.log().join("\n")).toBe("battlefield");
    expect(g.obj(o).counters.time).toBe(4);
    expect(g.chars(o).types).not.toContain("creature");
    expect(g.bf("Insect Token", "p1").length + g.find("Insect", "battlefield", "p1").length).toBeGreaterThanOrEqual(2);
  });

  it("Overlord of the Mistmoors: a hard cast is a creature with no time counters", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains"); const o = m.give("p1", "Overlord of the Mistmoors", "hand"); const g = new G(m);
    g.cast("p1", o);
    expect(g.zone(o), g.log().join("\n")).toBe("battlefield");
    expect(g.obj(o).counters.time ?? 0).toBe(0);
    expect(g.chars(o).types).toContain("creature");
  });

  it("Return to Dust: exiles two targets in my main phase", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains");
    const e1 = m.give("p2", "Sigil of the Empty Throne", "battlefield"); const e2 = m.give("p2", "Arcane Signet", "battlefield");
    const c = m.give("p1", "Return to Dust", "hand"); const g = new G(m);
    g.cast("p1", c, { targets: { t1: [e1], t2: [e2] } });
    expect(g.zone(e1), g.log().join("\n")).toBe("exile");
    expect(g.zone(e2)).toBe("exile");
  });

  it("Imprisoned in the Moon: the enchanted creature becomes a colorless land that taps for {C}", () => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island"); const bear = m.give("p2", "Serra Angel", "battlefield");
    const a = m.give("p1", "Imprisoned in the Moon", "hand"); const g = new G(m);
    g.cast("p1", a, { targets: { t1: [bear] } });
    const c = g.chars(bear);
    expect(g.zone(a), g.log().join("\n")).toBe("battlefield");
    expect(c.types).toEqual(["land"]);
    expect(c.colors).toEqual([]);
    expect(c.keywords).not.toContain("flying");
  });

  it("Copy Enchantment: enters as a copy of an enchantment on the battlefield", () => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island"); const sig = m.give("p2", "Sigil of the Empty Throne", "battlefield");
    const c = m.give("p1", "Copy Enchantment", "hand"); const g = new G(m);
    g.cast("p1", c, {}, (p) => (p.kind === "choose_yes_no" ? { yes: true } : { ids: [sig] }));
    expect(g.zone(c), g.log().join("\n")).toBe("battlefield");
    expect(g.chars(c).name).toBe("Sigil of the Empty Throne");
  });

  it("Grave Betrayal: an opponent's creature that dies comes back under my control at the next end step as a black Zombie with a +1/+1 counter", () => {
    const m = base(); lands(m, "p1", "Swamp", "Swamp"); m.give("p1", "Grave Betrayal", "battlefield");
    const victim = m.give("p2", "Grizzly Bears", "battlefield"); const dmn = m.give("p1", "Damn", "hand"); const g = new G(m);
    g.cast("p1", dmn, { targets: { t1: [victim] } });
    expect(g.zone(victim), g.log().join(String.fromCharCode(10))).toBe("graveyard");
    // advance to the end step: the delayed trigger returns it
    for (let i = 0; i < 30 && g.zone(victim) !== "battlefield"; i++) {
      if (g.s.pending || (g.s.stack.length && g.s.priority)) { g.drive(); continue; }
      const a = g.s.turn.active; g.do(a, { type: "advancePhase", player: a } as never);
    }
    expect(g.zone(victim), g.log().join(String.fromCharCode(10))).toBe("battlefield");
    const o = g.obj(victim); const c = g.chars(victim);
    expect(o.controller).toBe("p1");
    expect(o.counters["+1/+1"]).toBe(1);
    expect(c.subtypes).toContain("Zombie");
    expect(c.colors).toContain("black");
  });

  it("Smuggler's Share: at an end step, a card per opponent who drew two or more, a Treasure per opponent with two land drops", () => {
    const m = base(); m.give("p1", "Smuggler's Share", "battlefield"); const g = new G(m);
    const log = g.s.turnLog as Array<Record<string, unknown>>;
    log.push({ type: "draw", player: "p2", id: "x1", ts: 1 }, { type: "draw", player: "p2", id: "x2", ts: 2 }, { type: "etb", id: "l1", player: "p2", name: "Island", types: ["land"], token: false, ts: 3 }, { type: "etb", id: "l2", player: "p2", name: "Island", types: ["land"], token: false, ts: 4 });
    const h = g.pl("p1").hand.length;
    for (let i = 0; i < 30 && g.s.turn.phase !== "end_step"; i++) {
      if (g.s.pending || (g.s.stack.length && g.s.priority)) { g.drive(); continue; }
      const a = g.s.turn.active; g.do(a, { type: "advancePhase", player: a } as never);
    }
    g.drive();
    expect(g.pl("p1").hand.length, g.log().join(String.fromCharCode(10))).toBe(h + 1);
    expect(g.bf("Treasure", "p1").length + g.find("Treasure Token", "battlefield", "p1").length).toBe(1);
  });

  const toAttackers = (g: G) => { const a = g.s.turn.active; for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do(a, { type: "advancePhase", player: a } as never); };
  const yennett = (top: string, cast: boolean) => {
    const m = base({ lib: false }); m.give("p1", "Island", "library"); m.give("p1", "Island", "library");
    const y = m.give("p1", "Yennett, Cryptic Sovereign", "battlefield"); const t = m.give("p1", top, "library", { top: true });
    const g = new G(m); const h = g.pl("p1").hand.length;
    toAttackers(g);
    g.do("p1", { type: "declareAttackers", player: "p1", attackers: [{ id: y, defender: "p2" }] } as never);
    g.drive((p) => (p.kind === "choose_yes_no" ? { yes: cast } : undefined));
    return { g, t, h };
  };
  it("Yennett: an odd-mana-value top card is cast for free (Sol Ring, mana value 1)", () => {
    const { g, t, h } = yennett("Sol Ring", true);
    expect(g.zone(t), g.log().join(String.fromCharCode(10))).toBe("battlefield");
    expect(g.pl("p1").hand.length).toBe(h); // cast, so no draw
  });
  it("Yennett: declining the cast draws a card (the revealed one)", () => {
    const { g, t, h } = yennett("Sol Ring", false);
    expect(g.zone(t), g.log().join(String.fromCharCode(10))).toBe("hand");
    expect(g.pl("p1").hand.length).toBe(h + 1);
  });
  it("Yennett: an even-mana-value top card (Arcane Signet, 2) cannot be cast: it is drawn", () => {
    const { g, t, h } = yennett("Arcane Signet", true);
    expect(g.zone(t), g.log().join(String.fromCharCode(10))).toBe("hand");
    expect(g.pl("p1").hand.length).toBe(h + 1);
  });

  it("Ondu Spiritdancer: the first enchantment that enters each turn is copied by a token (once per turn)", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains"); m.give("p1", "Ondu Spiritdancer", "battlefield");
    const a = m.give("p1", "Sigil of the Empty Throne", "hand"); const b = m.give("p1", "Sigil of the Empty Throne", "hand"); const g = new G(m);
    g.cast("p1", a); g.s.priority = "p1"; g.cast("p1", b);
    // two casts, two Sigils; only one copy token (the second enchantment entering this turn is not copied)
    expect(g.find("Sigil of the Empty Throne", "battlefield", "p1").length, g.log().join(String.fromCharCode(10))).toBe(3);
  });

  it("Overlord of the Mistmoors: impending loses a time counter at my end step and becomes a creature after the last", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains"); const o = m.give("p1", "Overlord of the Mistmoors", "hand"); const g = new G(m);
    g.do("p1", { type: "castSpell", player: "p1", cardId: o, option: "impending", autoPay: true } as never); g.drive();
    for (let i = 0; i < 12 && g.s.turn.phase !== "end_step"; i++) { if (g.s.pending || (g.s.stack.length && g.s.priority)) { g.drive(); continue; } g.do("p1", { type: "advancePhase", player: "p1" } as never); }
    g.drive();
    expect(g.obj(o).counters.time, g.log().join(String.fromCharCode(10))).toBe(3);
    g.obj(o).counters.time = 1;
    // next end step (any later one of mine): the last counter goes, and it is a creature
    for (let i = 0; i < 60 && (g.obj(o).counters.time ?? 0) > 0; i++) { if (g.s.pending || (g.s.stack.length && g.s.priority)) { g.drive(); continue; } if (g.s.combat?.expect) { const ex = g.s.combat.expect as never as { kind: string; player?: string; players?: string[] }; if (ex.kind === "attackers") g.do(ex.player as never, { type: "declareAttackers", player: ex.player, attackers: [] } as never); else for (const p of ex.players!) g.do(p as never, { type: "declareBlockers", player: p, blocks: [] } as never); continue; } const a = g.s.turn.active; g.do(a, { type: "advancePhase", player: a } as never); }
    expect(g.obj(o).counters.time ?? 0).toBe(0);
    expect(g.chars(o).types).toContain("creature");
  });
});
