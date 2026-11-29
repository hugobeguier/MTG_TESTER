// Sigarda, Host of Herons deck, batch 1 (Auras / umbra / equipment): played through the real engine.
import { describe, expect, it } from "vitest";
import { G, base, lands, labelPick } from "./aminatoukit";
import { ctx } from "../integration/testgame";
import { cardUnsupported } from "./support";
import type { Action } from "./types";

const NAMES = ["All That Glitters", "Ancestral Mask", "Armadillo Cloak", "Bear Umbra", "Snake Umbra", "Battle Mastery", "Daybreak Coronet", "Ethereal Armor", "Helm of the Gods",
  "Mantle of the Ancients", "Rancor", "Shield of the Oversoul", "Strong Back", "Twinblade Blessing", "Unflinching Courage", "Sheltered by Ghosts"];

const toAttackers = (g: G) => { const a = g.s.turn.active; for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do(a, { type: "advancePhase", player: a } as Action); };
const attack = (g: G, id: string) => {
  toAttackers(g);
  g.do("p1", { type: "declareAttackers", player: "p1", attackers: [{ id, defender: "p2" }] } as Action);
  for (let i = 0; i < 30 && g.zone(id) === "battlefield" && g.s.turn.phase !== "postcombat_main" && g.s.turn.phase !== "end_step"; i++) {
    if (g.s.pending || (g.s.stack.length && g.s.priority)) { g.drive(); continue; }
    if (g.s.combat?.expect) {
      const ex = g.s.combat.expect as unknown as { kind: string; player?: string; players?: string[] };
      if (ex.kind === "blockers" || ex.players) for (const p of ex.players ?? []) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action);
      else break;
      continue;
    }
    g.do("p1", { type: "advancePhase", player: "p1" } as Action);
  }
  g.drive();
};
const pw = (g: G, id: string) => { const c = g.chars(id); return `${c.power}/${c.toughness}`; };
const kws = (g: G, id: string) => g.chars(id).keywords;
const aura = (g: G, name: string, host: string, extra: Record<string, unknown> = {}) => { const id = g.find(name, "hand", "p1")[0]; g.cast("p1", id, { targets: { t1: [host] }, ...extra } as never); return g.bf(name, "p1")[0]; };

describe("batch 1: every card is supported", () => {
  it("has a supported draft", () => {
    for (const n of NAMES) {
      const def = ctx.cards(n)!;
      expect(def?.kernel?.abilities.length, n).toBeTruthy();
      expect(cardUnsupported(def).all, n).toEqual([]);
    }
  });
});

describe("Auras that count permanents", () => {
  it("All That Glitters: +1/+1 per artifact and/or enchantment you control (itself included)", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains"); const bear = m.give("p1", "Grizzly Bears", "battlefield"); m.give("p1", "Sol Ring", "battlefield"); m.give("p2", "Sol Ring", "battlefield");
    m.give("p1", "All That Glitters", "hand"); const g = new G(m);
    expect(pw(g, bear)).toBe("2/2");
    aura(g, "All That Glitters", bear);
    expect(pw(g, bear)).toBe("4/4"); // Sol Ring + the Aura; the opponent's Sol Ring does not count
    g.clean();
  });

  it("Ancestral Mask: +2/+2 for each OTHER enchantment on the battlefield, whoever controls it", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); const bear = m.give("p1", "Grizzly Bears", "battlefield");
    m.give("p1", "Sphere of Safety", "battlefield"); m.give("p2", "Sphere of Safety", "battlefield"); m.give("p1", "Ancestral Mask", "hand"); const g = new G(m);
    aura(g, "Ancestral Mask", bear);
    expect(pw(g, bear)).toBe("6/6");
    g.clean();
  });

  it("Ethereal Armor: +1/+1 per enchantment you control and first strike; Helm of the Gods likewise", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains"); const bear = m.give("p1", "Grizzly Bears", "battlefield"); m.give("p1", "Sphere of Safety", "battlefield");
    m.give("p1", "Ethereal Armor", "hand"); const g = new G(m);
    aura(g, "Ethereal Armor", bear);
    expect(pw(g, bear)).toBe("4/4");
    expect(kws(g, bear)).toContain("first strike");
    const m2 = base(); const bear2 = m2.give("p1", "Grizzly Bears", "battlefield"); const helm = m2.give("p1", "Helm of the Gods", "battlefield"); m2.give("p1", "Sphere of Safety", "battlefield"); m2.give("p1", "Sphere of Safety", "battlefield"); lands(m2, "p1", "Plains");
    const g2 = new G(m2);
    g2.act("p1", helm, ctx.cards("Helm of the Gods")!.kernel!.abilities.find((a) => a.keyword?.name === "equip")!.id, { targets: { t1: [bear2] } });
    expect(g2.obj(helm).attachedTo).toBe(bear2);
    expect(pw(g2, bear2)).toBe("4/4");
    g2.clean();
  });
});

