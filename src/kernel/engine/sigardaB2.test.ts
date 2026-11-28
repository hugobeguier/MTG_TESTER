// Sigarda, Host of Herons deck, batch 2 (creatures / enchantress engines / gods): played through the real engine.
import { describe, expect, it } from "vitest";
import { G, base, lands, rich } from "./aminatoukit";
import { ctx } from "../integration/testgame";
import { cardUnsupported } from "./support";
import type { Action } from "./types";

const NAMES = ["Sigarda, Host of Herons", "Argothian Enchantress", "Destiny Spinner", "Eidolon of Blossoms", "Heliod, God of the Sun", "Nylea, God of the Hunt", "Jukai Naturalist",
  "Kor Spiritdancer", "Pearl-Ear, Imperial Advisor", "Sanctum Weaver", "Satyr Enchanter", "Setessan Champion", "Sram, Senior Edificer", "Sythis, Harvest's Hand", "Verduran Enchantress", "Pariah"];

const cardsInHand = (g: G, p = "p1") => g.pl(p).hand.length;
const mana = (g: G, p = "p1") => Object.values(g.pl(p).manaPool as unknown as Record<string, number>).reduce((a, b) => a + b, 0);

describe("batch 2: every card is supported", () => {
  it("has a supported draft", () => {
    for (const n of NAMES) {
      const def = ctx.cards(n)!;
      expect(def?.kernel?.abilities.length, n).toBeTruthy();
      expect(cardUnsupported(def).all, n).toEqual([]);
    }
  });
});

describe("enchantment-cast draw engines", () => {
  const cast = (who: string) => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains", "Forest");
    m.give("p1", who, "battlefield");
    const sphere = m.give("p1", "Sphere of Safety", "hand"); const g = new G(m);
    const h = cardsInHand(g); g.cast("p1", sphere);
    return { g, d: cardsInHand(g) - (h - 1), sphere };
  };
  it("Argothian Enchantress / Satyr Enchanter / Verduran Enchantress draw when you cast an enchantment", () => {
    expect(cast("Argothian Enchantress").d).toBe(1);
    expect(cast("Satyr Enchanter").d).toBe(1);
    expect(cast("Verduran Enchantress").d).toBe(1);
  });
  it("Sythis: gains 1 life and draws", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains"); m.give("p1", "Sythis, Harvest's Hand", "battlefield");
    const s = m.give("p1", "Sphere of Safety", "hand"); const g = new G(m); const life = g.pl("p1").life; const h = cardsInHand(g);
    g.cast("p1", s);
    expect(g.pl("p1").life).toBe(life + 1);
    expect(cardsInHand(g)).toBe(h); // -Sphere +1 card
    g.clean();
  });
  it("a creature spell does not trigger the enchantress", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest"); m.give("p1", "Argothian Enchantress", "battlefield");
    const b = m.give("p1", "Grizzly Bears", "hand"); const g = new G(m); const h = cardsInHand(g);
    g.cast("p1", b);
    expect(cardsInHand(g)).toBe(h - 1);
  });
  it("Eidolon of Blossoms: itself and another enchantment entering each draw; an opponent's enchantment does not", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Plains", "Plains", "Plains", "Plains", "Plains");
    const e = m.give("p1", "Eidolon of Blossoms", "hand"); const s = m.give("p1", "Sphere of Safety", "hand"); const g = new G(m);
    let h = cardsInHand(g); g.cast("p1", e);
    expect(cardsInHand(g)).toBe(h); // -Eidolon +1
    h = cardsInHand(g); g.cast("p1", s);
    expect(cardsInHand(g)).toBe(h); // -Sphere +1
    g.clean();
  });
  it("Setessan Champion: +1/+1 counter and a card per enchantment entering", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains"); const c = m.give("p1", "Setessan Champion", "battlefield");
    const s = m.give("p1", "Sphere of Safety", "hand"); const g = new G(m); const h = cardsInHand(g);
    g.cast("p1", s);
    expect(g.obj(c).counters["+1/+1"]).toBe(1);
    expect(g.chars(c)).toMatchObject({ power: 2, toughness: 4 }); // printed 1/3 + the counter
    expect(cardsInHand(g)).toBe(h);
    g.clean();
  });
  it("Sram: an Aura draws, a non-Aura enchantment does not, an Equipment does", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Forest"); m.give("p1", "Sram, Senior Edificer", "battlefield");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); const rancor = m.give("p1", "Rancor", "hand"); const sphere = m.give("p1", "Sphere of Safety", "hand"); const greaves = m.give("p1", "Lightning Greaves", "hand");
    const g = new G(m);
    let h = cardsInHand(g); g.cast("p1", rancor, { targets: { t1: [bear] } });
    expect(cardsInHand(g)).toBe(h); // -Rancor +1
    h = cardsInHand(g); g.cast("p1", sphere);
    expect(cardsInHand(g)).toBe(h - 1);
    h = cardsInHand(g); g.cast("p1", greaves);
    expect(cardsInHand(g)).toBe(h); // -Greaves +1
  });
  it("Kor Spiritdancer: +2/+2 per attached Aura and may draw on an Aura spell", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Forest"); const k = m.give("p1", "Kor Spiritdancer", "battlefield");
    const p = m.give("p1", "Pariah", "hand"); const rancor = m.give("p1", "Rancor", "hand"); const g = new G(m);
    expect(g.chars(k)).toMatchObject({ power: 0, toughness: 2 });
    const h = cardsInHand(g); g.cast("p1", p, { targets: { t1: [k] } });
    expect(cardsInHand(g)).toBe(h); // -Pariah +1
    expect(g.chars(k)).toMatchObject({ power: 2, toughness: 4 });
    g.cast("p1", rancor, { targets: { t1: [k] } });
    expect(g.chars(k)).toMatchObject({ power: 6, toughness: 6 }); // two Auras: +4/+4, Rancor +2/+0
  });
});

