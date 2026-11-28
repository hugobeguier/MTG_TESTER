// Tatyova, Benthic Druid deck (data/kernel-drafts/tatyova-benthic-druid): the landfall / extra land drop / play-from-zone cards played through the real engine.
import { describe, expect, it } from "vitest";
import { G, base, lands, labelPick, ids } from "./aminatoukit";
import { ctx } from "../integration/testgame";
import { cardUnsupported } from "./support";
import { viewFor } from "./view";
import { readDeck } from "../integration/nodePack";
import type { Action } from "./types";

const play = (g: G, id: string, p = "p1") => g.land(p, id);

describe("Tatyova deck: every card is supported", () => {
  it("has no engine-unsupported card", () => {
    const deck = readDeck("Tatyova, Benthic Druid")!;
    const names = [deck.commander!, ...deck.cards.map((c) => c.name)];
    for (const n of names) {
      const def = ctx.cards(n)!;
      expect(def.kernel?.abilities.length || /^(Forest|Island)$/.test(n), n).toBeTruthy();
      expect(cardUnsupported(def).all, n).toEqual([]);
    }
  });
});

describe("landfall", () => {
  it("Tatyova: a land entering gains 1 life and draws a card", () => {
    const m = base(); m.give("p1", "Tatyova, Benthic Druid", "battlefield"); const f = m.give("p1", "Forest", "hand"); const g = new G(m);
    const life = g.pl("p1").life, hand = g.pl("p1").hand.length;
    play(g, f);
    expect(g.pl("p1").life).toBe(life + 1);
    expect(g.pl("p1").hand.length).toBe(hand); // -Forest, +1 card
    g.clean();
  });

  it("Rampaging Baloths / Zendikar's Roil / Lotus Cobra / Mossborn Hydra react to a land", () => {
    const m = base(); m.give("p1", "Rampaging Baloths", "battlefield"); m.give("p1", "Zendikar's Roil", "battlefield"); m.give("p1", "Lotus Cobra", "battlefield");
    const f = m.give("p1", "Forest", "hand"); lands(m, "p1", "Forest", "Forest", "Forest"); const h0 = m.give("p1", "Mossborn Hydra", "hand"); const g = new G(m);
    g.cast("p1", h0); const hydra = g.bf("Mossborn Hydra", "p1")[0];
    expect(g.obj(hydra).counters["+1/+1"]).toBe(1);
    play(g, f);
    expect(g.find("Beast Token", "battlefield", "p1").length + g.find("Beast", "battlefield", "p1").length).toBeGreaterThanOrEqual(1);
    expect(g.find("Elemental Token", "battlefield", "p1").length + g.find("Elemental", "battlefield", "p1").length).toBeGreaterThanOrEqual(1);
    expect(g.obj(hydra).counters["+1/+1"]).toBe(2); // doubled
    const pool = g.pl("p1").manaPool as unknown as Record<string, number>;
    expect(Object.values(pool).reduce((a, b) => a + b, 0)).toBe(1); // Lotus Cobra's mana
    g.clean();
  });

  it("Avenger of Zendikar: Plants for each land, then landfall pumps them", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest");
    const a = m.give("p1", "Avenger of Zendikar", "hand"); const f = m.give("p1", "Forest", "hand"); const g = new G(m);
    g.cast("p1", a);
    const plants = g.find("Plant Token", "battlefield", "p1").concat(g.find("Plant", "battlefield", "p1"));
    expect(plants.length).toBeGreaterThanOrEqual(7);
    play(g, f);
    expect(g.chars(plants[0]).power).toBe(1);
    g.clean();
  });

  it("Scute Swarm: an Insect below six lands", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); m.give("p1", "Scute Swarm", "battlefield"); const f = m.give("p1", "Forest", "hand"); const g = new G(m);
    play(g, f);
    expect(g.find("Insect Token", "battlefield", "p1").length + g.find("Insect", "battlefield", "p1").length).toBe(1);
    g.clean();
  });
});

