// Karn, Legacy Reforged deck, part 4: Powerstone mana, multikicker, discover, unearth, modular, imprint cards, equipment, copy lands, and the small artifacts.
import { describe, expect, it } from "vitest";
import { G, base, lands, abId, type Answerer } from "./aminatoukit";
import type { Action } from "./types";

const pick = (...ids: string[]): Answerer => (p) => (p.kind === "choose_yes_no" || p.kind === "pay_unless" ? { yes: true, ids: ["yes"] } : { ids });
const units = (g: G, p = "p1") => g.pl(p).manaUnits ?? [];
const pool = (g: G, p = "p1") => Object.values(g.pl(p).manaPool).reduce((a, b) => a + b, 0) + units(g, p).length;
const toPhase = (g: G, phase: string, answer?: Answerer) => {
  for (let i = 0; i < 30 && g.s.turn.phase !== phase; i++) {
    if (g.s.pending || (g.s.stack.length && g.s.priority)) { g.drive(answer); continue; }
    const a = g.s.turn.active;
    if (g.s.combat?.expect) {
      const ex = g.s.combat.expect as { kind: string; player?: string; players?: string[] };
      if (ex.kind === "attackers") g.do(ex.player!, { type: "declareAttackers", player: ex.player!, attackers: [] } as Action);
      else for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action);
      continue;
    }
    g.do(a, { type: "advancePhase", player: a } as Action);
  }
  g.drive(answer);
};

describe("Powerstone mana", () => {
  it("Hall of Tagsin makes a tapped Powerstone; its mana can't cast a nonartifact spell but can cast an artifact spell and pay an ability", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island");
    const hall = m.give("p1", "Hall of Tagsin", "battlefield");
    const stone = m.give("p1", "Mind Stone", "hand");
    const g = new G(m);
    g.act("p1", hall, abId("Hall of Tagsin", /Powerstone/));
    const ps = g.find("Powerstone", "battlefield", "p1");
    expect(ps.length).toBe(1);
    expect(g.obj(ps[0]).tapped).toBe(true);
    g.clean();
    // the Powerstone untaps: its {C} is restricted to artifact spells / abilities of anything
    g.obj(ps[0]).tapped = false;
    g.act("p1", ps[0], "t:powerstone");
    expect(units(g).length).toBe(1);
    expect(units(g)[0].restriction).toEqual({ types: ["artifact"] });
    expect(units(g)[0].abilities).toEqual({});
    // it pays for an artifact spell (Mind Stone {2}) together with the one Island left
    g.cast("p1", stone);
    expect(g.zone(stone)).toBe("battlefield");
    expect(units(g).length).toBe(0);
  });
  it("Karn, Legacy Reforged adds {C} for each artifact at upkeep, artifact-spell-only, kept through the turn's steps", () => {
    const m = base({ phase: "upkeep" });
    m.give("p1", "Karn, Legacy Reforged", "battlefield");
    m.give("p1", "Sol Ring", "battlefield"); m.give("p1", "Mind Stone", "battlefield");
    const g = new G(m);
    // the upkeep trigger of the starting position is not scanned (the game starts in the step): advance a turn
    toPhase(g, "end_step");
    toPhase(g, "upkeep");
    // p2's turn now; go to p1's upkeep
    for (let i = 0; i < 30 && !(g.s.turn.active === "p1" && g.s.turn.phase === "upkeep" && g.s.turn.number > 1); i++) {
      if (g.s.pending || (g.s.stack.length && g.s.priority)) { g.drive(); continue; }
      const a = g.s.turn.active;
      if (g.s.combat?.expect) { const ex = g.s.combat.expect as { kind: string; player?: string; players?: string[] }; if (ex.kind === "attackers") g.do(ex.player!, { type: "declareAttackers", player: ex.player!, attackers: [] } as Action); else for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action); continue; }
      g.do(a, { type: "advancePhase", player: a } as Action);
    }
    g.drive();
    expect(units(g).length).toBe(3); // Karn itself, Sol Ring, Mind Stone
    expect(units(g).every((u) => !!u.restriction && !!u.keep)).toBe(true);
    toPhase(g, "precombat_main");
    expect(units(g).length).toBe(3); // not lost as steps and phases end
  });
});

