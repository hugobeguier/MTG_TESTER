// Sigarda, Host of Herons deck, batch 3 (spells and permanents): auras that rewrite a permanent, enchant-land mana auras, tutors, O-Ring,
// Winds of Rath, Sage's Reverie, Teferi's Protection, Sterling Grove, Sylvan Library. Played through the real engine (KernelSession).
import { describe, expect, it } from "vitest";
import { G, base, lands, labelPick, ids, toUpkeep, type Answerer } from "./aminatoukit";
import { ctx } from "../integration/testgame";
import { cardUnsupported } from "./support";
import type { Action } from "./types";

const NAMES = ["Darksteel Mutation", "Song of the Dryads", "Oblivion Ring", "Open the Armory", "Sage's Reverie", "Winds of Rath", "Three Dreams", "Teferi's Protection",
  "Enchantress's Presence", "Enlightened Tutor", "Idyllic Tutor", "Sylvan Library", "Sterling Grove", "Utopia Sprawl", "Wild Growth", "Fertile Ground", "Overgrowth"];
const pool = (g: G, p = "p1") => g.pl(p).manaPool as unknown as Record<string, number>;
const total = (g: G, p = "p1") => Object.values(pool(g, p)).reduce((a, b) => a + b, 0);
const tapMana = (g: G, id: string, p = "p1") => g.do(p, { type: "activateAbility", player: p, sourceId: id, abilityId: g.chars(id).abilities.find((a) => a.kind === "mana")!.id } as never);
const cast = (g: G, p: string, id: string, target?: string, answer?: Answerer) => g.cast(p, id, target ? ({ targets: { t1: [target] } } as never) : {}, answer);

describe("batch 3: every card is supported", () => {
  for (const n of NAMES) it(n, () => {
    const def = ctx.cards(n)!;
    expect(def.kernel?.abilities.length, n).toBeGreaterThan(0);
    expect(cardUnsupported(def).all, n).toEqual([]);
  });
});

describe("enchant-land mana auras", () => {
  const forestWith = (aura: string, extraLands: string[] = ["Forest", "Forest", "Forest"]) => {
    const m = base(); lands(m, "p1", ...extraLands); const f = m.give("p1", "Forest", "battlefield", { fresh: false }); const a = m.give("p1", aura, "hand");
    return { m, f, a };
  };
  it("Wild Growth: the enchanted land adds an additional {G}", () => {
    const { m, f, a } = forestWith("Wild Growth"); const g = new G(m);
    cast(g, "p1", a, f);
    expect(g.obj(a).attachedTo).toBe(f);
    const before = total(g);
    tapMana(g, f); g.drive();
    expect(total(g) - before).toBe(2); // G + additional G
    expect(pool(g).G).toBeGreaterThanOrEqual(2);
    g.clean();
  });
  it("Overgrowth: the enchanted land adds an additional {G}{G}", () => {
    const { m, f, a } = forestWith("Overgrowth"); const g = new G(m);
    cast(g, "p1", a, f);
    const before = total(g);
    tapMana(g, f); g.drive();
    expect(total(g) - before).toBe(3);
    g.clean();
  });
  it("Fertile Ground: an additional mana of any color (the controller picks)", () => {
    const { m, f, a } = forestWith("Fertile Ground"); const g = new G(m);
    cast(g, "p1", a, f);
    const before = total(g);
    tapMana(g, f); g.drive((p) => (p.options.some((o) => /blue/i.test(o.label + o.id)) ? { ids: [p.options.find((o) => /blue/i.test(o.label + o.id) || o.id === "U")!.id] } : undefined));
    expect(total(g) - before).toBe(2);
    g.clean();
  });
  it("Utopia Sprawl: only a Forest can be enchanted, and it adds the chosen color", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest"); const f = m.give("p1", "Forest", "battlefield", { fresh: false }); const isl = m.give("p1", "Island", "battlefield");
    const a = m.give("p1", "Utopia Sprawl", "hand"); const g = new G(m);
    expect(() => cast(g, "p1", a, isl)).toThrow();
    cast(g, "p1", a, f, labelPick(/red/i));
    expect(g.obj(a).attachedTo).toBe(f);
    expect(g.obj(a).chosen?.color).toBe("R");
    tapMana(g, f); g.drive();
    expect(pool(g).G).toBe(1);
    expect(pool(g).R).toBe(1);
    g.clean();
  });
  it("Wild Growth does nothing when the land is not tapped for mana by that aura (an unenchanted land adds one)", () => {
    const { m, f } = forestWith("Wild Growth"); const g = new G(m);
    tapMana(g, f); g.drive();
    expect(total(g)).toBe(1);
  });
});