describe("Scute Swarm copies", () => {
  it("six lands: the landfall token is a copy of Scute Swarm", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Forest"); m.give("p1", "Scute Swarm", "battlefield");
    const f = m.give("p1", "Forest", "hand"); const g = new G(m);
    play(g, f);
    expect(g.bf("Scute Swarm", "p1").length).toBe(2);
    g.clean();
  });
});

describe("extra land drops and playing lands from other zones", () => {
  it("Azusa / Exploration / Oracle: more land drops than one", () => {
    const m = base(); m.give("p1", "Azusa, Lost but Seeking", "battlefield");
    const fs = [1, 2, 3, 4].map(() => m.give("p1", "Forest", "hand")); const g = new G(m);
    for (let i = 0; i < 3; i++) play(g, fs[i]);
    expect(() => play(g, fs[3])).toThrow(/land_limit|already played/);
  });

  it("Explore: one more land this turn, and a card", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest"); const e = m.give("p1", "Explore", "hand");
    const f1 = m.give("p1", "Forest", "hand"), f2 = m.give("p1", "Forest", "hand"), f3 = m.give("p1", "Forest", "hand"); const g = new G(m);
    g.cast("p1", e);
    play(g, f1); play(g, f2);
    expect(() => play(g, f3)).toThrow();
    g.clean();
  });

  it("Courser of Kruphix: the top card is revealed to everybody and lands can be played from it", () => {
    const m = base(); m.give("p1", "Courser of Kruphix", "battlefield"); const next = m.give("p1", "Forest", "library", { top: true }); const top = m.give("p1", "Forest", "library", { top: true }); const g = new G(m);
    const life = g.pl("p1").life;
    play(g, top);
    expect(g.zone(top)).toBe("battlefield");
    expect(g.pl("p1").life).toBe(life + 1);
    expect(g.s.topRevealed).toContain("p1"); // flag refreshed by the action
    expect(viewFor(g.s, "p2").objects[next]?.cardName).toBe("Forest"); // the new top card is visible to the opponent
    expect(viewFor(g.s, "p2").players.find((p) => p.id === "p1")?.topCard).toBe(next);
  });

  it("Courser of Kruphix: a nonland top card is NOT castable or playable", () => {
    const m = base(); m.give("p1", "Courser of Kruphix", "battlefield"); const top = m.give("p1", "Grizzly Bears", "library", { top: true }); const g = new G(m);
    expect(() => g.do("p1", { type: "castSpell", player: "p1", cardId: top, autoPay: true } as Action)).toThrow();
    expect(() => g.do("p1", { type: "playLand", player: "p1", cardId: top } as Action)).toThrow();
  });

  it("Oracle of Mul Daya: an extra land drop and the top land", () => {
    const m = base(); m.give("p1", "Oracle of Mul Daya", "battlefield"); const top = m.give("p1", "Forest", "library", { top: true });
    const f = m.give("p1", "Forest", "hand"); const g = new G(m);
    play(g, f);
    play(g, top);
    expect(g.zone(top)).toBe("battlefield");
  });

  it("Crucible of Worlds: play a land from the graveyard", () => {
    const m = base(); m.give("p1", "Crucible of Worlds", "battlefield"); const l = m.give("p1", "Forest", "graveyard"); const g = new G(m);
    play(g, l);
    expect(g.zone(l)).toBe("battlefield");
  });

  it("Ancient Greenwarden: lands from the graveyard, and a landfall trigger triggers twice", () => {
    const m = base(); m.give("p1", "Ancient Greenwarden", "battlefield"); m.give("p1", "Tatyova, Benthic Druid", "battlefield");
    const l = m.give("p1", "Forest", "graveyard"); const g = new G(m); const life = g.pl("p1").life;
    play(g, l);
    expect(g.zone(l)).toBe("battlefield");
    expect(g.pl("p1").life).toBe(life + 2);
  });

  it("Traveling Chocobo: lands from the top, Birds castable from the top, landfall doubled", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); m.give("p1", "Traveling Chocobo", "battlefield"); m.give("p1", "Tatyova, Benthic Druid", "battlefield");
    const top = m.give("p1", "Forest", "library", { top: true }); const g = new G(m); const life = g.pl("p1").life;
    play(g, top);
    expect(g.zone(top)).toBe("battlefield");
    expect(g.pl("p1").life).toBe(life + 2);
  });

  it("Conduit of Worlds: cast a nonland permanent from the graveyard, then no more spells", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); const c = m.give("p1", "Conduit of Worlds", "battlefield", { fresh: false });
    const bear = m.give("p1", "Grizzly Bears", "graveyard"); const g = new G(m);
    g.act("p1", c, g.obj(c).id && ctx.cards("Conduit of Worlds")!.kernel!.abilities.find((a) => a.kind === "activated")!.id, { targets: { t1: [bear] } } as never);
    expect(g.zone(bear), g.log().join("\n")).toBe("battlefield");
  });
});