describe("Auras that grant keywords", () => {
  it("Rancor +2/+0 trample; Unflinching Courage +2/+2 trample lifelink; Battle Mastery / Twinblade Blessing double strike", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Plains", "Forest");
    const bear = m.give("p1", "Grizzly Bears", "battlefield");
    for (const n of ["Rancor", "Unflinching Courage", "Battle Mastery", "Twinblade Blessing"]) m.give("p1", n, "hand");
    const g = new G(m);
    aura(g, "Rancor", bear); expect(pw(g, bear)).toBe("4/2"); expect(kws(g, bear)).toContain("trample");
    aura(g, "Unflinching Courage", bear); expect(pw(g, bear)).toBe("6/4"); expect(kws(g, bear)).toEqual(expect.arrayContaining(["trample", "lifelink"]));
    aura(g, "Battle Mastery", bear); aura(g, "Twinblade Blessing", bear);
    expect(kws(g, bear)).toContain("double strike");
    g.clean();
  });

  it("Twinblade Blessing has flash: castable in the opponent's turn", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains"); const bear = m.give("p1", "Grizzly Bears", "battlefield"); m.give("p1", "Twinblade Blessing", "hand");
    m.state = { ...m.state, turn: { ...m.state.turn, active: "p2" }, priority: "p1" };
    const g = new G(m);
    g.cast("p1", g.find("Twinblade Blessing", "hand", "p1")[0], { targets: { t1: [bear] } } as never);
    expect(g.bf("Twinblade Blessing", "p1").length).toBe(1);
    expect(kws(g, bear)).toContain("double strike");
  });

  it("Shield of the Oversoul: green = +1/+1 and indestructible, white = +1/+1 and flying, both = both, neither = nothing", () => {
    const check = (name: string) => {
      const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); const c = m.give("p1", name, "battlefield"); m.give("p1", "Shield of the Oversoul", "hand"); const g = new G(m);
      const before = g.chars(c); aura(g, "Shield of the Oversoul", c); const after = g.chars(c);
      return { dp: (after.power ?? 0) - (before.power ?? 0), k: after.keywords };
    };
    const green = check("Grizzly Bears");
    expect(green.dp).toBe(1); expect(green.k).toContain("indestructible"); expect(green.k).not.toContain("flying");
    const white = check("Savannah Lions");
    expect(white.dp).toBe(1); expect(white.k).toContain("flying"); expect(white.k).not.toContain("indestructible");
    const both = check("Selesnya Guildmage");
    expect(both.dp).toBe(2); expect(both.k).toEqual(expect.arrayContaining(["flying", "indestructible"]));
    const none = check("Walking Corpse");
    expect(none.dp).toBe(0); expect(none.k).not.toContain("flying"); expect(none.k).not.toContain("indestructible");
  });
});

describe("granted triggers", () => {
  it("Armadillo Cloak: +2/+2 trample; damage dealt by the creature gains that much life", () => {
    const m = base(); lands(m, "p1", "Forest", "Plains", "Plains"); const bear = m.give("p1", "Grizzly Bears", "battlefield", { fresh: false });
    m.give("p1", "Armadillo Cloak", "hand"); const g = new G(m); aura(g, "Armadillo Cloak", bear);
    expect(pw(g, bear)).toBe("4/4"); expect(kws(g, bear)).toContain("trample");
    const life = g.pl("p1").life, opp = g.pl("p2").life;
    attack(g, bear);
    expect(g.pl("p2").life).toBe(opp - 4);
    expect(g.pl("p1").life).toBe(life + 4);
    g.clean();
  });

  it("Bear Umbra: +2/+2; when the creature attacks, untap all lands you control", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest"); const bear = m.give("p1", "Grizzly Bears", "battlefield");
    m.give("p1", "Bear Umbra", "hand"); const g = new G(m); aura(g, "Bear Umbra", bear);
    expect(pw(g, bear)).toBe("4/4");
    expect(g.find("Forest", "battlefield", "p1").every((id) => g.obj(id).tapped)).toBe(true);
    attack(g, bear);
    expect(g.find("Forest", "battlefield", "p1").every((id) => !g.obj(id).tapped)).toBe(true);
    g.clean();
  });

  it("Bear Umbra with every land already untapped says so instead of 'No visible effect'", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest"); const bear = m.give("p1", "Grizzly Bears", "battlefield");
    m.give("p1", "Bear Umbra", "hand"); const g = new G(m); aura(g, "Bear Umbra", bear);
    for (const id of g.find("Forest", "battlefield", "p1")) g.obj(id).tapped = false;
    attack(g, bear);
    expect(g.noEffect()).toEqual([]);
    expect(g.ks.stackLog("p1").groups.flatMap((x) => x.lines.map((l) => l.text)).some((t) => t.includes("Nothing to untap"))).toBe(true);
    g.clean();
  });

  it("Snake Umbra: damage to an opponent lets you draw (not for damage to a creature)", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest"); const bear = m.give("p1", "Grizzly Bears", "battlefield"); m.give("p1", "Snake Umbra", "hand"); const g = new G(m);
    aura(g, "Snake Umbra", bear); expect(pw(g, bear)).toBe("3/3");
    const h = g.pl("p1").hand.length;
    attack(g, bear);
    expect(g.pl("p1").hand.length).toBe(h + 1);
    g.clean();
  });
});