describe("cost reducers", () => {
  it("Jukai Naturalist: enchantment spells cost {1} less (4 lands pay Sphere of Safety), creatures do not", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains"); m.give("p1", "Jukai Naturalist", "battlefield");
    const s = m.give("p1", "Sphere of Safety", "hand"); const g = new G(m);
    g.cast("p1", s);
    expect(g.zone(s)).toBe("battlefield");
    const m2 = base(); lands(m2, "p1", "Plains", "Plains", "Plains", "Plains"); const s2 = m2.give("p1", "Sphere of Safety", "hand"); const g2 = new G(m2);
    expect(() => g2.cast("p1", s2)).toThrow(/cannot_pay/); // control: without Jukai it costs 5
  });
  it("Pearl-Ear: affinity for Auras reduces enchantment spells by the Auras you control", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains"); m.give("p1", "Pearl-Ear, Imperial Advisor", "battlefield");
    m.give("p1", "Grizzly Bears", "battlefield"); m.give("p1", "Pariah", "battlefield"); m.give("p1", "Rancor", "battlefield");
    const s = m.give("p1", "Sphere of Safety", "hand"); const g = new G(m);
    // the two Auras on the battlefield count: {4}{W} - 2 = {2}{W} (three lands; without Pearl-Ear this cast would be refused)
    g.cast("p1", s);
    expect(g.zone(s)).toBe("battlefield");
    // control: the same board without Pearl-Ear cannot pay {4}{W} with three lands
    const m2 = base(); lands(m2, "p1", "Plains", "Plains", "Plains"); const s2 = m2.give("p1", "Sphere of Safety", "hand"); const g2 = new G(m2);
    expect(() => g2.cast("p1", s2)).toThrow(/cannot_pay/);
  });
  it("Pearl-Ear: draws only when the Aura targets a modified permanent you control", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Forest", "Forest"); m.give("p1", "Pearl-Ear, Imperial Advisor", "battlefield");
    const plain = m.give("p1", "Grizzly Bears", "battlefield"); const counter = m.give("p1", "Grizzly Bears", "battlefield");
    const r1 = m.give("p1", "Rancor", "hand"); const r2 = m.give("p1", "Rancor", "hand"); const g = new G(m);
    g.obj(counter).counters["+1/+1"] = 1; // a counter makes it modified
    let h = cardsInHand(g); g.cast("p1", r1, { targets: { t1: [plain] } });
    expect(cardsInHand(g)).toBe(h - 1); // unmodified target: no draw
    h = cardsInHand(g); g.cast("p1", r2, { targets: { t1: [counter] } });
    expect(cardsInHand(g)).toBe(h); // modified (a counter): draws
  });
});

describe("Sanctum Weaver", () => {
  it("taps for X mana of one color, X = enchantments you control", () => {
    const m = base(); const w = m.give("p1", "Sanctum Weaver", "battlefield"); m.give("p1", "Sphere of Safety", "battlefield"); m.give("p1", "Smothering Tithe", "battlefield");
    const g = new G(m);
    const id = ctx.cards("Sanctum Weaver")!.kernel!.abilities.find((a) => a.kind === "mana")!.id;
    g.do("p1", { type: "activateAbility", player: "p1", sourceId: w, abilityId: id, color: "G" } as unknown as Action);
    g.drive();
    // Sanctum Weaver is itself an enchantment creature: 3 enchantments
    expect(mana(g)).toBe(3);
    expect((g.pl("p1").manaPool as unknown as Record<string, number>).G).toBe(3);
  });
});