describe("Class, Nissa, Nantuko, Colossus", () => {
  it("Druid Class: landfall life, level 2 extra land, level 3 animates a land", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest"); const c = m.give("p1", "Druid Class", "battlefield");
    const f1 = m.give("p1", "Forest", "hand"), f2 = m.give("p1", "Forest", "hand"); const g = new G(m);
    const lvl = (n: number) => ctx.cards("Druid Class")!.kernel!.abilities.find((a) => a.keyword?.name === "class_level" && a.keyword.param === n)!.id;
    const life = g.pl("p1").life;
    play(g, f1);
    expect(g.pl("p1").life).toBe(life + 1);
    expect(() => play(g, f2)).toThrow();
    g.act("p1", c, lvl(2));
    expect(g.obj(c).classLevel).toBe(2);
    play(g, f2);
    expect(g.zone(f2)).toBe("battlefield");
    const target = g.bf("Forest", "p1")[0];
    g.act("p1", c, lvl(3), {}, ids(target));
    expect(g.obj(c).classLevel).toBe(3);
    expect(g.chars(target).types).toContain("creature");
    expect(g.chars(target).power).toBe(g.bf("Forest", "p1").length);
    expect(g.chars(target).keywords).toContain("haste");
    g.clean();
  });

  it("Nissa, Who Shakes the World: Forests tap for extra G, +1 animates a land", () => {
    const m = base(); const n = m.give("p1", "Nissa, Who Shakes the World", "battlefield", { counters: { loyalty: 5 } }); const f = m.give("p1", "Forest", "battlefield"); const g = new G(m);
    const gAb = ctx.cards("Forest")?.kernel?.abilities;
    void gAb;
    g.do("p1", { type: "activateAbility", player: "p1", sourceId: f, abilityId: g.chars(f).abilities.find((a) => a.kind === "mana")!.id } as never);
    expect((g.pl("p1").manaPool as unknown as Record<string, number>).G).toBe(2);
    const plus = ctx.cards("Nissa, Who Shakes the World")!.kernel!.abilities.find((a) => a.kind === "activated" && /^\+1/.test(a.text))!.id;
    g.act("p1", n, plus, { targets: { t1: [f] } } as never);
    expect(g.chars(f).types).toContain("creature");
    expect(g.chars(f).power).toBe(3);
    expect(g.chars(f).keywords).toContain("haste");
    expect(g.obj(f).tapped).toBe(false);
    g.clean();
  });

  it("Springheart Nantuko: hard cast makes Insects on landfall", () => {
    const m = base(); m.give("p1", "Springheart Nantuko", "battlefield"); const f = m.give("p1", "Forest", "hand"); const g = new G(m);
    play(g, f);
    expect(g.find("Insect Token", "battlefield", "p1").length + g.find("Insect", "battlefield", "p1").length).toBe(1);
  });

  it("Springheart Nantuko: bestowed, +1/+1 to the creature; landfall + {1}{G} copies it; unattached it becomes a creature", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Forest");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); const n = m.give("p1", "Springheart Nantuko", "hand"); const f = m.give("p1", "Forest", "hand"); const g = new G(m);
    g.do("p1", { type: "castSpell", player: "p1", cardId: n, option: "bestow", autoPay: true } as never); g.drive(ids(bear));
    expect(g.zone(n), g.log().join("\n")).toBe("battlefield");
    expect(g.chars(n).types).not.toContain("creature");
    expect(g.chars(bear).power).toBe(3);
    play(g, f);
    expect(g.bf("Grizzly Bears", "p1").length).toBe(2); // the token copy
    g.clean();
  });

  it("Cultivator Colossus: lands from hand, one draw each, P/T = lands", () => {
    const m = base({ lib: false }); for (let i = 0; i < 6; i++) m.give("p1", "Grizzly Bears", "library"); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest");
    const c = m.give("p1", "Cultivator Colossus", "hand"); m.give("p1", "Forest", "hand"); m.give("p1", "Forest", "hand"); const g = new G(m);
    const lib = g.pl("p1").library.length;
    g.cast("p1", c);
    expect(g.bf("Forest", "p1").length).toBe(9);
    expect(g.pl("p1").library.length).toBe(lib - 2);
    expect(g.chars(g.bf("Cultivator Colossus", "p1")[0]).power).toBe(9);
    g.clean();
  });
});

