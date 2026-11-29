// Edric, Spymaster of Trest deck, batch 5: the cards that needed new engine work (mutate, Tishana's Tidebinder, Cryptic Command's tap-all mode, Narset's draw limit,
// Irma's "becomes a copy ... and has this ability", Malcolm's free cast of the discarded card, Siren Stormtamer's spell-or-ability target, Snakeskin Veil).
import { describe, expect, it } from "vitest";
import { G, base, lands, ids, labelPick } from "./aminatoukit";
import { ctx } from "../integration/testgame";
import { cardUnsupported } from "./support";
import type { Action } from "./types";

const NAMES = ["Irma, Part-Time Mutant", "Malcolm, Alluring Scoundrel", "Narset, Parter of Veils", "Siren Stormtamer", "Cryptic Command", "Sea-Dasher Octopus", "Snakeskin Veil", "Tishana's Tidebinder"];
const active = (m: ReturnType<typeof base>, p: string) => { m.state.turn.active = p; m.state.priority = p; };
const pass = (g: G, p: string) => g.do(p, { type: "passPriority", player: p } as Action);
const cast = (g: G, p: string, id: string, o: Record<string, unknown> = {}) => g.do(p, { type: "castSpell", player: p, cardId: id, autoPay: true, ...o } as Action);
const minPick = (p: { options: Array<{ id: string }>; min: number }) => ({ ids: p.options.slice(0, p.min).map((o) => o.id) });

describe("Edric batch 5: support", () => {
  it("every card is a supported definition", () => { for (const n of NAMES) { const def = ctx.cards(n)!; expect(def.kernel?.abilities.length, n).toBeTruthy(); expect(cardUnsupported(def).all, n).toEqual([]); } });
});

describe("Cryptic Command", () => {
  it("tap all creatures your opponents control + draw a card", () => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island", "Island");
    const b1 = m.give("p2", "Grizzly Bears", "battlefield"), b2 = m.give("p2", "Grizzly Bears", "battlefield"), mine = m.give("p1", "Grizzly Bears", "battlefield");
    const c = m.give("p1", "Cryptic Command", "hand"); const g = new G(m); const h = g.pl("p1").hand.length;
    cast(g, "p1", c, { modes: ["m3", "m4"] }); g.drive();
    expect(g.obj(b1).tapped).toBe(true); expect(g.obj(b2).tapped).toBe(true); expect(g.obj(mine).tapped).toBe(false);
    expect(g.pl("p1").hand.length).toBe(h); // -Command, +1 card
    g.clean();
  });
  it("counter target spell + bounce target permanent", () => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island", "Island"); lands(m, "p2", "Forest", "Forest");
    const bears = m.give("p2", "Grizzly Bears", "battlefield"); const spell = m.give("p2", "Grizzly Bears", "hand"); const c = m.give("p1", "Cryptic Command", "hand");
    active(m, "p2"); const g = new G(m);
    cast(g, "p2", spell); pass(g, "p2");
    cast(g, "p1", c, { modes: ["m1", "m2"], targets: { t1: [spell] } });
    g.drive(ids(bears));
    expect(g.zone(spell)).toBe("graveyard"); expect(g.zone(bears)).toBe("hand");
  });
});

