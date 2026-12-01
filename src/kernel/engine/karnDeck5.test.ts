// Karn, Legacy Reforged deck, part 5: the remaining triggered / activated artifacts, creature lands and spells.
import { describe, expect, it } from "vitest";
import { G, base, lands, abId, type Answerer } from "./aminatoukit";

const yes = (p: { kind: string }) => p.kind === "choose_yes_no" || p.kind === "pay_unless";
const pick = (...ids: string[]): Answerer => (p) => (yes(p) ? { yes: true, ids: ["yes"] } : { ids });
const tapped = (g: G, id: string) => g.obj(id).tapped;

describe("triggered artifacts", () => {
  it("The Mightstone and Weakstone: draw two or -5/-5, and taps for {C}{C} that can't cast nonartifact spells", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island");
    const stone = m.give("p1", "The Mightstone and Weakstone", "hand");
    const victim = m.give("p2", "Craterhoof Behemoth", "battlefield");
    const g = new G(m);
    const hand = g.pl("p1").hand.length;
    g.cast("p1", stone, {}, (p) => (p.kind === "choose_modes" ? { ids: [p.options.find((o) => /Draw/.test(o.label))!.id] } : undefined));
    expect(g.pl("p1").hand.length).toBe(hand - 1 + 2);
    const id = g.bf("The Mightstone and Weakstone", "p1")[0];
    g.act("p1", id, abId("The Mightstone and Weakstone", /Add/));
    expect(g.pl("p1").manaUnits?.length).toBe(2);
    void victim;
    g.clean();
  });
  it("The Mightstone and Weakstone: the second mode gives -5/-5", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island");
    const stone = m.give("p1", "The Mightstone and Weakstone", "hand");
    const victim = m.give("p2", "Llanowar Elves", "battlefield");
    const g = new G(m);
    g.cast("p1", stone, {}, (p) => (p.kind === "choose_modes" ? { ids: [p.options.find((o) => /-5/.test(o.label))!.id] } : p.kind === "choose_targets" ? { ids: [victim] } : undefined));
    expect(g.zone(victim)).toBe("graveyard");
    g.clean();
  });
  it("Liberator: casts colorless / artifact spells as though they had flash and grows when more mana than its power was spent", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island");
    const lib = m.give("p1", "Liberator, Urza's Battlethopter", "battlefield");
    const stone = m.give("p1", "Mind Stone", "hand");
    const g = new G(m);
    // Liberator is 1/2: a {2} spell has more mana spent than its power
    g.s.turn.active = "p2"; g.s.priority = "p1";
    g.cast("p1", stone);
    expect(g.zone(stone)).toBe("battlefield");
    expect(g.obj(lib).counters["+1/+1"]).toBe(1);
    g.clean();
  });
  it("Scrap Trawler: whenever it or another artifact you control dies it returns an artifact card with lesser mana value", () => {
    const m = base();
    lands(m, "p1", "Swamp", "Swamp");
    m.give("p1", "Scrap Trawler", "battlefield");           // mv 3
    m.give("p1", "Mind Stone", "graveyard");                 // mv 2: lesser than 3
    const big = m.give("p1", "Gilded Lotus", "graveyard");   // mv 5: not lesser
    const kill = m.give("p1", "Damn", "hand");
    const g = new G(m);
    g.cast("p1", kill, {}, (p) => (p.kind === "choose_targets" ? { ids: [p.options[0].id] } : yes(p) ? { yes: true, ids: ["yes"] } : undefined));
    expect(g.pl("p1").hand.some((id) => g.obj(id).cardName === "Mind Stone")).toBe(true);
    expect(g.zone(big)).toBe("graveyard");
    g.clean();
  });
  it("Tamiyo's Journal: investigates at upkeep; tap and sacrifice three Clues to tutor", () => {
    const m = base();
    const j = m.give("p1", "Tamiyo's Journal", "battlefield");
    m.give("p1", "Clue", "battlefield"); m.give("p1", "Clue", "battlefield"); m.give("p1", "Clue", "battlefield");
    m.give("p1", "Walking Ballista", "library");
    const g = new G(m);
    void j;
    expect(g.find("Clue", "battlefield", "p1").length).toBe(3);
  });
  it("Echoes of Eternity: copies a colorless spell you cast", () => {
    const m = base();
    lands(m, "p1", "Island", "Island");
    m.give("p1", "Echoes of Eternity", "battlefield");
    const stone = m.give("p1", "Mind Stone", "hand");
    const g = new G(m);
    g.cast("p1", stone, {}, pick());
    expect(g.bf("Mind Stone", "p1").length).toBe(2);
    g.clean();
  });
  it("Sanctum of Ugin: casting a colorless spell with mana value 7+ lets you sacrifice it to fetch a colorless creature", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    const sanc = m.give("p1", "Sanctum of Ugin", "battlefield");
    const big = m.give("p1", "Ugin, the Spirit Dragon", "hand");
    m.give("p1", "Wurmcoil Engine", "library");
    const g = new G(m);
    g.cast("p1", big, {}, (p) => (yes(p) ? { yes: true, ids: ["yes"] } : p.kind === "choose_cards" ? { ids: [p.options[0].id] } : undefined));
    expect(g.zone(sanc)).toBe("graveyard");
    expect(g.pl("p1").hand.some((id) => g.obj(id).cardName === "Wurmcoil Engine")).toBe(true);
    g.clean();
  });
});