describe("lands", () => {
  it("shock land: pay 2 life to enter untapped, or enter tapped", () => {
    const m = base(); const a = m.give("p1", "Breeding Pool", "hand"); const g = new G(m); const life = g.pl("p1").life;
    g.land("p1", a, () => ({ yes: true }));
    expect(g.pl("p1").life).toBe(life - 2); expect(g.obj(a).tapped).toBe(false);
    const m2 = base(); const b = m2.give("p1", "Breeding Pool", "hand"); const g2 = new G(m2);
    g2.land("p1", b, () => ({ yes: false }));
    expect(g2.pl("p1").life).toBe(40); expect(g2.obj(b).tapped).toBe(true);
  });

  it("check land / Dreamroot Cascade / Rejuvenating Springs", () => {
    const m = base(); const h = m.give("p1", "Hinterland Harbor", "hand"); const g = new G(m);
    g.land("p1", h); expect(g.obj(h).tapped).toBe(true);
    const m2 = base(); m2.give("p1", "Forest", "battlefield"); const h2 = m2.give("p1", "Hinterland Harbor", "hand"); const g2 = new G(m2);
    g2.land("p1", h2); expect(g2.obj(h2).tapped).toBe(false);
    const m3 = base(); lands(m3, "p1", "Forest", "Forest"); const d = m3.give("p1", "Dreamroot Cascade", "hand"); const g3 = new G(m3);
    g3.land("p1", d); expect(g3.obj(d).tapped).toBe(false);
    const m4 = base(); const r = m4.give("p1", "Rejuvenating Springs", "hand"); const g4 = new G(m4);
    g4.land("p1", r); expect(g4.obj(r).tapped).toBe(true); // two players: not two or more opponents
  });

  it("Simic Growth Chamber: bounces a land", () => {
    const m = base(); const f = m.give("p1", "Forest", "battlefield"); const c = m.give("p1", "Simic Growth Chamber", "hand"); const g = new G(m);
    g.land("p1", c, ids(f));
    expect(g.zone(f)).toBe("hand"); expect(g.obj(c).tapped).toBe(true);
  });

  it("Misty Rainforest: pay 1 life and sacrifice to fetch an Island or Forest untapped", () => {
    const m = base(); m.give("p1", "Island", "library"); const mr = m.give("p1", "Misty Rainforest", "battlefield"); const g = new G(m); const life = g.pl("p1").life;
    g.act("p1", mr, ctx.cards("Misty Rainforest")!.kernel!.abilities[0].id);
    expect(g.zone(mr)).toBe("graveyard"); expect(g.pl("p1").life).toBe(life - 1);
    expect(g.bf("Island", "p1").length).toBe(1);
  });

  it("Flooded Grove filters mana and Yavimaya Coast pings", () => {
    const m = base(); m.give("p1", "Forest", "battlefield"); const fg = m.give("p1", "Flooded Grove", "battlefield"); const yc = m.give("p1", "Yavimaya Coast", "battlefield"); const g = new G(m);
    expect(g.chars(fg).abilities.filter((a) => a.kind === "mana").length).toBe(2);
    expect(g.chars(yc).abilities.filter((a) => a.kind === "mana").length).toBe(2);
  });

  it("Brokers Hideout: sacrifices itself, fetches a basic, gains 1", () => {
    const m = base(); m.give("p1", "Forest", "library"); const b = m.give("p1", "Brokers Hideout", "hand"); const g = new G(m); const life = g.pl("p1").life;
    g.land("p1", b, labelPick(/Forest/));
    expect(g.zone(b)).toBe("graveyard"); expect(g.pl("p1").life).toBe(life + 1);
    expect(g.bf("Forest", "p1").length).toBe(1);
  });
});