describe("Tishana's Tidebinder", () => {
  it("counters a triggered ability: that creature loses all abilities while the Tidebinder stays, and has them again when it leaves", () => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    const seer = m.give("p1", "Faerie Seer", "hand"); const tb = m.give("p1", "Tishana's Tidebinder", "hand"); const snap = m.give("p1", "Snap", "hand"); const g = new G(m);
    cast(g, "p1", seer); pass(g, "p1"); pass(g, "p2"); // Faerie Seer resolves, its scry trigger goes on the stack
    expect(g.s.stack.length).toBe(1);
    const trig = g.s.stack[0].id;
    expect(g.chars(seer).keywords).toContain("flying");
    cast(g, "p1", tb); pass(g, "p1"); pass(g, "p2"); // Tidebinder resolves, its enters trigger asks for a target ability
    g.drive(ids(trig));
    expect(g.s.stack.length).toBe(0);
    expect(g.events.some((e) => (e as { type?: string }).type === "spell_countered" && (e as { ability?: boolean }).ability)).toBe(true);
    expect(g.chars(seer).keywords).not.toContain("flying");
    expect(g.chars(seer).abilities.length).toBe(0);
    cast(g, "p1", snap, { targets: { t1: [tb] } }); g.drive(); // the Tidebinder leaves
    expect(g.zone(tb)).toBe("hand");
    expect(g.chars(seer).keywords).toContain("flying");
  });
  it("an ability of a land is countered but the land keeps its abilities", () => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    const tb = m.give("p1", "Tishana's Tidebinder", "hand"); const castle = m.give("p1", "Castle Vantress", "battlefield"); const g = new G(m);
    g.do("p1", { type: "activateAbility", player: "p1", sourceId: castle, abilityId: ctx.cards("Castle Vantress")!.kernel!.abilities[2].id, autoPay: true } as Action);
    const item = g.s.stack[0].id;
    cast(g, "p1", tb); pass(g, "p1"); pass(g, "p2"); g.drive(ids(item));
    expect(g.s.stack.length).toBe(0);
    expect(g.chars(castle).abilities.length).toBeGreaterThan(0);
  });
});

describe("Sea-Dasher Octopus: mutate", () => {
  const setup = (human = false) => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island", "Island");
    const bears = m.give("p1", human ? "Irma, Part-Time Mutant" : "Grizzly Bears", "battlefield"); const oct = m.give("p1", "Sea-Dasher Octopus", "hand");
    const pong = m.give("p1", "Pongify", "hand");
    return { g: new G(m), bears, oct, pong };
  };
  const mutate = (g: G, bears: string, oct: string, how: RegExp) => { cast(g, "p1", oct, { option: "mutate" }); g.drive((p) => (p.kind === "choose_targets" ? { ids: [bears] } : labelPick(how)(p, g))); };
  it("over: the merged creature is the same permanent with the Octopus's name and P/T and the abilities of both", () => {
    const { g, bears, oct } = setup();
    const ts = g.obj(bears).timestamp;
    mutate(g, bears, oct, /over/i);
    expect(g.zone(bears)).toBe("battlefield"); expect(g.obj(bears).timestamp).toBe(ts); // not a new object
    const c = g.chars(bears);
    expect(c.name).toBe("Sea-Dasher Octopus"); expect(c.power).toBe(2); expect(c.toughness).toBe(2);
    expect(c.keywords).toContain("flash");
    expect(g.find("Sea-Dasher Octopus", "battlefield").length).toBe(0); // the spell's card is not a second permanent
    expect(g.obj(bears).mutateStack?.length).toBe(2);
    expect(g.events.some((e) => (e as { type?: string }).type === "mutated")).toBe(true);
    const lines = g.ks.stackLog("p1").groups.flatMap((x) => x.lines.map((l) => l.text)); // an honest log: it merges, it is not "now in exile"
    expect(lines.some((l) => /merges over/.test(l))).toBe(true);
    expect(lines.some((l) => /now in exile/.test(l))).toBe(false);
  });
  it("under: keeps the original's name, but has the Octopus's abilities", () => {
    const { g, bears, oct } = setup();
    mutate(g, bears, oct, /under/i);
    const c = g.chars(bears);
    expect(c.name).toBe("Grizzly Bears");
    expect(c.keywords).toContain("flash");
    expect(c.abilities.some((a) => a.kind === "triggered" && a.trigger?.event === "deals_combat_damage_to_player")).toBe(true);
  });
  it("when the merged creature dies both cards go to the graveyard", () => {
    const { g, bears, oct, pong } = setup();
    mutate(g, bears, oct, /over/i);
    cast(g, "p1", pong, { targets: { t1: [bears] } }); g.drive();
    expect(g.find("Grizzly Bears", "graveyard", "p1").length).toBe(1);
    expect(g.find("Sea-Dasher Octopus", "graveyard", "p1").length).toBe(1);
    expect(g.pl("p1").graveyard.length).toBe(3); // + Pongify
  });
  it("a Human cannot be mutated onto: the mutate option is not offered", () => {
    const { g, oct } = setup(true);
    expect(() => cast(g, "p1", oct, { option: "mutate" })).toThrow();
  });
  it("when the target is gone on resolution the Octopus resolves as a creature", () => {
    const { g, bears, oct, pong } = setup();
    cast(g, "p1", oct, { option: "mutate" }); g.do("p1", { type: "answerDecision", player: "p1", decisionId: g.s.pending!.id, choice: { ids: [bears] } } as Action);
    cast(g, "p1", pong, { targets: { t1: [bears] } }); // in response: the target dies
    g.drive();
    expect(g.zone(oct)).toBe("battlefield");
    expect(g.chars(oct).name).toBe("Sea-Dasher Octopus");
  });
});

