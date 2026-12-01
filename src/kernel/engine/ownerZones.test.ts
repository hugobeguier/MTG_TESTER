// A card always goes to its OWNER's graveyard / hand / library / exile (CR 400.3), whoever controlled it on the battlefield. Regression for the report "after Cyclonic Rift
// resolved the permanents entered the graveyard of the person who controlled it": mass effects (Damn overload, Cyclonic Rift overload, Devastation Tide), combat and
// sacrifice on STOLEN permanents (control changed, ownership never changes), a stolen token, and the soak invariant that catches any wrong-owner list entry.
import { describe, expect, it } from "vitest";
import { filler } from "./famkit";
import { realTable } from "./testdb";
import type { Table } from "./testkit";
import { checkInvariants } from "../soak/invariants";

const extra = { "Fill Creature": filler("Fill Creature", ["creature"], 2, 2), "Fill Artifact": filler("Fill Artifact", ["artifact"], 0, 0) };
const P4 = ["p1", "p2", "p3", "p4"];
const libs = (t: Table) => P4.forEach((p) => { for (let i = 0; i < 6; i++) t.give(p, "Forest", "library"); });
const turnOf = (t: Table, p: string) => { t.state = { ...t.state, turn: { ...t.state.turn, active: p }, priority: p, stack: [], passes: [], pending: null as never }; };
const steal = (t: Table, id: string, to: string) => { t.state.objects[id].controller = to; };
const wrongOwner = (t: Table) => checkInvariants(t.state).filter((v) => v.code === "owner_mismatch" || v.code === "zone_mismatch");

/** cast `name` from p1's hand (lots of lands), choosing the cast option whose label matches `option` (e.g. /overload/i), and resolve everything it puts on the stack */
function castWith(t: Table, name: string, option?: RegExp, answer: unknown = { yes: false }) {
  t.lands("p1", "Plains", 8); t.lands("p1", "Island", 8);
  const c = t.give("p1", name, "hand"); turnOf(t, "p1");
  let r = t.ok({ type: "castSpell", player: "p1", cardId: c, autoPay: true } as never);
  for (let i = 0; i < 8 && r.pending; i++) {
    const p = r.pending;
    if (p.kind === "choose_cast_option") { const pick = option ? p.options.find((o) => option.test(o.label ?? o.id)) : undefined; r = t.answer(r, { ids: pick ? [pick.id] : [] } as never); }
    else r = t.answer(r, answer as never);
  }
  for (let n = 0; n < 8 && t.state.stack.length; n++) { let rr = t.resolveTop(); for (let i = 0; i < 4 && rr.pending; i++) rr = t.answer(rr, answer as never); }
  return c;
}