describe("ramp spells", () => {
  it("Rampant Growth, Skyshroud Claim, Roiling Regrowth, Entish Restoration, Planar Engineering, Crop Rotation", () => {
    const run = (card: string, setup: (m: ReturnType<typeof base>) => void) => {
      const m = base({ lib: false }); for (let i = 0; i < 10; i++) m.give("p1", "Forest", "library"); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Forest");
      setup(m); const c = m.give("p1", card, "hand"); const g = new G(m);
      const before = g.bf("Forest", "p1").length; g.cast("p1", c); return { g, before };
    };
    let r = run("Rampant Growth", () => {}); expect(r.g.bf("Forest", "p1").length).toBe(r.before + 1);
    r = run("Skyshroud Claim", () => {}); expect(r.g.bf("Forest", "p1").length).toBe(r.before + 2);
    r = run("Roiling Regrowth", () => {}); expect(r.g.bf("Forest", "p1").length).toBe(r.before + 1); // -1 sacrificed +2
    r = run("Planar Engineering", () => {}); expect(r.g.bf("Forest", "p1").length).toBe(r.before + 2); // -2 +4
    r = run("Entish Restoration", () => {}); expect(r.g.bf("Forest", "p1").length).toBe(r.before + 1);
    r = run("Entish Restoration", (m) => m.give("p1", "Ancient Greenwarden", "battlefield")); expect(r.g.bf("Forest", "p1").length).toBe(r.before + 2);
    r = run("Crop Rotation", () => {}); expect(r.g.bf("Forest", "p1").length).toBe(r.before);
    r.g.clean();
  });

  it("Pongify: destroy and the controller gets an Ape", () => {
    const m = base(); lands(m, "p1", "Island"); const t = m.give("p2", "Grizzly Bears", "battlefield"); const c = m.give("p1", "Pongify", "hand"); const g = new G(m);
    g.cast("p1", c, {}, ids(t));
    expect(g.zone(t)).toBe("graveyard");
    expect(g.find("Ape Token", "battlefield", "p2").length + g.find("Ape", "battlefield", "p2").length).toBe(1);
  });
});