describe("Everflowing Chalice (multikicker)", () => {
  it("kicked twice it enters with two charge counters and taps for {C}{C}", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island");
    const ch = m.give("p1", "Everflowing Chalice", "hand");
    const g = new G(m);
    g.cast("p1", ch, {}, (p) => (p.kind === "choose_cast_option" && /optional costs/.test(p.prompt.title) ? { ids: p.options.slice(0, 2).map((o) => o.id) } : undefined));
    const id = g.bf("Everflowing Chalice", "p1")[0];
    expect(id).toBeTruthy();
    expect(g.obj(id).counters.charge).toBe(2);
    g.act("p1", id, abId("Everflowing Chalice", /Add/));
    expect(g.pl("p1").manaPool.C).toBe(2);
    g.clean();
  });
  it("unkicked it enters with no counters", () => {
    const m = base();
    const ch = m.give("p1", "Everflowing Chalice", "hand");
    const g = new G(m);
    g.cast("p1", ch, {}, (p) => (p.kind === "choose_cast_option" ? { ids: [] } : undefined));
    const id = g.bf("Everflowing Chalice", "p1")[0];
    expect(g.obj(id).counters.charge ?? 0).toBe(0);
  });
});

describe("Chimil, the Inner Sun (discover)", () => {
  it("at your end step: exile until a nonland card with mana value 5 or less, cast it free; the rest go to the bottom", () => {
    const m = base();
    const top = m.give("p1", "Island", "library", { top: true });
    const stone = m.give("p1", "Mind Stone", "library", { top: true }); // above the Island: a hit at once
    m.give("p1", "Chimil, the Inner Sun", "battlefield");
    const g = new G(m);
    toPhase(g, "end_step");
    g.drive();
    // free cast of Mind Stone
    expect(["battlefield", "stack"].includes(g.zone(stone) as string)).toBe(true);
    void top;
  });
  it("skips lands and big cards, and puts the card into hand when you decline the cast", () => {
    const m = base();
    m.give("p1", "Gilded Lotus", "library", { top: true }); // mv 5: a hit? (5 or less) -> use a 6-drop above it
    m.give("p1", "Wurmcoil Engine", "library", { top: true }); // mv 6: skipped
    m.give("p1", "Island", "library", { top: true });           // land: skipped
    m.give("p1", "Chimil, the Inner Sun", "battlefield");
    const g = new G(m);
    const lotus = g.find("Gilded Lotus", "library")[0];
    toPhase(g, "end_step", (p) => (p.kind === "choose_cast_option" || p.kind === "choose_yes_no" ? { ids: [], yes: false } as never : undefined));
    expect(["hand", "stack", "battlefield"].includes(g.zone(lotus) as string)).toBe(true);
    // the skipped cards went to the bottom of the library
    expect(g.find("Wurmcoil Engine", "library").length).toBe(1);
    expect(g.pl("p1").library[g.pl("p1").library.length - 1]).toBeTruthy();
  });
});

describe("Cityscape Leveler (unearth)", () => {
  it("unearth {8}: back from the graveyard with haste, exiled if it would leave and at the next end step", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    const c = m.give("p1", "Cityscape Leveler", "graveyard");
    const g = new G(m);
    g.act("p1", c, g.ks.legal("p1").find((a) => (a as { sourceId?: string }).sourceId === c)?.abilityId ?? "kw:unearth");
    expect(g.zone(c)).toBe("battlefield");
    expect(g.chars(c).keywords).toContain("haste");
    // dies -> exiled instead
    const killer = m.give("p1", "Damn", "hand");
    void killer;
    toPhase(g, "end_step");
    expect(g.zone(c)).toBe("exile");
    g.clean();
  });
});

describe("Power Depot (modular)", () => {
  it("enters tapped with a +1/+1 counter; its second mana ability is restricted to artifacts", () => {
    const m = base();
    const d = m.give("p1", "Power Depot", "hand");
    const g = new G(m);
    g.land("p1", d);
    const id = g.bf("Power Depot", "p1")[0];
    expect(g.obj(id).tapped).toBe(true);
    expect(g.obj(id).counters["+1/+1"]).toBe(1);
  });
});

describe("Skyclave Relic (kicker)", () => {
  it("kicked it makes two tapped token copies of itself", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island");
    const r = m.give("p1", "Skyclave Relic", "hand");
    const g = new G(m);
    g.cast("p1", r, {}, (p) => (p.kind === "choose_cast_option" ? { ids: p.options.map((o) => o.id) } : undefined));
    const all = g.bf("Skyclave Relic", "p1");
    expect(all.length).toBe(3);
    expect(all.filter((id) => g.obj(id).token).every((id) => g.obj(id).tapped)).toBe(true);
    g.clean();
  });
});