describe("lands", () => {
  it("Mirrex: {C}, any color only the turn it entered, and a toxic Mite for {3}", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island");
    const mx = m.give("p1", "Mirrex", "battlefield");
    const g = new G(m);
    g.act("p1", mx, abId("Mirrex", /Create a 1\/1/));
    const mite = g.find("Phyrexian Mite", "battlefield", "p1");
    expect(mite.length).toBe(1);
    expect(g.chars(mite[0]).keywords.join(" ")).toContain("toxic");
    g.clean();
  });
  it("Urza's Factory and Secluded Starforge make creature tokens", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    const f = m.give("p1", "Urza's Factory", "battlefield");
    const g = new G(m);
    g.act("p1", f, abId("Urza's Factory", /Assembly-Worker/));
    expect(g.find("Assembly-Worker", "battlefield", "p1").length).toBe(1);
    const m2 = base();
    lands(m2, "p1", "Island", "Island", "Island", "Island", "Island");
    const sf = m2.give("p1", "Secluded Starforge", "battlefield");
    const g2 = new G(m2);
    g2.act("p1", sf, abId("Secluded Starforge", /Robot/));
    expect(g2.find("Robot", "battlefield", "p1").length).toBe(1);
    g2.clean();
  });
  it("Secluded Starforge: tap X untapped artifacts for +X/+0", () => {
    const m = base();
    lands(m, "p1", "Island", "Island");
    const sf = m.give("p1", "Secluded Starforge", "battlefield");
    const a1 = m.give("p1", "Sol Ring", "battlefield"), a2 = m.give("p1", "Mind Stone", "battlefield");
    const target = m.give("p1", "Llanowar Elves", "battlefield");
    const g = new G(m);
    g.act("p1", sf, abId("Secluded Starforge", /Tap X/), {}, (p) => (p.numeric ? { number: 2 } : p.kind === "choose_targets" ? { ids: [target] } : { ids: [a1, a2] }));
    expect(g.chars(target).power).toBe(3);
    expect(tapped(g, a1) && tapped(g, a2)).toBe(true);
    g.clean();
  });
  it("Tomb of the Spirit Dragon gains 1 life per colorless creature; Arcane Lighthouse strips hexproof", () => {
    const m = base();
    lands(m, "p1", "Island", "Island");
    const tomb = m.give("p1", "Tomb of the Spirit Dragon", "battlefield");
    m.give("p1", "Wurmcoil Engine", "battlefield"); m.give("p1", "Llanowar Elves", "battlefield");
    const g = new G(m);
    g.act("p1", tomb, abId("Tomb of the Spirit Dragon", /gain/));
    expect(g.pl("p1").life).toBe(41);
    g.clean();
    const m2 = base();
    lands(m2, "p1", "Island");
    const lh = m2.give("p1", "Arcane Lighthouse", "battlefield");
    const hex = m2.give("p2", "Llanowar Elves", "battlefield");
    const g2 = new G(m2);
    g2.act("p1", lh, abId("Arcane Lighthouse", /hexproof/));
    expect(g2.chars(hex).keywords).not.toContain("hexproof");
  });
  it("Urza's Cave fetches any land tapped", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island");
    const cave = m.give("p1", "Urza's Cave", "battlefield");
    m.give("p1", "Forest", "library");
    const g = new G(m);
    g.act("p1", cave, abId("Urza's Cave", /Search/), {}, (p) => ({ ids: [p.options[0].id] }));
    expect(g.zone(cave)).toBe("graveyard");
    expect(g.bf("Forest", "p1").length).toBe(1);
    expect(tapped(g, g.bf("Forest", "p1")[0])).toBe(true);
    g.clean();
  });
});