describe("umbra armor", () => {
  const setup = (umbra: string) => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Plains", "Swamp", "Plains", "Swamp", "Plains", "Swamp");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); m.give("p1", umbra, "hand");
    const mort1 = m.give("p1", "Mortify", "hand"); const mort2 = m.give("p1", "Mortify", "hand"); const g = new G(m);
    const au = aura(g, umbra, bear);
    return { g, bear, au, mort1, mort2 };
  };
  it("Bear Umbra: a destroy spell destroys the Aura instead, the creature survives; the second one kills it", () => {
    const { g, bear, au, mort1, mort2 } = setup("Bear Umbra");
    g.cast("p1", mort1, { targets: { t1: [bear] } } as never);
    expect(g.zone(bear)).toBe("battlefield");
    expect(g.zone(au)).toBe("graveyard");
    expect(pw(g, bear)).toBe("2/2");
    g.cast("p1", mort2, { targets: { t1: [bear] } } as never);
    expect(g.zone(bear)).toBe("graveyard");
    g.clean();
  });
  it("Snake Umbra: lethal damage is removed instead and the Aura is destroyed", () => {
    const { g, bear, au } = setup("Snake Umbra");
    g.obj(bear).damage = 3; // toughness 3 with the Aura: lethal
    g.do("p1", { type: "advancePhase", player: "p1" } as Action); g.drive();
    expect(g.zone(bear)).toBe("battlefield");
    expect(g.obj(bear).damage).toBe(0);
    expect(g.zone(au)).toBe("graveyard");
  });
});

describe("Rancor", () => {
  it("returns to its owner's hand when put into a graveyard from the battlefield (host dies, or the Aura is destroyed)", () => {
    const m = base(); lands(m, "p1", "Forest", "Plains", "Swamp", "Plains", "Swamp", "Plains", "Swamp"); const bear = m.give("p1", "Grizzly Bears", "battlefield");
    m.give("p1", "Rancor", "hand"); const m1 = m.give("p1", "Mortify", "hand"); const g = new G(m);
    const r1 = aura(g, "Rancor", bear);
    g.cast("p1", m1, { targets: { t1: [bear] } } as never);
    expect(g.zone(bear)).toBe("graveyard");
    expect(g.find("Rancor", "hand", "p1").length).toBe(1);
    expect(g.zone(r1)).not.toBe("battlefield");
    g.clean();
  });
});

describe("Daybreak Coronet", () => {
  it("can only enchant a creature with another Aura attached, and falls off when the last other Aura leaves", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Forest", "Plains", "Swamp", "Plains");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); const lone = m.give("p1", "Savannah Lions", "battlefield");
    m.give("p1", "Rancor", "hand"); m.give("p1", "Daybreak Coronet", "hand"); m.give("p1", "Mortify", "hand"); const g = new G(m);
    const cor = g.find("Daybreak Coronet", "hand", "p1")[0];
    expect(() => g.cast("p1", cor, { targets: { t1: [bear] } } as never)).toThrow(); // no other Aura yet
    const rancor = aura(g, "Rancor", bear);
    g.cast("p1", cor, { targets: { t1: [bear] } } as never);
    expect(pw(g, bear)).toBe("7/5"); // 2/2 +2/+0 Rancor +3/+3 Coronet
    expect(kws(g, bear)).toEqual(expect.arrayContaining(["first strike", "vigilance", "lifelink", "trample"]));
    expect(() => g.cast("p1", g.find("Daybreak Coronet", "hand", "p1")[0] ?? cor, { targets: { t1: [lone] } } as never)).toThrow();
    // destroy Rancor (an enchantment): Coronet no longer has another Aura attached and goes to the graveyard
    g.cast("p1", g.find("Mortify", "hand", "p1")[0], { targets: { t1: [rancor] } } as never);
    expect(g.zone(cor)).toBe("graveyard");
    expect(g.find("Rancor", "hand", "p1").length).toBe(1);
    g.clean();
  });
});