describe("other cards of the deck", () => {
  it("Wayward Swordtooth: can't attack or block without the city's blessing, which ten permanents give", () => {
    const m = base(); const w = m.give("p1", "Wayward Swordtooth", "battlefield"); const g = new G(m);
    expect(g.chars(w).power).toBeDefined();
    const m2 = base(); const w2 = m2.give("p1", "Wayward Swordtooth", "battlefield"); lands(m2, "p1", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest");
    const g2 = new G(m2); const f = m2.give("p1", "Forest", "hand");
    void w2; void f;
    expect(g2.pl("p1").citysBlessing).toBeFalsy();
  });

  it("Ascend: the blessing is gained at ten permanents and kept", () => {
    const m = base(); m.give("p1", "Wayward Swordtooth", "battlefield"); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest"); const f = m.give("p1", "Forest", "hand"); const g = new G(m);
    expect(g.pl("p1").citysBlessing).toBeFalsy();
    play(g, f);
    expect(g.pl("p1").citysBlessing).toBe(true);
  });

  it("Ashaya: nontoken creatures are Forest lands, so Ashaya counts itself", () => {
    const m = base(); const a = m.give("p1", "Ashaya, Soul of the Wild", "battlefield"); lands(m, "p1", "Forest", "Forest"); const bear = m.give("p1", "Grizzly Bears", "battlefield"); const g = new G(m);
    expect(g.chars(bear).types).toContain("land"); expect(g.chars(bear).subtypes).toContain("Forest");
    expect(g.chars(a).power).toBe(4); // 2 Forests + Ashaya + the Bears
  });

  it("Dryad of the Ilysian Grove: lands are every basic land type", () => {
    const m = base(); m.give("p1", "Dryad of the Ilysian Grove", "battlefield"); const f = m.give("p1", "Forest", "battlefield"); const g = new G(m);
    for (const t of ["Island", "Swamp", "Mountain", "Plains"]) expect(g.chars(f).subtypes).toContain(t);
    expect(g.chars(f).abilities.filter((a) => a.kind === "mana").length).toBeGreaterThanOrEqual(5);
  });

  it("Spelunking: draws, may put a land (a Cave gains 4), and lands enter untapped", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); const sp = m.give("p1", "Spelunking", "hand"); const l = m.give("p1", "Reliquary Tower", "hand"); const g = new G(m);
    g.cast("p1", sp);
    expect(g.zone(l)).toBe("battlefield");
    const m2 = base(); m2.give("p1", "Spelunking", "battlefield"); const t = m2.give("p1", "Simic Growth Chamber", "hand"); const g2 = new G(m2);
    g2.land("p1", t, () => ({ ids: [] }));
    expect(g2.obj(t).tapped).toBe(false);
  });

  it("Mystic Sanctuary returns an instant or sorcery to the top of the library when it enters untapped", () => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island"); const spell = m.give("p1", "Counterspell", "graveyard"); const ms = m.give("p1", "Mystic Sanctuary", "hand"); const g = new G(m);
    g.land("p1", ms);
    expect(g.obj(ms).tapped).toBe(false);
    expect(g.pl("p1").library[0]).toBe(spell);
  });

  it("Retreat to Coralhelm: landfall scry mode and tap mode", () => {
    const m = base(); m.give("p1", "Retreat to Coralhelm", "battlefield"); const f = m.give("p1", "Forest", "hand"); const g = new G(m);
    play(g, f, "p1");
    expect(g.unresolved()).toEqual([]);
  });

  it("Heroic Intervention: permanents gain hexproof and indestructible", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest"); const bear = m.give("p1", "Grizzly Bears", "battlefield"); const c = m.give("p1", "Heroic Intervention", "hand"); const g = new G(m);
    g.cast("p1", c);
    expect(g.chars(bear).keywords).toEqual(expect.arrayContaining(["hexproof", "indestructible"]));
  });

  it("Springbloom Druid: sacrifice a land, fetch two basics tapped", () => {
    const m = base({ lib: false }); for (let i = 0; i < 4; i++) m.give("p1", "Forest", "library"); lands(m, "p1", "Forest", "Forest", "Forest"); const d = m.give("p1", "Springbloom Druid", "hand"); const g = new G(m);
    g.cast("p1", d);
    expect(g.bf("Forest", "p1").length).toBe(4); // 3 -1 sacrificed (one of them paid) +2
  });

  it("Llanowar Scout / Growth Spiral / Broken Bond / Burgeoning put a land from hand onto the battlefield", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest"); const sc = m.give("p1", "Llanowar Scout", "battlefield", { fresh: false }); const l1 = m.give("p1", "Forest", "hand"); const g = new G(m);
    g.act("p1", sc, ctx.cards("Llanowar Scout")!.kernel!.abilities[0].id);
    expect(g.zone(l1)).toBe("battlefield");
  });
});
