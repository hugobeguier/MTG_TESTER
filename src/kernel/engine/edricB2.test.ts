// Edric, Spymaster of Trest deck, batch 2 (data/kernel-drafts/edric-spymaster-of-trest): the evasion / combat-damage-draw / ninjutsu / kicker-X cards through the real engine.
import { describe, expect, it } from "vitest";
import { G, base, lands, ids, abId, type Answerer } from "./aminatoukit";
import { ctx, mini } from "../integration/testgame";
import { cardUnsupported } from "./support";
import type { Action } from "./types";

const NAMES = ["Edric, Spymaster of Trest", "Ninja of the Deep Hours", "Slither Blade", "Invisible Stalker", "Brazen Borrower", "Thieving Skydiver", "Coastal Piracy", "Cold-Eyed Selkie", "Craterhoof Behemoth", "Delighted Halfling"];

describe("Edric batch 2: every card is supported", () => {
  it("has no engine-unsupported card", () => {
    for (const n of NAMES) {
      const def = ctx.cards(n)!;
      expect(def.kernel?.abilities.length, n).toBeTruthy();
      expect(cardUnsupported(def).all, n).toEqual([]);
    }
  });
});

const toAttackers = (g: G) => { const a = g.s.turn.active; for (let i = 0; i < 4 && g.s.turn.phase !== "declare_attackers"; i++) g.do(a, { type: "advancePhase", player: a } as Action); };
/** attack with `atk` (defender per attacker), declare no blocks unless given, stop in the declare-blockers step with priority */
function attackToBlocks(g: G, atk: Array<{ id: string; defender: string }>, blocks: Record<string, Array<{ blocker: string; attacker: string }>> = {}, stopAtBlockers = false) {
  const a = g.s.turn.active;
  toAttackers(g);
  g.do(a, { type: "declareAttackers", player: a, attackers: atk } as Action);
  for (let i = 0; i < 6 && g.s.turn.phase !== "declare_blockers"; i++) {
    const ex = g.s.combat?.expect as { kind: string; players?: string[] } | null | undefined;
    if (ex?.kind === "blockers" && stopAtBlockers) return;
    if (ex?.kind === "blockers") for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: blocks[p] ?? [] } as Action);
    else g.do(a, { type: "advancePhase", player: a } as Action);
  }
}
/** play combat out until the end-of-combat step (damage dealt, triggers resolved) */
function finishCombat(g: G, answer?: Answerer) {
  for (let i = 0; i < 12 && !["end_of_combat", "postcombat_main", "end_step"].includes(g.s.turn.phase); i++) {
    g.drive(answer);
    const ex = g.s.combat?.expect as { kind: string; players?: string[] } | null | undefined;
    if (ex?.kind === "blockers") for (const p of ex.players!) g.do(p, { type: "declareBlockers", player: p, blocks: [] } as Action);
    else if (g.s.pending) continue;
    else g.do(g.s.turn.active, { type: "advancePhase", player: g.s.turn.active } as Action);
  }
  g.drive(answer);
}
const active = (m: ReturnType<typeof base>, p: string) => { m.state.turn.active = p; m.state.priority = p; };