describe("Mantle of the Ancients / Strong Back / Sheltered by Ghosts", () => {
  it("Mantle: returns Auras and Equipment from the graveyard attached to the creature; +1/+1 for each attached", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Plains");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); const rancor = m.give("p1", "Rancor", "graveyard"); const helm = m.give("p1", "Helm of the Gods", "graveyard"); const sp = m.give("p1", "Sphere of Safety", "graveyard");
    m.give("p1", "Mantle of the Ancients", "hand"); const g = new G(m);
    const mantle = g.find("Mantle of the Ancients", "hand", "p1")[0];
    g.cast("p1", mantle, { targets: { t1: [bear] } } as never, labelPick(/Rancor|Helm of the Gods/, 2));
    const bf = (name: string) => g.bf(name, "p1")[0];
    expect(g.obj(bf("Rancor")).attachedTo).toBe(bear);
    expect(g.obj(bf("Helm of the Gods")).attachedTo).toBe(bear);
    expect(g.zone(sp)).toBe("graveyard"); // not an Aura or Equipment
    void rancor; void helm;
    // Mantle + Rancor + Helm = +3/+3, Rancor +2/+0, Helm +1/+1 per enchantment you control (Mantle + Rancor = 2)
    expect(pw(g, bear)).toBe(`${2 + 3 + 2 + 2}/${2 + 3 + 2}`);
    g.clean();
  });

  it("Strong Back: Aura spells and equip abilities that target the enchanted creature cost {3} less; +2/+2 per Aura and Equipment attached", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Plains");
    const bear = m.give("p1", "Grizzly Bears", "battlefield"); const helm = m.give("p1", "Helm of the Gods", "battlefield");
    m.give("p1", "Strong Back", "hand"); m.give("p1", "Armadillo Cloak", "hand"); const g = new G(m);
    aura(g, "Strong Back", bear); // costs {2}{G}
    expect(pw(g, bear)).toBe("4/4"); // +2/+2 for the one Aura attached (Strong Back itself)
    const untapped = () => g.find("Forest", "battlefield", "p1").concat(g.find("Plains", "battlefield", "p1")).filter((id) => !g.obj(id).tapped).length;
    expect(untapped()).toBe(2);
    aura(g, "Armadillo Cloak", bear); // {1}{G}{W} - {3}: the 1 generic is free, G and W still owed
    expect(untapped()).toBe(0);
    const before = untapped();
    g.act("p1", helm, ctx.cards("Helm of the Gods")!.kernel!.abilities.find((a) => a.keyword?.name === "equip")!.id, { targets: { t1: [bear] } }); // equip {1} costs {0}
    expect(g.obj(helm).attachedTo).toBe(bear);
    expect(untapped()).toBe(before);
    g.clean();
  });

  it("Sheltered by Ghosts: exiles an opposing nonland permanent until it leaves; +1/+0 lifelink ward {2}", () => {
    const m = base(); lands(m, "p1", "Plains", "Plains", "Plains", "Swamp", "Plains"); const bear = m.give("p1", "Grizzly Bears", "battlefield");
    const sp = m.give("p2", "Sphere of Safety", "battlefield"); m.give("p2", "Forest", "battlefield");
    m.give("p1", "Sheltered by Ghosts", "hand"); m.give("p1", "Mortify", "hand"); const g = new G(m);
    const sbg = g.find("Sheltered by Ghosts", "hand", "p1")[0];
    g.cast("p1", sbg, { targets: { t1: [bear] } } as never, labelPick(/Sphere of Safety/));
    expect(g.zone(sp)).toBe("exile");
    expect(pw(g, bear)).toBe("3/2");
    expect(kws(g, bear)).toContain("lifelink");
    expect(g.chars(bear).abilities.some((a) => a.keyword?.name === "ward")).toBe(true);
    g.cast("p1", g.find("Mortify", "hand", "p1")[0], { targets: { t1: [g.bf("Sheltered by Ghosts")[0]] } } as never);
    expect(g.find("Sphere of Safety", "battlefield", "p2").length).toBe(1);
    g.clean();
  });
});
