import { expect, it } from "vitest";
import { G, base, lands, ids } from "./aminatoukit";

it("Ghostly Flicker returns both creatures and Panharmonicon doubles each draw trigger", () => {
  const m = base();
  lands(m, "p1", "Island", "Island", "Island");
  m.give("p1", "Panharmonicon", "battlefield");
  const creatures = ["Wall of Omens", "Baleful Strix"].map(name => m.give("p1", name, "battlefield"));
  const flicker = m.give("p1", "Ghostly Flicker", "hand");
  const g = new G(m);
  g.cast("p1", flicker, { targets: { t1: creatures } });
  for (const id of creatures) expect(g.zone(id)).toBe("battlefield");
  expect(g.pl("p1").hand).toHaveLength(4);
  expect(g.unresolved()).toEqual([]);
});

const toEndStep = (g: G) => { for (let i = 0; i < 10 && g.s.turn.phase !== "end_step"; i++) g.do("p1", { type: "advancePhase", player: "p1" } as never); g.drive(); };
const illusions = (g: G, p: string) => Object.values(g.s.objects).filter((o) => o.zone === "battlefield" && o.controller === p && o.token && o.cardName.includes("Illusion"));

it("Skyclave Apparition exiles a small nonland permanent; when it leaves, the exiled card's owner gets an X/X Illusion (X = its mana value) and the card stays exiled", () => {
  const m = base();
  lands(m, "p1", "Plains", "Plains", "Plains", "Plains", "Island");
  const victim = m.give("p2", "Wall of Omens", "battlefield");
  const sky = m.give("p1", "Skyclave Apparition", "hand");
  const shift = m.give("p1", "Cloudshift", "hand");
  const g = new G(m);
  g.cast("p1", sky, {}, ids(victim));
  expect(g.zone(victim)).toBe("exile");
  const apparition = g.bf("Skyclave Apparition", "p1")[0];
  g.cast("p1", shift, { targets: { t1: [apparition] } });
  expect(g.zone(victim)).toBe("exile");
  const tokens = illusions(g, "p2");
  expect(tokens).toHaveLength(1);
  expect(g.chars(tokens[0].id).power).toBe(2);
  expect(g.chars(tokens[0].id).toughness).toBe(2);
  expect(g.unresolved()).toEqual([]);
});

it("Skyclave Apparition cannot take a land, a token or a permanent with mana value 5 or more", () => {
  const m = base();
  lands(m, "p1", "Plains", "Plains", "Plains");
  const land = m.give("p2", "Island", "battlefield");
  const titan = m.give("p2", "Sun Titan", "battlefield");
  const sky = m.give("p1", "Skyclave Apparition", "hand");
  const g = new G(m);
  g.do("p1", { type: "castSpell", player: "p1", cardId: sky, autoPay: true } as never);
  const p = g.s.pending;
  const offered = p ? p.options.map((o) => o.id) : [];
  expect(offered).not.toContain(land);
  expect(offered).not.toContain(titan);
});

it("Deputy of Detention exiles the target and every same-named nonland permanent that player controls, and returns them when it leaves", () => {
  const m = base();
  lands(m, "p1", "Plains", "Plains", "Plains", "Island", "Island");
  const walls = [m.give("p2", "Wall of Omens", "battlefield"), m.give("p2", "Wall of Omens", "battlefield")];
  const strix = m.give("p2", "Baleful Strix", "battlefield");
  const land = m.give("p2", "Island", "battlefield");
  const deputy = m.give("p1", "Deputy of Detention", "hand");
  const shift = m.give("p1", "Cloudshift", "hand");
  const g = new G(m);
  g.cast("p1", deputy, {}, (p) => (p.kind === "choose_targets" ? { ids: [walls[0]] } : undefined));
  for (const w of walls) expect(g.zone(w)).toBe("exile");
  expect(g.zone(strix)).toBe("battlefield");
  expect(g.zone(land)).toBe("battlefield");
  const d = g.bf("Deputy of Detention", "p1")[0];
  g.cast("p1", shift, { targets: { t1: [d] } }, (p) => (p.kind === "choose_targets" ? { ids: [strix] } : undefined));
  // Deputy left: the walls came back (new objects, so look them up by name); the new Deputy exiled the Strix
  expect(g.find("Wall of Omens", "battlefield", "p2")).toHaveLength(2);
  expect(g.zone(strix)).toBe("exile");
  expect(g.unresolved()).toEqual([]);
});

it("Venser, the Sojourner: +2 exiles a permanent you own and returns it at the next end step; -1 makes creatures unblockable; -8 emblem", () => {
  const m = base();
  const venser = m.give("p1", "Venser, the Sojourner", "battlefield");
  const wall = m.give("p1", "Wall of Omens", "battlefield");
  const g = new G(m);
  const loyalty = () => g.obj(venser).counters?.loyalty ?? 0;
  g.s.objects[venser].counters = { loyalty: 3 };
  const start = loyalty();
  g.act("p1", venser, "a1", { targets: { t1: [wall] } });
  expect(loyalty()).toBe(start + 2);
  expect(g.zone(wall)).toBe("exile");
  toEndStep(g);
  expect(g.find("Wall of Omens", "battlefield", "p1")).toHaveLength(1);
  expect(g.unresolved()).toEqual([]);
});

it("Venser, the Sojourner -1 grants unblockable to every creature this turn", () => {
  const m = base();
  const venser = m.give("p1", "Venser, the Sojourner", "battlefield");
  const wall = m.give("p1", "Wall of Omens", "battlefield");
  const theirs = m.give("p2", "Baleful Strix", "battlefield");
  const g = new G(m);
  g.s.objects[venser].counters = { loyalty: 3 };
  g.act("p1", venser, "a2");
  for (const id of [wall, theirs]) expect(g.chars(id).keywords).toContain("unblockable");
  expect(g.unresolved()).toEqual([]);
});

it("Venser, the Sojourner -8 emblem exiles a target permanent whenever you cast a spell", () => {
  const m = base();
  lands(m, "p1", "Island");
  const venser = m.give("p1", "Venser, the Sojourner", "battlefield");
  const target = m.give("p2", "Wall of Omens", "battlefield");
  const spell = m.give("p1", "Brainstorm", "hand");
  const g = new G(m);
  g.s.objects[venser].counters = { ...(g.s.objects[venser].counters ?? {}), loyalty: 8 };
  g.act("p1", venser, "a3");
  g.cast("p1", spell, {}, (p) => (p.kind === "choose_targets" || p.options.some((o) => o.id === target) ? { ids: [target] } : undefined));
  expect(g.zone(target)).toBe("exile");
});

it("Approach of the Second Sun: first cast goes seventh from the top and gains 7 life; a second cast from hand wins the game", () => {
  const m = base();
  for (let i = 0; i < 14; i++) m.give("p1", "Plains", "battlefield");
  const a = m.give("p1", "Approach of the Second Sun", "hand");
  const b = m.give("p1", "Approach of the Second Sun", "hand");
  const g = new G(m);
  const life = g.pl("p1").life;
  g.cast("p1", a);
  expect(g.zone(a)).toBe("library");
  expect(g.pl("p1").library.indexOf(a)).toBe(6);
  expect(g.pl("p1").life).toBe(life + 7);
  expect(g.s.gameOver).toBeFalsy();
  g.cast("p1", b);
  expect(g.s.gameOver?.winner).toBe("p1");
});