describe("combat-damage draw triggers", () => {
  it("Edric: any creature that hits one of Edric's controller's opponents lets ITS controller draw (3 players)", () => {
    const m = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
    for (const p of ["p1", "p2", "p3"]) for (let i = 0; i < 12; i++) m.give(p, i % 2 ? "Island" : "Swamp", "library");
    m.give("p1", "Edric, Spymaster of Trest", "battlefield");
    const mine = m.give("p1", "Slither Blade", "battlefield"); const theirs = m.give("p2", "Slither Blade", "battlefield");
    active(m as never, "p2"); const g = new G(m);
    const h2 = g.pl("p2").hand.length, h1 = g.pl("p1").hand.length, h3 = g.pl("p3").hand.length;
    // p2's creature hits p3 (an opponent of Edric's controller p1): p2, the creature's controller, may draw
    attackToBlocks(g, [{ id: theirs, defender: "p3" }]); finishCombat(g);
    expect(g.pl("p3").life).toBe(39);
    expect(g.pl("p2").hand.length, g.log().join("\n")).toBe(h2 + 1);
    expect(g.pl("p1").hand.length).toBe(h1); expect(g.pl("p3").hand.length).toBe(h3);
    // p2's creature hits p1 (Edric's controller): no trigger
    const m2 = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
    for (const p of ["p1", "p2", "p3"]) for (let i = 0; i < 12; i++) m2.give(p, i % 2 ? "Island" : "Swamp", "library");
    m2.give("p1", "Edric, Spymaster of Trest", "battlefield"); const t2 = m2.give("p2", "Slither Blade", "battlefield");
    active(m2 as never, "p2"); const g2 = new G(m2); const hh = g2.pl("p2").hand.length;
    attackToBlocks(g2, [{ id: t2, defender: "p1" }]); finishCombat(g2);
    expect(g2.pl("p1").life).toBe(39); expect(g2.pl("p2").hand.length).toBe(hh);
    void mine;
  });

  it("Coastal Piracy: only your creatures, only damage to an opponent", () => {
    const m = base(); m.give("p1", "Coastal Piracy", "battlefield"); const a = m.give("p1", "Slither Blade", "battlefield");
    const g = new G(m); const h = g.pl("p1").hand.length;
    attackToBlocks(g, [{ id: a, defender: "p2" }]); finishCombat(g);
    expect(g.pl("p2").life).toBe(39); expect(g.pl("p1").hand.length, g.log().join("\n")).toBe(h + 1);
    g.clean();
  });

  it("Cold-Eyed Selkie: islandwalk, and it draws as many cards as the damage dealt", () => {
    const m = base(); const sel = m.give("p1", "Cold-Eyed Selkie", "battlefield", { counters: { "+1/+1": 2 } });
    const isl = m.give("p2", "Island", "battlefield"); m.give("p2", "Elvish Mystic", "battlefield");
    const g = new G(m); const h = g.pl("p1").hand.length;
    attackToBlocks(g, [{ id: sel, defender: "p2" }], {}, true);
    // islandwalk: p2 controls an Island, so no creature of p2 can block it and no block declaration is even asked for
    expect(g.s.combat!.expect).toBeNull(); expect(g.s.combat!.attackers.find((x) => x.id === sel)!.blockers).toEqual([]);
    void isl; finishCombat(g);
    const dmg = 40 - g.pl("p2").life;
    expect(dmg).toBe(3); expect(g.pl("p1").hand.length, g.log().join("\n")).toBe(h + 3);
  });
});

describe("evasion", () => {
  it("Slither Blade and Invisible Stalker can't be blocked; Stalker has hexproof", () => {
    const m = base(); const a = m.give("p1", "Slither Blade", "battlefield"); const b = m.give("p1", "Invisible Stalker", "battlefield");
    const blk = m.give("p2", "Elvish Mystic", "battlefield"); lands(m, "p2", "Island", "Island", "Island");
    const g = new G(m);
    toAttackers(g);
    g.do("p1", { type: "declareAttackers", player: "p1", attackers: [{ id: a, defender: "p2" }, { id: b, defender: "p2" }] } as Action);
    expect(() => g.do("p2", { type: "declareBlockers", player: "p2", blocks: [{ blocker: blk, attacker: a }] } as Action)).toThrow();
    expect(() => g.do("p2", { type: "declareBlockers", player: "p2", blocks: [{ blocker: blk, attacker: b }] } as Action)).toThrow();
    expect(g.chars(b).keywords).toContain("hexproof");
  });

  it("Brazen Borrower can block only creatures with flying", () => {
    const m = base(); const bb = m.give("p2", "Brazen Borrower", "battlefield"); const ground = m.give("p1", "Elvish Mystic", "battlefield"); const fly = m.give("p1", "Faerie Seer", "battlefield");
    const g = new G(m);
    attackToBlocks(g, [{ id: ground, defender: "p2" }, { id: fly, defender: "p2" }], {}, true);
    expect(() => g.do("p2", { type: "declareBlockers", player: "p2", blocks: [{ blocker: bb, attacker: ground }] } as Action)).toThrow(/block/i);
    g.do("p2", { type: "declareBlockers", player: "p2", blocks: [{ blocker: bb, attacker: fly }] } as Action);
    expect(g.s.combat!.attackers.find((x) => x.id === fly)!.blockers.map((x) => x.id)).toEqual([bb]);
  });

  it("Petty Theft bounces an opponent's nonland permanent, then the Borrower is cast from exile", () => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island", "Island", "Island");
    const tgt = m.give("p2", "Sol Ring", "battlefield"); const land = m.give("p2", "Island", "battlefield"); const card = m.give("p1", "Brazen Borrower", "hand");
    const g = new G(m);
    g.cast("p1", card, { face: "Petty Theft", targets: { t1: [tgt] } } as never);
    expect(g.zone(tgt)).toBe("hand"); expect(g.zone(land)).toBe("battlefield"); expect(g.zone(card)).toBe("exile");
    g.cast("p1", card, { face: "Brazen Borrower" } as never);
    expect(g.zone(card), g.log().join("\n")).toBe("battlefield");
    g.clean();
  });
});