describe("stolen permanents under mass effects go to their owner's zones", () => {
  it("Damn overload: stolen creatures go to the owner's graveyard, a stolen token ceases to exist", () => {
    const t = realTable(P4, extra); libs(t);
    const a = t.give("p2", "Fill Creature", "battlefield"); steal(t, a, "p3");
    const b = t.give("p1", "Fill Creature", "battlefield"); steal(t, b, "p4");
    const tok = t.give("p2", "Fill Creature", "battlefield"); t.state.objects[tok].token = { name: "Soldier", types: ["Creature"], power: 1, toughness: 1, keywords: [], colors: [], subtypes: [], supertypes: [] } as never; steal(t, tok, "p3");
    castWith(t, "Damn", /overload/i);
    expect(t.obj(a).zone).toBe("graveyard"); expect(t.p("p2").graveyard).toContain(a); expect(t.p("p3").graveyard).not.toContain(a);
    expect(t.obj(b).zone).toBe("graveyard"); expect(t.p("p1").graveyard).toContain(b); expect(t.p("p4").graveyard).not.toContain(b);
    expect(t.state.objects[tok]).toBeUndefined();
    for (const p of P4) for (const id of t.p(p).graveyard) expect(t.obj(id).owner).toBe(p);
    expect(wrongOwner(t)).toEqual([]);
  });
  it("Cyclonic Rift overload: permanents p1 does not control return to their OWNERS' hands; tokens vanish", () => {
    const t = realTable(P4, extra); libs(t);
    const a = t.give("p2", "Fill Artifact", "battlefield"); steal(t, a, "p3");
    const b = t.give("p1", "Fill Artifact", "battlefield"); steal(t, b, "p4"); // p1's own card controlled by p4: "you don't control" -> back to p1's hand
    const mine = t.give("p1", "Fill Artifact", "battlefield");
    const tok = t.give("p2", "Fill Artifact", "battlefield"); t.state.objects[tok].token = { name: "Treasure", types: ["Artifact"], keywords: [], colors: [], subtypes: [], supertypes: [] } as never; steal(t, tok, "p4");
    castWith(t, "Cyclonic Rift", /overload/i);
    expect(t.p("p2").hand).toContain(a); expect(t.p("p3").hand).not.toContain(a);
    expect(t.p("p1").hand).toContain(b); expect(t.p("p4").hand).not.toContain(b);
    expect(t.obj(mine).zone).toBe("battlefield");
    expect(t.state.objects[tok]).toBeUndefined();
    expect(wrongOwner(t)).toEqual([]);
  });
  it("Cyclonic Rift (targeted) on a stolen permanent -> owner's hand", () => {
    const t = realTable(P4, extra); libs(t);
    const a = t.give("p2", "Fill Artifact", "battlefield"); steal(t, a, "p3");
    t.lands("p1", "Island", 2); const c = t.give("p1", "Cyclonic Rift", "hand"); turnOf(t, "p1");
    let r = t.ok({ type: "castSpell", player: "p1", cardId: c, targets: { t1: [a] } } as never);
    for (let i = 0; i < 4 && r.pending; i++) r = t.answer(r, (r.pending.kind === "choose_cast_option" ? { ids: r.pending.min ? [r.pending.options.find((o) => !/overload/i.test(o.label ?? o.id))!.id] : [] } : { yes: false }) as never);
    for (let n = 0; n < 6 && t.state.stack.length; n++) { let rr = t.resolveTop(); for (let i = 0; i < 4 && rr.pending; i++) rr = t.answer(rr, { yes: false } as never); }
    expect(t.p("p2").hand).toContain(a); expect(t.p("p3").hand).not.toContain(a);
  });
  it("Devastation Tide: every nonland permanent returns to its owner's hand, even when someone else controls it", () => {
    const t = realTable(P4, extra); libs(t);
    const a = t.give("p2", "Fill Artifact", "battlefield"); steal(t, a, "p3");
    const b = t.give("p3", "Fill Creature", "battlefield"); steal(t, b, "p1");
    const land = t.give("p2", "Forest", "battlefield"); steal(t, land, "p3");
    castWith(t, "Devastation Tide");
    expect(t.p("p2").hand).toContain(a); expect(t.p("p3").hand).toContain(b);
    expect(t.p("p3").hand).not.toContain(a); expect(t.p("p1").hand).not.toContain(b);
    expect(t.obj(land).zone).toBe("battlefield");
    expect(wrongOwner(t)).toEqual([]);
  });
  it("a stolen commander destroyed goes to its OWNER's graveyard / command zone, not the thief's", () => {
    const t = realTable(P4, extra); libs(t);
    const a = t.give("p2", "Fill Creature", "battlefield"); t.state.objects[a].isCommander = true; steal(t, a, "p3");
    castWith(t, "Damn", /overload/i);
    expect(t.p("p3").graveyard).not.toContain(a); expect(t.p("p3").command).not.toContain(a);
    expect([...t.p("p2").graveyard, ...t.p("p2").command]).toContain(a);
    expect(wrongOwner(t)).toEqual([]);
  });
});

describe("stolen creature killed by state-based actions", () => {
  it("lethal damage -> owner's graveyard", () => {
    const t = realTable(P4, extra); libs(t);
    const a = t.give("p2", "Fill Creature", "battlefield"); steal(t, a, "p3");
    t.lands("p1", "Mountain", 1); const c = t.give("p1", "Lightning Bolt", "hand"); turnOf(t, "p1");
    let r = t.ok({ type: "castSpell", player: "p1", cardId: c, targets: { t1: [a] } } as never);
    for (let i = 0; i < 4 && r.pending; i++) r = t.answer(r, (r.pending.kind === "choose_cast_option" ? { ids: r.pending.min ? [r.pending.options.find((o) => !/overload/i.test(o.label ?? o.id))!.id] : [] } : { yes: false }) as never);
    for (let n = 0; n < 6 && t.state.stack.length; n++) { let rr = t.resolveTop(); for (let i = 0; i < 4 && rr.pending; i++) rr = t.answer(rr, { yes: false } as never); }
    expect(t.obj(a).zone).toBe("graveyard"); expect(t.p("p2").graveyard).toContain(a); expect(t.p("p3").graveyard).not.toContain(a);
    expect(wrongOwner(t)).toEqual([]);
  });
});

describe("soak invariant: a card in a zone list of a player who is not its owner", () => {
  it("flags hand, graveyard, library, exile and command entries and stays silent when the owner matches", () => {
    for (const zone of ["hand", "graveyard", "library", "exile"] as const) {
      const t = realTable(P4, extra);
      const id = t.give("p2", "Fill Creature", zone);
      expect(wrongOwner(t)).toEqual([]);
      const s = structuredClone(t.state);
      const p2 = s.players.find((p) => p.id === "p2")!;
      p2[zone] = p2[zone].filter((x) => x !== id);
      s.players.find((p) => p.id === "p3")![zone].push(id); // listed under the wrong player
      t.state = s;
      expect(wrongOwner(t).map((v) => v.code), zone).toContain("owner_mismatch");
    }
    const t = realTable(P4, extra); const c = t.give("p2", "Fill Creature", "exile");
    const s = structuredClone(t.state); s.objects[c].isCommander = true; s.objects[c].zone = "command";
    s.players[1].exile = s.players[1].exile.filter((x) => x !== c); s.players[2].command.push(c); t.state = s;
    expect(wrongOwner(t).map((v) => v.code)).toContain("owner_mismatch");
  });
});