describe("Narset, Parter of Veils", () => {
  it("an opponent can't draw more than one card each turn; you can", () => {
    const m = base(); lands(m, "p2", "Island", "Island"); m.give("p1", "Narset, Parter of Veils", "battlefield", { counters: { loyalty: 5 } });
    const b = m.give("p2", "Brainstorm", "hand"); active(m, "p2"); const g = new G(m); const h = g.pl("p2").hand.length;
    cast(g, "p2", b); g.drive(minPick as never);
    expect(g.pl("p2").hand.length).toBe(h - 1 + 1 - 1); // -Brainstorm, +1 card (not 3), the one card goes back
    const m2 = base(); lands(m2, "p1", "Island", "Island"); m2.give("p1", "Narset, Parter of Veils", "battlefield", { counters: { loyalty: 5 } }); const b2 = m2.give("p1", "Brainstorm", "hand"); const g2 = new G(m2);
    cast(g2, "p1", b2); g2.drive();
    expect(g2.pl("p1").hand.length).toBe(1 - 1 + 3 - 2);
  });
  it("-2: look at the top four, take a noncreature nonland card, the rest go to the bottom", () => {
    const m = base({ lib: false }); for (let i = 0; i < 6; i++) m.give("p1", "Swamp", "library"); m.give("p1", "Island", "library"); m.give("p1", "Island", "library"); const keep = m.give("p1", "Brainstorm", "library"); const top = m.give("p1", "Grizzly Bears", "library"); // the last card given is on top
    const n = m.give("p1", "Narset, Parter of Veils", "battlefield", { counters: { loyalty: 5 } }); const g = new G(m); void top;
    g.act("p1", n, ctx.cards("Narset, Parter of Veils")!.kernel!.abilities[1].id, {}, (p) => (p.options.some((o) => /Brainstorm/.test(o.label)) ? { ids: p.options.filter((o) => /Brainstorm/.test(o.label)).map((o) => o.id) } : undefined));
    expect(g.zone(keep)).toBe("hand");
    expect(g.pl("p1").library.length).toBe(9); // 10 - the one taken; the other three went to the bottom
    expect(g.pl("p1").library.slice(-3).every((i) => ["Grizzly Bears", "Island"].includes(g.obj(i).cardName))).toBe(true);
    g.clean();
  });
});

describe("Irma, Part-Time Mutant", () => {
  it("at the beginning of combat becomes a copy of another creature you control (keeping her name and the ability), then gets a +1/+1 counter", () => {
    const m = base(); const irma = m.give("p1", "Irma, Part-Time Mutant", "battlefield"); const sna = m.give("p1", "Siren Stormtamer", "battlefield"); const g = new G(m);
    const a = g.s.turn.active; for (let i = 0; i < 3 && g.s.turn.phase !== "beginning_of_combat"; i++) g.do(a, { type: "advancePhase", player: a } as Action);
    g.drive(ids(sna));
    const c = g.chars(irma);
    expect(c.name).toBe("Irma, Part-Time Mutant");
    expect(c.keywords).toContain("flying");
    expect(g.obj(irma).counters["+1/+1"]).toBe(1);
    expect(c.power).toBe(2); // Stormtamer 1/1 + counter
    expect(c.abilities.some((x) => x.kind === "triggered" && x.trigger?.event === "begin_step")).toBe(true); // still has "this ability"
    expect(c.abilities.some((x) => x.kind === "activated")).toBe(true); // Stormtamer's ability
  });
});