describe("Ninja of the Deep Hours (ninjutsu)", () => {
  it("returns an unblocked attacker, enters tapped and attacking the same player, then draws on damage", () => {
    const m = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
    for (const p of ["p1", "p2", "p3"]) for (let i = 0; i < 12; i++) m.give(p, i % 2 ? "Island" : "Swamp", "library");
    lands(m, "p1", "Island", "Island"); const blade = m.give("p1", "Slither Blade", "battlefield"); const ninja = m.give("p1", "Ninja of the Deep Hours", "hand");
    const g = new G(m); const h = g.pl("p1").hand.length;
    attackToBlocks(g, [{ id: blade, defender: "p3" }]);
    expect(g.s.turn.phase).toBe("declare_blockers");
    g.act("p1", ninja, abId("Ninja of the Deep Hours", /Ninjutsu/), {}, ids(blade));
    expect(g.zone(blade), g.log().join("\n")).toBe("hand");
    const n = g.bf("Ninja of the Deep Hours", "p1")[0];
    expect(n, g.log().join("\n")).toBeTruthy(); expect(g.obj(n).tapped).toBe(true);
    const ent = g.s.combat!.attackers.find((x) => x.id === n)!; expect(ent.defender).toBe("p3");
    finishCombat(g);
    expect(g.pl("p3").life).toBe(38); // Ninja is a 2/2
    expect(g.pl("p1").hand.length, g.log().join("\n")).toBe(h + 1 /* Blade back */ - 1 /* Ninja played */ + 1 /* draw */);
  });

  it("ninjutsu is not available before blockers are declared, nor for a blocked attacker", () => {
    const m = base(); lands(m, "p1", "Island", "Island"); const blade = m.give("p1", "Elvish Mystic", "battlefield"); const ninja = m.give("p1", "Ninja of the Deep Hours", "hand"); const blk = m.give("p2", "Llanowar Elves", "battlefield");
    const g = new G(m);
    toAttackers(g);
    g.do("p1", { type: "declareAttackers", player: "p1", attackers: [{ id: blade, defender: "p2" }] } as Action);
    expect(() => g.act("p1", ninja, abId("Ninja of the Deep Hours", /Ninjutsu/), {}, ids(blade))).toThrow();
    const ex = g.s.combat!.expect as { players: string[] };
    if (ex?.players) g.do("p2", { type: "declareBlockers", player: "p2", blocks: [{ blocker: blk, attacker: blade }] } as Action);
    expect(() => g.act("p1", ninja, abId("Ninja of the Deep Hours", /Ninjutsu/), {}, ids(blade))).toThrow();
    expect(g.zone(ninja)).toBe("hand");
  });
});