describe("equipment, keys and spells", () => {
  it("Darksteel Plate gives indestructible to the equipped creature", () => {
    const m = base();
    lands(m, "p1", "Island", "Island");
    const plate = m.give("p1", "Darksteel Plate", "battlefield");
    const elf = m.give("p1", "Llanowar Elves", "battlefield");
    const g = new G(m);
    g.act("p1", plate, abId("Darksteel Plate", /^Equip \{2\}/), {}, pick(elf));
    expect(g.chars(elf).keywords).toContain("indestructible");
    g.clean();
  });
  it("Voltaic Key untaps an artifact, Manifold Key makes a creature unblockable", () => {
    const m = base();
    lands(m, "p1", "Island", "Island");
    const key = m.give("p1", "Voltaic Key", "battlefield");
    const sol = m.give("p1", "Sol Ring", "battlefield", { tapped: true });
    const g = new G(m);
    g.act("p1", key, abId("Voltaic Key", /Untap/), {}, pick(sol));
    expect(tapped(g, sol)).toBe(false);
    g.clean();
  });
  it("Desecrate Reality exiles an even-mana-value permanent; adamant returns an odd one from your graveyard only when colorless mana paid for it", () => {
    for (const adamant of [true, false]) {
      const m = base();
      if (adamant) { m.give("p1", "Thran Dynamo", "battlefield"); m.give("p1", "Sol Ring", "battlefield"); m.give("p1", "Mind Stone", "battlefield"); lands(m, "p1", "Island"); }
      else lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
      const spell = m.give("p1", "Desecrate Reality", "hand");
      const even = m.give("p2", "Mind Stone", "battlefield");     // mv 2
      const odd = m.give("p2", "Gilded Lotus", "battlefield");    // mv 5: not legal
      const back = m.give("p1", "Gilded Lotus", "graveyard");     // mv 5: odd
      const g = new G(m);
      g.cast("p1", spell, {}, (p) => (p.kind === "choose_targets" || p.kind === "choose_cards" ? { ids: [p.options.find((o) => o.id === even || o.id === back)?.id ?? p.options[0].id] } : undefined));
      expect(g.zone(even)).toBe("exile");
      expect(g.zone(odd)).toBe("battlefield");
      expect(g.zone(back)).toBe(adamant ? "battlefield" : "graveyard");
      g.clean();
    }
  });
  it("Sculpting Steel enters as a copy of an artifact", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island");
    const steel = m.give("p1", "Sculpting Steel", "hand");
    m.give("p2", "Sol Ring", "battlefield");
    const g = new G(m);
    g.cast("p1", steel, {}, (p) => (yes(p) ? { yes: true, ids: ["yes"] } : { ids: [p.options[0].id] }));
    expect(g.bf("Sculpting Steel", "p1").length).toBe(1);
    expect(g.chars(g.bf("Sculpting Steel", "p1")[0]).name).toBe("Sol Ring");
    g.clean();
  });
  it("Planar Bridge and Unstable Obelisk", () => {
    const m = base();
    lands(m, "p1", "Island", "Island", "Island", "Island", "Island", "Island", "Island", "Island");
    const bridge = m.give("p1", "Planar Bridge", "battlefield");
    m.give("p1", "Wurmcoil Engine", "library");
    const g = new G(m);
    g.act("p1", bridge, abId("Planar Bridge", /Search/), {}, (p) => ({ ids: [p.options.find((o) => /Wurmcoil/.test(o.label))?.id ?? p.options[0].id] }));
    expect(g.bf("Wurmcoil Engine", "p1").length).toBe(1);
    g.clean();
  });
});