describe("Malcolm, Alluring Scoundrel", () => {
  const hit = (chorus: number) => {
    const m = base(); const mal = m.give("p1", "Malcolm, Alluring Scoundrel", "battlefield", { counters: { chorus }, fresh: false }); m.give("p1", "Grizzly Bears", "hand"); const g = new G(m);
    const a = "p1"; for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do(a, { type: "advancePhase", player: a } as Action);
    g.do(a, { type: "declareAttackers", player: a, attackers: [{ id: mal, defender: "p2" }] } as Action);
    const discardBears = (p: { kind: string; options: Array<{ id: string; label: string }> }) => (p.kind === "choose_cards" ? { ids: p.options.filter((o) => /Grizzly/.test(o.label)).slice(0, 1).map((o) => o.id) } : undefined);
    for (let i = 0; i < 12 && g.s.turn.phase !== "end_of_combat" && g.s.turn.phase !== "postcombat_main"; i++) {
      const ex = g.s.combat?.expect as { kind: string; players?: string[] } | null | undefined;
      if (g.s.pending || (g.s.stack.length && g.s.priority)) g.drive(discardBears as never);
      else if (ex?.kind === "blockers") for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action);
      else g.do(a, { type: "advancePhase", player: a } as Action);
    }
    g.drive(discardBears as never);
    return { g, mal };
  };
  it("with four or more chorus counters (after the new one) the discarded card is cast for free", () => {
    const { g, mal } = hit(3);
    expect(g.obj(mal).counters.chorus).toBe(4);
    expect(g.bf("Grizzly Bears", "p1").length).toBe(1);
  });
  it("with fewer than four the discarded card just stays in the graveyard", () => {
    const { g, mal } = hit(0);
    expect(g.obj(mal).counters.chorus).toBe(1);
    expect(g.bf("Grizzly Bears", "p1").length).toBe(0);
    expect(g.find("Grizzly Bears", "graveyard", "p1").length).toBe(1);
  });
});

describe("Siren Stormtamer", () => {
  it("{U}, sacrifice: counters a spell that targets you or a creature you control", () => {
    const m = base(); lands(m, "p1", "Island", "Island"); lands(m, "p2", "Island", "Island");
    const st = m.give("p1", "Siren Stormtamer", "battlefield"); const bears = m.give("p1", "Grizzly Bears", "battlefield"); const pong = m.give("p2", "Pongify", "hand");
    active(m, "p2"); const g = new G(m);
    cast(g, "p2", pong, { targets: { t1: [bears] } }); pass(g, "p2");
    g.do("p1", { type: "activateAbility", player: "p1", sourceId: st, abilityId: ctx.cards("Siren Stormtamer")!.kernel!.abilities[1].id, autoPay: true, targets: { t1: [pong] } } as Action);
    g.drive();
    expect(g.zone(pong)).toBe("graveyard"); expect(g.zone(bears)).toBe("battlefield"); expect(g.zone(st)).toBe("graveyard");
  });
  it("a spell that does not target you or your creatures is not a legal target", () => {
    const m = base(); lands(m, "p1", "Island", "Island"); lands(m, "p2", "Island", "Island");
    const st = m.give("p1", "Siren Stormtamer", "battlefield"); m.give("p1", "Grizzly Bears", "battlefield"); const theirs = m.give("p2", "Grizzly Bears", "battlefield"); const pong = m.give("p2", "Pongify", "hand");
    active(m, "p2"); const g = new G(m);
    cast(g, "p2", pong, { targets: { t1: [theirs] } }); pass(g, "p2");
    expect(() => g.do("p1", { type: "activateAbility", player: "p1", sourceId: st, abilityId: ctx.cards("Siren Stormtamer")!.kernel!.abilities[1].id, autoPay: true, targets: { t1: [pong] } } as Action)).toThrow();
  });
});

describe("Snakeskin Veil", () => {
  it("puts a +1/+1 counter on the creature and gives it hexproof until end of turn", () => {
    const m = base(); lands(m, "p1", "Forest"); const bears = m.give("p1", "Grizzly Bears", "battlefield"); const v = m.give("p1", "Snakeskin Veil", "hand"); const g = new G(m);
    cast(g, "p1", v, { targets: { t1: [bears] } }); g.drive();
    expect(g.obj(bears).counters["+1/+1"]).toBe(1);
    expect(g.chars(bears).keywords).toContain("hexproof"); expect(g.chars(bears).power).toBe(3);
    g.clean();
  });
});