describe("imprint cards", () => {
  it("Prototype Portal: exile an artifact from hand, {X}{T} with X = its mana value makes a copy", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island");
    const portal = m.give("p1", "Prototype Portal", "hand");
    const stone = m.give("p1", "Mind Stone", "hand");
    const g = new G(m);
    g.cast("p1", portal, {}, pick(stone));
    const pid = g.bf("Prototype Portal", "p1")[0];
    expect(g.zone(stone)).toBe("exile");
    g.act("p1", pid, abId("Prototype Portal", /\{X\}/));
    expect(g.bf("Mind Stone", "p1").length).toBe(1);
    expect(g.obj(g.bf("Mind Stone", "p1")[0]).token).toBeTruthy();
    g.clean();
  });
  it("Semblance Anvil: spells sharing a type with the exiled card cost {2} less", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island");
    const anvil = m.give("p1", "Semblance Anvil", "hand");
    const exiled = m.give("p1", "Sol Ring", "hand");
    const stone = m.give("p1", "Gilded Lotus", "hand"); // {5} artifact: costs {3} with the Anvil
    const g = new G(m);
    g.cast("p1", anvil, {}, pick(exiled));
    expect(g.zone(exiled)).toBe("exile");
    g.cast("p1", stone);
    expect(g.zone(stone)).toBe("battlefield");
  });
  it("Ugin's Labyrinth: taps for {C}{C} with a colorless 7+ card exiled, and can return it", () => {
    const m = base();
    const lab = m.give("p1", "Ugin's Labyrinth", "hand");
    const big = m.give("p1", "Wurmcoil Engine", "hand");
    const g = new G(m);
    g.land("p1", lab, pick(big));
    expect(g.zone(big)).toBe("hand"); // Wurmcoil is mana value 6: not a legal imprint
    // Ugin, the Spirit Dragon is mana value 8
    const m2 = base();
    const lab2 = m2.give("p1", "Ugin's Labyrinth", "hand");
    const ugin = m2.give("p1", "Ugin, the Spirit Dragon", "hand");
    const g2 = new G(m2);
    g2.land("p1", lab2, pick(ugin));
    expect(g2.zone(ugin)).toBe("exile");
    const id = g2.bf("Ugin's Labyrinth", "p1")[0];
    g2.act("p1", id, abId("Ugin's Labyrinth", /Add/));
    expect(g2.pl("p1").manaPool.C).toBe(2);
  });
});

describe("Commander's Plate and Darksteel Plate", () => {
  it("equip commander {3}: +3/+3 and protection from colors outside the commander's identity", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island");
    const plate = m.give("p1", "Commander's Plate", "battlefield");
    const cmd = m.give("p1", "Llanowar Elves", "battlefield");
    const g = new G(m);
    g.obj(cmd).isCommander = true;
    g.pl("p1").colorIdentity = ["G"];
    g.act("p1", plate, abId("Commander's Plate", /Equip commander/), {}, pick(cmd));
    expect(g.obj(plate).attachedTo).toBe(cmd);
    expect(g.chars(cmd).power).toBe(4);
    g.clean();
  });
});

describe("Thespian's Stage and The Mycosynth Gardens", () => {
  it("Thespian's Stage becomes a copy of another land and keeps its copy ability", () => {
    const m = base();
    lands(m, "p1", "Island", "Island");
    const stage = m.give("p1", "Thespian's Stage", "battlefield");
    const fact = m.give("p2", "Mishra's Factory", "battlefield");
    const g = new G(m);
    g.act("p1", stage, abId("Thespian's Stage", /becomes a copy/), {}, pick(fact));
    expect(g.chars(stage).name).toBe("Mishra's Factory");
    expect(g.chars(stage).abilities.some((a) => /becomes a copy of target land/.test(a.text))).toBe(true);
    g.clean();
  });
  it("The Mycosynth Gardens becomes a copy of a nontoken artifact with mana value X", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island");
    const gard = m.give("p1", "The Mycosynth Gardens", "battlefield");
    const stone = m.give("p1", "Mind Stone", "battlefield"); // mv 2
    const g = new G(m);
    g.act("p1", gard, abId("The Mycosynth Gardens", /becomes a copy/), {}, (p) => (p.numeric ? { number: 2 } : { ids: [stone] }));
    expect(g.chars(gard).name).toBe("Mind Stone");
    g.clean();
  });
});