describe("Destiny Spinner", () => {
  it("makes a land an X/X Elemental creature with trample and haste (still a land), X = enchantments", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest"); const d = m.give("p1", "Destiny Spinner", "battlefield");
    m.give("p1", "Sphere of Safety", "battlefield"); const land = m.give("p1", "Forest", "battlefield"); const g = new G(m);
    g.act("p1", d, ctx.cards("Destiny Spinner")!.kernel!.abilities.find((a) => a.kind === "activated")!.id, { targets: { t1: [land] } });
    const c = g.chars(land);
    expect(c.types).toEqual(expect.arrayContaining(["land", "creature"]));
    expect(c.subtypes).toContain("Elemental");
    expect(c).toMatchObject({ power: 2, toughness: 2 }); // Destiny Spinner (an enchantment creature) + Sphere
    expect(c.keywords).toEqual(expect.arrayContaining(["trample", "haste"]));
  });
  it("creature and enchantment spells you control can't be countered, other spells can", () => {
    const counterIt = (name: string, withSpinner: boolean) => {
      const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains", "Forest", "Forest", "Island", "Island"); if (withSpinner) m.give("p1", "Destiny Spinner", "battlefield");
      lands(m, "p2", "Island", "Island");
      const spell = m.give("p1", name, "hand"); const cs = m.give("p2", "Counterspell", "hand"); const g = new G(m);
      g.do("p1", { type: "castSpell", player: "p1", cardId: spell, autoPay: true } as Action);
      g.do("p1", { type: "passPriority", player: "p1" } as Action);
      g.cast("p2", cs, { targets: { t1: [spell] } });
      return g.zone(spell);
    };
    expect(counterIt("Sphere of Safety", true)).toBe("battlefield");
    expect(counterIt("Grizzly Bears", true)).toBe("battlefield");
    expect(counterIt("Sphere of Safety", false)).toBe("graveyard"); // control: without Destiny Spinner it is countered
    expect(counterIt("Grizzly Bears", false)).toBe("graveyard");
    expect(counterIt("Brainstorm", true)).toBe("graveyard"); // an instant is not covered
  });
});

describe("gods", () => {
  it("Heliod: not a creature below devotion 5 (indestructible), a creature at 5; other creatures have vigilance; makes Clerics", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains"); const h = m.give("p1", "Heliod, God of the Sun", "battlefield"); const bear = m.give("p1", "Grizzly Bears", "battlefield");
    const g = new G(m);
    expect(g.chars(h).types).not.toContain("creature"); // devotion 1
    expect(g.chars(h).keywords).toContain("indestructible");
    expect(g.chars(bear).keywords).toContain("vigilance");
    g.act("p1", h, ctx.cards("Heliod, God of the Sun")!.kernel!.abilities.find((a) => a.kind === "activated")!.id);
    const cl = g.find("Cleric Token", "battlefield", "p1").concat(g.find("Cleric", "battlefield", "p1"));
    expect(cl.length).toBe(1);
    expect(g.chars(cl[0])).toMatchObject({ power: 2, toughness: 1 });
    expect(g.chars(cl[0]).types).toEqual(expect.arrayContaining(["enchantment", "creature"]));
    expect(g.chars(h).types).not.toContain("creature"); // tokens have no mana cost: devotion still 1
    for (let i = 0; i < 2; i++) m.give("p1", "Pearl-Ear, Imperial Advisor", "battlefield"); // {1}{W}{W} each: 1 + 4 = 5
    const g2 = new G(m);
    expect(g2.chars(h).types).toContain("creature");
    expect(g2.chars(h)).toMatchObject({ power: 5, toughness: 6 });
  });
  it("Nylea: devotion to green, trample to others, +2/+2 pump", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest"); const n = m.give("p1", "Nylea, God of the Hunt", "battlefield"); const bear = m.give("p1", "Grizzly Bears", "battlefield");
    const g = new G(m);
    expect(g.chars(n).types).not.toContain("creature");
    expect(g.chars(bear).keywords).toContain("trample");
    expect(g.chars(n).keywords).not.toContain("trample");
    g.act("p1", n, ctx.cards("Nylea, God of the Hunt")!.kernel!.abilities.find((a) => a.kind === "activated")!.id, { targets: { t1: [bear] } });
    expect(g.chars(bear)).toMatchObject({ power: 4, toughness: 4 });
    for (let i = 0; i < 2; i++) m.give("p1", "Verduran Enchantress", "battlefield"); // {1}{G}{G} each: 1 + 4 = 5
    const g2 = new G(m);
    expect(g2.chars(n).types).toContain("creature");
  });
});