describe("Aura-based rewriters", () => {
  it("Darksteel Mutation: an Insect artifact creature 0/1 with indestructible and no other abilities", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains"); const bear = m.give("p1", "Serra Angel", "battlefield"); const a = m.give("p1", "Darksteel Mutation", "hand"); const g = new G(m);
    cast(g, "p1", a, bear);
    const c = g.chars(bear);
    expect(c.types.sort()).toEqual(["artifact", "creature"]);
    expect(c.subtypes).toEqual(["Insect"]);
    expect([c.power, c.toughness]).toEqual([0, 1]);
    expect(c.keywords).toContain("indestructible");
    expect(c.keywords).not.toContain("flying");
    expect(c.keywords).not.toContain("vigilance");
    g.clean();
  });
  it("Song of the Dryads: a colorless Forest land (no longer a creature, taps for {G})", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); const bear = m.give("p1", "Serra Angel", "battlefield", { fresh: false }); const a = m.give("p1", "Song of the Dryads", "hand"); const g = new G(m);
    cast(g, "p1", a, bear);
    const c = g.chars(bear);
    expect(c.types).toEqual(["land"]);
    expect(c.subtypes).toContain("Forest");
    expect(c.colors).toEqual([]);
    expect(c.keywords).not.toContain("flying");
    tapMana(g, bear); g.drive();
    expect(pool(g).G).toBe(1);
    g.clean();
  });
  it("Song of the Dryads can enchant any permanent (an opponent's artifact)", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); const ring = m.give("p2", "Sol Ring", "battlefield"); const a = m.give("p1", "Song of the Dryads", "hand"); const g = new G(m);
    cast(g, "p1", a, ring);
    expect(g.chars(ring).types).toEqual(["land"]);
    g.clean();
  });
});

describe("Oblivion Ring", () => {
  it("exiles another nonland permanent", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains"); const t = m.give("p2", "Sol Ring", "battlefield"); const o = m.give("p1", "Oblivion Ring", "hand"); const g = new G(m);
    g.cast("p1", o, {}, ids(t));
    expect(g.zone(t), g.log().join(" | ")).toBe("exile");
  });
  it("cannot exile a land", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains"); const land = m.give("p2", "Forest", "battlefield"); const o = m.give("p1", "Oblivion Ring", "hand"); const g = new G(m);
    g.cast("p1", o);
    expect(g.zone(land)).toBe("battlefield");
  });
  it("returns the exiled card when the O-Ring is destroyed", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains"); const t = m.give("p2", "Sol Ring", "battlefield"); const o = m.give("p1", "Oblivion Ring", "hand");
    const kill = m.give("p2", "Beast Within", "hand"); lands(m, "p2", "Forest", "Forest", "Forest"); const g = new G(m);
    g.cast("p1", o, {}, ids(t));
    expect(g.zone(t)).toBe("exile");
    const ring = g.bf("Oblivion Ring", "p1")[0];
    g.s.turn.active = "p2"; g.s.priority = "p2";
    g.cast("p2", kill, { targets: { t1: [ring] } } as never);
    expect(g.zone(ring)).toBe("graveyard");
    expect(g.zone(t)).toBe("battlefield");
    expect(g.obj(t).controller).toBe("p2");
  });
});