describe("Thieving Skydiver", () => {
  it("kicked with X=2: steals an artifact with mana value 2 or less (not a bigger one)", () => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island", "Island"); const sky = m.give("p1", "Thieving Skydiver", "hand");
    const ring = m.give("p2", "Sol Ring", "battlefield"); const big = m.give("p2", "Skullclamp", "battlefield"); const stone = m.give("p2", "Mind Stone", "battlefield");
    const g = new G(m);
    g.cast("p1", sky, { extras: ["c1"] } as never, (p) => p.numeric ? { number: 2 } : p.options.some((o) => o.id === ring) ? { ids: [ring] } : undefined);
    expect(g.zone(sky), g.log().join("\n")).toBe("battlefield");
    expect(g.obj(ring).controller).toBe("p1");
    expect(g.obj(big).controller).toBe("p2"); expect(g.obj(stone).controller).toBe("p2");
    g.clean();
  });
  it("kicked: an Equipment that is stolen gets attached to the Skydiver", () => {
    const m = base(); lands(m, "p1", "Island", "Island", "Island", "Island"); const sky = m.give("p1", "Thieving Skydiver", "hand");
    const clamp = m.give("p2", "Skullclamp", "battlefield");
    const g = new G(m);
    g.cast("p1", sky, { extras: ["c1"] } as never, (p) => p.numeric ? { number: 1 } : { ids: [clamp] });
    const s = g.bf("Thieving Skydiver", "p1")[0];
    expect(g.obj(clamp).controller).toBe("p1"); expect(g.obj(clamp).attachedTo).toBe(s);
  });
  it("not kicked: no trigger, flying body only", () => {
    const m = base(); lands(m, "p1", "Island", "Island"); const sky = m.give("p1", "Thieving Skydiver", "hand"); const ring = m.give("p2", "Sol Ring", "battlefield");
    const g = new G(m); g.cast("p1", sky, {}, (p) => p.kind === "choose_cast_option" ? { ids: [] } : undefined);
    expect(g.zone(sky)).toBe("battlefield"); expect(g.obj(ring).controller).toBe("p2");
  });
});

describe("Craterhoof Behemoth", () => {
  it("creatures you control get trample and +X/+X, X = the creatures you control (Hoof included)", () => {
    const m = base(); lands(m, "p1", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest");
    const a = m.give("p1", "Slither Blade", "battlefield"); const b = m.give("p1", "Elvish Mystic", "battlefield"); const c = m.give("p1", "Llanowar Elves", "battlefield"); const o = m.give("p2", "Elvish Mystic", "battlefield");
    const hoof = m.give("p1", "Craterhoof Behemoth", "hand"); const g = new G(m);
    g.cast("p1", hoof);
    const h = g.bf("Craterhoof Behemoth", "p1")[0];
    expect(g.chars(a).power).toBe(1 + 4); expect(g.chars(b).power).toBe(1 + 4); expect(g.chars(c).toughness).toBe(1 + 4); expect(g.chars(h).power).toBe(5 + 4);
    for (const id of [a, b, c, h]) expect(g.chars(id).keywords).toContain("trample");
    expect(g.chars(h).keywords).toContain("haste");
    expect(g.chars(o).power).toBe(1); expect(g.chars(o).keywords).not.toContain("trample");
    g.clean();
  });
});

describe("Delighted Halfling", () => {
  it("its any-color mana casts a legendary spell, and that spell can't be countered", () => {
    const m = base(); lands(m, "p1", "Forest", "Island"); const hal = m.give("p1", "Delighted Halfling", "battlefield"); const edric = m.give("p1", "Edric, Spymaster of Trest", "hand");
    lands(m, "p2", "Island", "Island"); const cs = m.give("p2", "Counterspell", "hand");
    const g = new G(m);
    const abs = ctx.cards("Delighted Halfling")!.kernel!.abilities;
    const any = abs.find((a) => /any color/.test(a.text ?? ""))!;
    g.act("p1", hal, any.id, {}, (p) => ({ ids: p.options.slice(0, 1).map((o) => o.id) }));
    g.do("p1", { type: "castSpell", player: "p1", cardId: edric, autoPay: true } as Action);
    // p2 responds with Counterspell: it must fail
    expect(g.s.stack.length).toBe(1);
    g.do("p1", { type: "passPriority", player: "p1" });
    expect(g.s.priority).toBe("p2");
    g.do("p2", { type: "castSpell", player: "p2", cardId: cs, autoPay: true, targets: { t1: [edric] } } as never);
    g.drive();
    expect(g.zone(edric), g.log().join("\n")).toBe("battlefield");
  });
  it("the restricted mana can't pay for a nonlegendary spell", () => {
    const m = base(); const hal = m.give("p1", "Delighted Halfling", "battlefield"); const sl = m.give("p1", "Slither Blade", "hand");
    const g = new G(m);
    const any = ctx.cards("Delighted Halfling")!.kernel!.abilities.find((a) => /any color/.test(a.text ?? ""))!;
    g.act("p1", hal, any.id, {}, (p) => ({ ids: p.options.filter((o) => /Blue|U/.test(o.label)).slice(0, 1).map((o) => o.id) }));
    expect(() => g.do("p1", { type: "castSpell", player: "p1", cardId: sl, autoPay: true } as Action)).toThrow();
  });
});