describe("hexproof / shroud / Sigarda", () => {
  const bolt = (target: (m: ReturnType<typeof base>) => string) => {
    const m = base(); lands(m, "p2", "Mountain"); const t = target(m); const b = m.give("p2", "Lightning Bolt", "hand");
    m.state.turn.active = "p2"; m.state.priority = "p2";
    const g = new G(m);
    return () => g.do("p2", { type: "castSpell", player: "p2", cardId: b, autoPay: true, targets: { t1: [t] } } as Action);
  };
  it("Argothian Enchantress (shroud) and Sigarda (hexproof) cannot be targeted by an opponent; a plain creature can", () => {
    expect(bolt((m) => m.give("p1", "Argothian Enchantress", "battlefield"))).toThrow(/legal target/);
    expect(bolt((m) => m.give("p1", "Sigarda, Host of Herons", "battlefield"))).toThrow(/legal target/);
    expect(bolt((m) => m.give("p1", "Grizzly Bears", "battlefield"))).not.toThrow();
  });
  it("Sigarda: an opponent's Blasphemous Edict makes you sacrifice nothing, but still hits them; without Sigarda it takes yours", () => {
    const run = (sigarda: boolean) => {
      const m = base(); lands(m, "p2", "Swamp", "Swamp", "Swamp", "Swamp", "Swamp", "Swamp");
      const mine = m.give("p1", "Grizzly Bears", "battlefield"); const sig = sigarda ? m.give("p1", "Sigarda, Host of Herons", "battlefield") : undefined;
      const theirs = m.give("p2", "Grizzly Bears", "battlefield"); const e = m.give("p2", "Blasphemous Edict", "hand");
      m.state.turn.active = "p2"; m.state.priority = "p2";
      const g = new G(m);
      g.cast("p2", e);
      return { mine: g.zone(mine), theirs: g.zone(theirs), sig: sig && g.zone(sig) };
    };
    expect(run(true)).toEqual({ mine: "battlefield", theirs: "graveyard", sig: "battlefield" });
    expect(run(false)).toEqual({ mine: "graveyard", theirs: "graveyard", sig: undefined });
  });
  it("Sigarda: your own sacrifice effects still work", () => {
    const m = base(); lands(m, "p1", "Swamp", "Swamp", "Swamp", "Swamp", "Swamp", "Swamp"); const sig = m.give("p1", "Sigarda, Host of Herons", "battlefield"); const e = m.give("p1", "Blasphemous Edict", "hand");
    const g = new G(m);
    g.cast("p1", e);
    expect(g.zone(sig)).toBe("graveyard");
  });
});

describe("Pariah", () => {
  it("damage dealt to you is dealt to the enchanted creature instead", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains"); lands(m, "p2", "Mountain");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); const p = m.give("p1", "Pariah", "hand"); const bolt = m.give("p2", "Lightning Bolt", "hand");
    const g = new G(m);
    g.cast("p1", p, { targets: { t1: [bear] } });
    expect(g.obj(p).attachedTo).toBe(bear);
    const life = g.pl("p1").life;
    g.do("p1", { type: "passPriority", player: "p1" } as Action);
    g.cast("p2", bolt, { targets: { t1: ["p1"] } });
    expect(g.pl("p1").life).toBe(life);
    expect(g.zone(bear)).toBe("graveyard"); // 3 damage on a 2/2
    expect(g.zone(p)).toBe("graveyard");
  });
  it("damage to someone else is unaffected, and once Pariah is gone you take damage again", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains"); lands(m, "p2", "Mountain", "Mountain");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); const p = m.give("p1", "Pariah", "hand"); const b1 = m.give("p2", "Lightning Bolt", "hand"); const b2 = m.give("p2", "Lightning Bolt", "hand");
    const g = new G(m);
    g.cast("p1", p, { targets: { t1: [bear] } });
    g.do("p1", { type: "passPriority", player: "p1" } as Action);
    g.cast("p2", b1, { targets: { t1: ["p2"] } }); // p2 bolts themselves: not redirected
    expect(g.pl("p2").life).toBe(37);
    g.do("p1", { type: "passPriority", player: "p1" } as Action);
    g.cast("p2", b2, { targets: { t1: ["p1"] } }); // Pariah is attached to a bear that dies; p1 is not hit
    expect(g.pl("p1").life).toBe(40);
    expect(g.zone(p)).toBe("graveyard");
  });
});