describe("tutors", () => {
  const libWith = (m: ReturnType<typeof base>, ...names: string[]) => names.map((n) => m.give("p1", n, "library"));
  it("Open the Armory finds an Aura or an Equipment, not an enchantment that is no Aura", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains"); const [rancor, sword, sg] = libWith(m, "Rancor", "Skullclamp", "Sterling Grove"); const a = m.give("p1", "Open the Armory", "hand"); const g = new G(m);
    let offered: string[] = [];
    g.cast("p1", a, {}, (p) => { offered = p.options.map((o) => o.id); return { ids: [sword] }; });
    expect(offered).toContain(rancor); expect(offered).toContain(sword); expect(offered).not.toContain(sg);
    expect(g.zone(sword)).toBe("hand");
  });
  it("Idyllic Tutor: an enchantment card to the hand", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains"); const [sg, sol, wg] = libWith(m, "Sterling Grove", "Sol Ring", "Wild Growth"); const a = m.give("p1", "Idyllic Tutor", "hand"); const g = new G(m);
    let offered: string[] = [];
    g.cast("p1", a, {}, (p) => { offered = p.options.map((o) => o.id); return { ids: [sg] }; });
    expect(offered.sort()).toEqual([sg, wg].sort()); expect(offered).not.toContain(sol);
    expect(g.zone(sg)).toBe("hand");
  });
  it("Enlightened Tutor: an artifact or enchantment goes on TOP of the library (not the hand), instant speed", () => {
    const m = base(); lands(m, "p1", "Plains"); const [sol] = libWith(m, "Sol Ring"); const a = m.give("p1", "Enlightened Tutor", "hand"); const g = new G(m);
    g.cast("p1", a, {}, ids(sol));
    expect(g.zone(sol)).toBe("library");
    expect(g.pl("p1").library[0]).toBe(sol);
  });
  it("Three Dreams: up to three Auras with different names", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains");
    const [r1, r2, w1, u1] = libWith(m, "Rancor", "Rancor", "Wild Growth", "Utopia Sprawl"); const a = m.give("p1", "Three Dreams", "hand"); const g = new G(m);
    const seen: string[][] = [];
    g.cast("p1", a, {}, (p) => { seen.push(p.options.map((o) => o.id)); return { ids: [seen.length === 1 ? r1 : seen.length === 2 ? w1 : u1] }; });
    expect(seen.length).toBeGreaterThanOrEqual(3);
    expect(seen[1]).not.toContain(r2); // a second Rancor is not offered once one was picked
    expect([r1, w1, u1].every((x) => g.zone(x) === "hand")).toBe(true);
  });
  it("Sterling Grove: other enchantments you control have shroud; sacrifice to tutor an enchantment to the top", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); const sg = m.give("p1", "Sterling Grove", "battlefield", { fresh: false }); const wg = m.give("p1", "Wild Growth", "battlefield");
    const [tgt] = libWith(m, "Rancor"); const g = new G(m);
    expect(g.chars(wg).keywords).toContain("shroud");
    expect(g.chars(sg).keywords).not.toContain("shroud");
    const ab = ctx.cards("Sterling Grove")!.kernel!.abilities.find((a) => a.kind === "activated")!.id;
    g.act("p1", sg, ab, {}, ids(tgt));
    expect(g.zone(sg)).toBe("graveyard");
    expect(g.pl("p1").library[0]).toBe(tgt);
  });
});

describe("Enchantress's Presence / Winds of Rath / Sage's Reverie", () => {
  it("Enchantress's Presence: casting an enchantment draws, a non-enchantment does not", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); m.give("p1", "Enchantress's Presence", "battlefield"); const e = m.give("p1", "Wild Growth", "hand"); const f = m.give("p1", "Forest", "battlefield", { fresh: false });
    const s = m.give("p1", "Sol Ring", "hand"); const g = new G(m);
    const h = g.pl("p1").hand.length;
    cast(g, "p1", e, f);
    expect(g.pl("p1").hand.length).toBe(h - 1 + 1);
    const h2 = g.pl("p1").hand.length;
    g.cast("p1", s);
    expect(g.pl("p1").hand.length).toBe(h2 - 1);
  });
  it("Winds of Rath: enchanted creatures live, plain ones die (any controller's Aura counts)", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains", "Forest");
    const mine = m.give("p1", "Grizzly Bears", "battlefield"); const enchanted = m.give("p2", "Grizzly Bears", "battlefield"); const plain = m.give("p2", "Serra Angel", "battlefield");
    const aura = m.give("p1", "Rancor", "hand"); lands(m, "p1", "Forest"); const w = m.give("p1", "Winds of Rath", "hand"); const g = new G(m);
    cast(g, "p1", aura, enchanted); // an Aura attached to the opponent's creature
    g.cast("p1", w);
    expect(g.zone(enchanted)).toBe("battlefield");
    expect(g.zone(mine)).toBe("graveyard");
    expect(g.zone(plain)).toBe("graveyard");
    g.clean();
  });
  it("Sage's Reverie: draws and pumps once per Aura you control that is attached to a creature", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains", "Forest");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); const other = m.give("p1", "Grizzly Bears", "battlefield"); const r = m.give("p1", "Rancor", "hand"); const s = m.give("p1", "Sage's Reverie", "hand");
    const loose = m.give("p1", "Wild Growth", "battlefield"); void loose; const g = new G(m);
    cast(g, "p1", r, other); // Rancor on the other bear
    const h = g.pl("p1").hand.length;
    cast(g, "p1", s, bear);
    // auras attached to creatures: Rancor (on `other`) and Sage's Reverie itself = 2 ; Wild Growth is not attached to a creature
    expect(g.pl("p1").hand.length).toBe(h - 1 + 2);
    expect(g.chars(bear).power).toBe(2 + 2);
    g.clean();
  });
});