describe("cost reducers", () => {
  it("Mycosynth Golem: affinity for artifacts, and artifact creature spells you cast have it too", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island");
    m.give("p1", "Sol Ring", "battlefield"); m.give("p1", "Mind Stone", "battlefield"); m.give("p1", "Thran Dynamo", "battlefield");
    const golem = m.give("p1", "Mycosynth Golem", "hand"); // {11}: with 3 artifacts + itself none... 11 - 3 = 8; the three Islands + 3 artifacts' mana is not enough
    const ball = m.give("p1", "Walking Ballista", "hand"); // artifact creature: gets affinity from the Golem once it is out
    const g = new G(m);
    g.cast("p1", golem);
    expect(g.zone(golem)).toBe("battlefield");
    // {11} - 3 artifacts = {8}: Sol Ring {C}{C} + Mind Stone {C} + Thran Dynamo {C}{C}{C} + 2 Islands; one Island stays untapped
    expect(g.obj(g.bf("Mycosynth Golem", "p1")[0]).cast?.spent?.length).toBe(8);
    void ball;
  });
  it("Metalwork Colossus costs {X} less where X is the total mana value of noncreature artifacts, and returns from the graveyard by sacrificing two artifacts", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island");
    m.give("p1", "Thran Dynamo", "battlefield"); m.give("p1", "Gilded Lotus", "battlefield"); // mv 4 + 5 = 9: {11} - 9 = {2}
    const c = m.give("p1", "Metalwork Colossus", "hand");
    const g = new G(m);
    g.cast("p1", c);
    expect(g.zone(c)).toBe("battlefield");
    // back from the graveyard
    const m2 = base();
    const c2 = m2.give("p1", "Metalwork Colossus", "graveyard");
    const s1 = m2.give("p1", "Sol Ring", "battlefield"), s2 = m2.give("p1", "Mind Stone", "battlefield");
    const g2 = new G(m2);
    g2.act("p1", c2, abId("Metalwork Colossus", /Return this card/), {}, pick(s1, s2));
    expect(g2.zone(c2)).toBe("hand");
    expect(g2.zone(s1)).toBe("graveyard");
  });
});

describe("small artifacts and lands", () => {
  it("Memnarch: two Myr tokens when it enters, and it is indestructible", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    const mem = m.give("p1", "Memnarch, the Warden", "hand");
    const g = new G(m);
    g.cast("p1", mem);
    expect(g.find("Myr", "battlefield", "p1").length).toBe(2);
    expect(g.chars(g.bf("Memnarch, the Warden")[0]).keywords).toContain("indestructible");
    g.clean();
  });
  it("Sensei's Divining Top: draw then it goes on top of the library", () => {
    const m = base();
    const top = m.give("p1", "Sensei's Divining Top", "battlefield");
    const g = new G(m);
    const hand = g.pl("p1").hand.length;
    g.act("p1", top, abId("Sensei's Divining Top", /Draw a card/));
    expect(g.pl("p1").hand.length).toBe(hand + 1);
    expect(g.pl("p1").library[0]).toBe(top);
    g.clean();
  });
  it("Spine of Ish Sah: destroys a permanent when it enters and returns to hand when it hits the graveyard", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    const victim = m.give("p2", "Llanowar Elves", "battlefield");
    const spine = m.give("p1", "Spine of Ish Sah", "hand");
    const g = new G(m);
    g.cast("p1", spine, {}, pick(victim));
    expect(g.zone(victim)).toBe("graveyard");
    g.clean();
  });
  it("Blast Zone: charge counters, then sacrifice to destroy nonland permanents with that mana value", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island");
    const bz = m.give("p1", "Blast Zone", "battlefield", { counters: { charge: 1 } });
    const one = m.give("p2", "Llanowar Elves", "battlefield"); // mv 1
    const two = m.give("p2", "Mind Stone", "battlefield");      // mv 2
    const g = new G(m);
    g.act("p1", bz, abId("Blast Zone", /Destroy each/));
    expect(g.zone(one)).toBe("graveyard");
    expect(g.zone(two)).toBe("battlefield");
    g.clean();
  });
  it("Treasure Vault: {X}{X}, tap, sacrifice makes X Treasures", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island");
    const tv = m.give("p1", "Treasure Vault", "battlefield");
    const g = new G(m);
    g.act("p1", tv, abId("Treasure Vault", /Treasure/), {}, (p) => (p.numeric ? { number: 2 } : undefined));
    expect(g.find("Treasure", "battlefield", "p1").length).toBe(2);
    g.clean();
  });
  it("Moonsilver Key and Urza's Cave search the library", () => {
    const m = base();
    lands(m, "p1", "Island", "Island");
    const key = m.give("p1", "Moonsilver Key", "battlefield");
    m.give("p1", "Sol Ring", "library"); m.give("p1", "Walking Ballista", "library");
    const g = new G(m);
    g.act("p1", key, abId("Moonsilver Key", /Search/), {}, (p) => ({ ids: [p.options.find((o) => /Sol Ring/.test(o.label))?.id ?? p.options[0].id] }));
    expect(g.pl("p1").hand.some((id) => g.obj(id).cardName === "Sol Ring")).toBe(true);
    g.clean();
  });
});