describe("Teferi's Protection", () => {
  it("permanents phase out, you gain protection from everything, the spell is exiled; all of it ends at your next turn", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains"); const bear = m.give("p1", "Grizzly Bears", "battlefield"); const t = m.give("p1", "Teferi's Protection", "hand");
    const bolt = m.give("p2", "Lightning Bolt", "hand"); lands(m, "p2", "Mountain", "Mountain"); const g = new G(m);
    const life = g.pl("p1").life;
    g.cast("p1", t);
    expect(g.zone(t)).toBe("exile");
    expect(g.s.battlefield).not.toContain(bear); // phased out
    expect(g.s.phased?.some((p) => p.id === bear)).toBe(true);
    expect(g.s.battlefield.some((id) => g.obj(id).controller === "p1" && g.obj(id).cardName === "Plains")).toBe(false); // lands too
    g.s.turn.active = "p2"; g.s.priority = "p2";
    expect(() => g.cast("p2", bolt, { targets: { t1: ["p1"] } } as never)).toThrow(); // protection from everything: illegal target
    expect(g.pl("p1").life).toBe(life);
    // next turn of p1: everything phases back in and the protection is gone
    toUpkeep(g, "p1");
    expect(g.s.battlefield).toContain(bear);
    expect(g.s.phased?.length ?? 0).toBe(0);
    g.s.turn.active = "p2"; g.s.priority = "p2";
    g.cast("p2", bolt, { targets: { t1: ["p1"] } } as never);
    expect(g.pl("p1").life).toBe(life - 3);
  });
});

describe("Sylvan Library", () => {
  const setup = () => {
    const m = base({ phase: "upkeep" }); m.give("p1", "Sylvan Library", "battlefield", { fresh: false });
    const old = m.give("p1", "Plains", "hand");
    for (let i = 0; i < 6; i++) m.give("p1", i % 2 ? "Forest" : "Island", "library");
    return { m, old };
  };
  const toDraw = (g: G, answer?: Answerer) => { toUpkeep(g, "p1", (p) => (p.kind === "choose_yes_no" ? { yes: false } : undefined)); /* turn 1 (no draw) and the opponent's turn pass; Sylvan is declined there */ g.do("p1", { type: "advancePhase", player: "p1" } as Action); g.drive(answer); };
  it("draw two more; of the three cards drawn this turn pick two: pay 4 life for one, put the other on top", () => {
    const { m, old } = setup(); const g = new G(m);
    const h0 = g.pl("p1").hand.length, life = g.pl("p1").life;
    let offered: string[] = [], pays = 0, putBack = "";
    toDraw(g, (p) => {
      if (p.kind === "choose_cards") { offered = p.options.map((o) => o.id); putBack = offered[1]; return { ids: [offered[0], offered[1]] }; }
      if (p.kind === "choose_yes_no") return { yes: true }; // may draw two additional cards
      if (p.kind === "pay_unless") { pays++; return { yes: pays === 1 }; } // pay 4 life for the first card, put the second back
      return undefined;
    });
    expect(offered.length).toBe(3); // two extra + the normal draw, not the Plains that was already in hand
    expect(offered).not.toContain(old);
    expect(g.pl("p1").life).toBe(life - 4);
    expect(g.pl("p1").hand.length).toBe(h0 + 3 - 1);
    expect(g.zone(putBack)).toBe("library");
    expect(g.pl("p1").library[0]).toBe(putBack);
  });
  it("declining the extra draw leaves a normal draw and no life loss", () => {
    const { m } = setup(); const g = new G(m);
    const h0 = g.pl("p1").hand.length, life = g.pl("p1").life;
    toDraw(g, (p) => (p.kind === "choose_yes_no" ? { yes: false } : undefined));
    expect(g.pl("p1").hand.length).toBe(h0 + 1);
    expect(g.pl("p1").life).toBe(life);
  });
});
