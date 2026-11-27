// Chaos Warp (and every spell whose later steps follow a move a commander replacement can redirect): the rest of the spell still happens.
// Ruling (CR 903.9b + the card text): the commander replacement only changes where THAT card goes. "The owner shuffles it into their library, then reveals
// the top card of their library; if it's a permanent card they put it onto the battlefield" is still carried out in full (the owner still shuffles; the
// reveal and the put still happen), and the reveal is made by the OWNER of the target, publicly.
import { describe, expect, it } from "vitest";
import { filler } from "./famkit";
import { realTable } from "./testdb";
import type { Table } from "./testkit";
import type { GameEvent } from "./types";
import { eventsFor } from "./view";

const extra = { "Fill Artifact": filler("Fill Artifact", ["artifact"], 0, 0), "Fill Creature": filler("Fill Creature", ["creature"], 2, 2) };
const P4 = ["p1", "p2", "p3", "p4"];
const turnOf = (t: Table, p: string) => { t.state = { ...t.state, turn: { ...t.state.turn, active: p }, priority: p, stack: [], passes: [], pending: null as never }; };

/** cast Chaos Warp at `target`, answering every question from `answers` (default no); returns who was asked and every event */
function warp(t: Table, caster: string, target: string, answers: unknown[] = []) {
  const c = t.give(caster, "Chaos Warp", "hand");
  turnOf(t, caster);
  const asked: string[] = []; const events: GameEvent[] = [];
  let res = t.ok({ type: "castSpell", player: caster, cardId: c, targets: { t1: [target] } } as never);
  const drain = () => { events.push(...res.events); for (let i = 0; i < 8 && res.pending; i++) { asked.push(res.pending.player + ":" + res.pending.kind); res = t.answer(res, (answers.shift() ?? { yes: false }) as never); events.push(...res.events); } };
  drain();
  for (let n = 0; n < 6 && t.state.stack.length; n++) { res = t.resolveTop(); drain(); }
  return { asked, events };
}
/** p2 owns a commander on the battlefield; p2's library is exactly `lib` (so the shuffle is deterministic) */
function setup(lib: string[], opts: { commander?: boolean; owner?: string } = {}) {
  const owner = opts.owner ?? "p2";
  const t = realTable(P4, extra);
  for (const p of P4) if (p !== owner) for (let i = 0; i < 4; i++) t.give(p, "Forest", "library");
  const cmd = t.give(owner, "Fill Creature", "battlefield");
  if (opts.commander !== false) t.state.objects[cmd].isCommander = true;
  const ids = lib.map((n) => t.give(owner, n, "library"));
  t.lands("p1", "Mountain", 3);
  return { t, cmd, ids, owner };
}
const reveals = (ev: GameEvent[]) => ev.filter((e) => e.type === "reveal");

describe("Chaos Warp on a commander", () => {
  it("owner chooses the command zone: still reveals the top card and a permanent enters under the owner's control, with ETB triggers", () => {
    const { t, cmd, ids } = setup(["Fill Creature"]);
    t.give("p2", "Echo Watcher", "battlefield"); // whenever a creature enters, its controller gains 1 life
    const life = t.p("p2").life;
    const { asked, events } = warp(t, "p1", cmd, [{ yes: true }]);
    expect(asked).toEqual(["p2:choose_yes_no"]);
    expect(t.obj(cmd).zone).toBe("command");
    expect(t.obj(ids[0]).zone).toBe("battlefield");
    expect(t.obj(ids[0]).controller).toBe("p2");
    expect(t.p("p2").life).toBe(life + 1);
    const rv = reveals(events);
    expect(rv).toHaveLength(1);
    expect(rv[0].player).toBe("p2");
    expect(rv[0].names).toEqual(["Fill Creature"]);
  });
  it("owner declines: the commander is shuffled in; with it alone in the library it is the revealed top card and enters the battlefield", () => {
    const { t, cmd } = setup([]);
    const { asked, events } = warp(t, "p1", cmd, [{ yes: false }]);
    expect(asked[0]).toBe("p2:choose_yes_no");
    expect(reveals(events).map((e) => e.player)).toEqual(["p2"]);
    expect(t.obj(cmd).zone).toBe("battlefield");
    expect(t.obj(cmd).controller).toBe("p2");
    expect(t.p("p2").library).toEqual([]);
  });
  it("owner declines with other cards in the library: the revealed card is one of the two and enters if it is a permanent", () => {
    const { t, cmd, ids } = setup(["Fill Creature", "Fill Creature"]);
    const { events } = warp(t, "p1", cmd, [{ yes: false }]);
    expect(reveals(events)).toHaveLength(1);
    const onBf = [cmd, ...ids].filter((i) => t.obj(i).zone === "battlefield");
    expect(onBf).toHaveLength(1);
    expect(t.p("p2").library).toHaveLength(2);
  });
  it("top card is a nonpermanent: revealed (public), stays on top", () => {
    const { t, cmd, ids } = setup(["Lightning Bolt"]);
    const { events } = warp(t, "p1", cmd, [{ yes: true }]);
    expect(reveals(events)).toHaveLength(1);
    expect(reveals(events)[0].names).toEqual(["Lightning Bolt"]);
    expect(t.obj(ids[0]).zone).toBe("library");
    expect(t.obj(cmd).zone).toBe("command");
    // public: every other seat's event feed keeps the card's name
    for (const seat of P4) expect(reveals(eventsFor(t.state, seat, events))[0].names).toEqual(["Lightning Bolt"]);
  });
  it("top card is a land: it enters the battlefield under its owner", () => {
    const { t, cmd, ids } = setup(["Forest"]);
    warp(t, "p1", cmd, [{ yes: true }]);
    expect(t.obj(ids[0]).zone).toBe("battlefield");
    expect(t.obj(ids[0]).controller).toBe("p2");
  });
  it("empty library after the shuffle: nothing is revealed and nothing breaks", () => {
    const { t, cmd } = setup([]);
    const { events } = warp(t, "p1", cmd, [{ yes: true }]);
    expect(t.obj(cmd).zone).toBe("command");
    expect(reveals(events)).toHaveLength(0);
    expect(t.state.pending).toBeNull();
  });
  it("top card is an Aura: it chooses a host as it enters (not cast)", () => {
    const { t, cmd, ids } = setup(["Vanishing"]);
    const bear = t.give("p3", "Fill Creature", "battlefield");
    const { asked } = warp(t, "p1", cmd, [{ yes: true }, { ids: [bear] }]);
    expect(t.obj(ids[0]).zone).toBe("battlefield");
    expect(asked.length).toBeGreaterThanOrEqual(1);
    expect(t.obj(ids[0]).attachedTo).toBeTruthy();
  });
  it("target is a token: it is shuffled away (ceases to exist) and the owner still reveals", () => {
    const { t, cmd: tok, ids } = setup(["Forest"], { commander: false });
    t.state.objects[tok].token = { name: "Soldier", types: ["creature"], subtypes: ["Soldier"], colors: ["white"], power: 1, toughness: 1, keywords: [] } as never;
    const { events } = warp(t, "p1", tok);
    expect(t.p("p2").library).not.toContain(tok);
    expect(t.state.battlefield).not.toContain(tok);
    expect(reveals(events)).toHaveLength(1);
    expect(t.obj(ids[0]).zone).toBe("battlefield");
  });
  it("someone else's non-commander permanent: its owner reveals, no question", () => {
    const { t, cmd, ids } = setup(["Fill Creature"], { commander: false });
    const { asked, events } = warp(t, "p1", cmd);
    expect(asked).toEqual([]);
    expect(reveals(events)[0].player).toBe("p2");
    expect(t.obj(ids[0]).zone).toBe("battlefield");
  });
  it("own permanent (the caster's own commander): the caster is asked, reveals, the permanent enters", () => {
    const { t, cmd, ids } = setup(["Fill Creature"], { owner: "p1" });
    const { asked, events } = warp(t, "p1", cmd, [{ yes: true }]);
    expect(asked).toEqual(["p1:choose_yes_no"]);
    expect(reveals(events)[0].player).toBe("p1");
    expect(t.obj(ids[0]).zone).toBe("battlefield");
  });
  it("stolen commander (controlled by p3, owned by p2): the OWNER is asked and reveals", () => {
    const { t, cmd, ids } = setup(["Fill Creature"]);
    t.state.objects[cmd].controller = "p3";
    const { asked, events } = warp(t, "p1", cmd, [{ yes: true }]);
    expect(asked).toEqual(["p2:choose_yes_no"]);
    expect(t.obj(cmd).zone).toBe("command");
    expect(reveals(events)[0].player).toBe("p2");
    expect(t.obj(ids[0]).zone).toBe("battlefield");
    expect(t.obj(ids[0]).controller).toBe("p2");
  });
});

// ---- sweep: removal / tutor / sacrifice cards whose later steps follow a move a commander replacement can redirect.
// Control world: the target is an ordinary permanent. Commander world: the same target is a commander and its owner answers "yes" to the command-zone
// question. Everything except the target card itself (life, every other card's zone, tokens, delayed triggers) must be identical.
const omni = filler("Fill Omni", ["artifact", "enchantment", "creature"], 3, 3);
const SWEEP: Array<{ card: string; zone?: "hand"; target?: boolean }> = [
  { card: "Swords to Plowshares" }, { card: "Path to Exile" }, { card: "Parting Gust" }, { card: "Anguished Unmaking" }, { card: "Assassin's Trophy" },
  { card: "Beast Within" }, { card: "Fateful Absence" }, { card: "Feed the Swarm" }, { card: "Generous Gift" }, { card: "Infernal Grasp" },
  { card: "Invoke the Divine" }, { card: "Withering Torment" }, { card: "Maelstrom Pulse" }, { card: "Chaos Warp" },
  { card: "Ravenous Chupacabra" }, { card: "Plaguecrafter" }
];
function world(card: string, commander: boolean) {
  const t = realTable(P4, { ...extra, "Fill Omni": omni });
  for (const p of P4) for (const n of ["Forest", "Plains", "Forest", "Swamp", "Mountain"]) t.give(p, n, "library");
  const tgt = t.give("p2", "Fill Omni", "battlefield");
  if (commander) t.state.objects[tgt].isCommander = true;
  t.give("p1", "Fill Creature", "battlefield");
  for (const n of ["Plains", "Swamp", "Forest", "Island", "Mountain"]) for (let i = 0; i < 2; i++) t.give("p1", n, "battlefield");
  const c = t.give("p1", card, "hand");
  turnOf(t, "p1");
  const events: GameEvent[] = [];
  const drive = (res: ReturnType<Table["do"]>) => {
    events.push(...res.events);
    for (let i = 0; i < 40; i++) {
      const p = t.state.pending;
      if (p) {
        const cmdq = /command zone/i.test(p.prompt.title);
        const pick = p.options.some((o) => o.id === tgt) ? [tgt] : p.options.slice(0, Math.max(p.min, 1)).map((o) => o.id);
        const choice = p.numeric ? { number: p.min } : p.kind === "choose_yes_no" ? { yes: cmdq ? true : false } : { ids: pick };
        events.push(...t.ok({ type: "answerDecision", player: p.player, decisionId: p.id, choice } as never).events);
      } else if (t.state.stack.length && t.state.priority) events.push(...t.ok({ type: "passPriority", player: t.state.priority }).events);
      else break;
    }
  };
  drive(t.ok({ type: "castSpell", player: "p1", cardId: c, ...(/Chupacabra|Plaguecrafter/.test(card) ? {} : { targets: { t1: [tgt] } }), autoPay: true } as never));
  return { t, tgt, events };
}
/** everything but the target card, as comparable data */
function snapshot(t: Table, tgt: string) {
  const objs = Object.values(t.state.objects).filter((o) => o.id !== tgt).map((o) => `${o.cardName}|${o.owner}|${o.controller}|${o.zone}|${o.token ? "token" : ""}`).sort();
  return { life: t.state.players.map((p) => p.life), objs, delayed: (t.state.delayedTriggers ?? []).length, lost: t.state.players.map((p) => !!p.hasLost) };
}
describe("sweep: follow-on steps still run when a commander replacement redirects the first move", () => {
  for (const { card } of SWEEP) {
    it(card, () => {
      const ctl = world(card, false), cmd = world(card, true);
      // the spell has to have done something in the control world, or this comparison proves nothing
      expect(ctl.t.obj(ctl.tgt)?.zone, `${card} control: the target left the battlefield`).not.toBe("battlefield");
      expect(snapshot(cmd.t, cmd.tgt)).toEqual(snapshot(ctl.t, ctl.tgt));
      expect(cmd.t.obj(cmd.tgt).zone).not.toBe("battlefield");
    });
  }
  it("Aminatou -1 on a commander: exiled, then returned under its owner's control; no replacement question (it is a state-based action afterwards)", () => {
    const t = realTable(P4, extra);
    for (const p of P4) for (let i = 0; i < 3; i++) t.give(p, "Forest", "library");
    const am = t.give("p1", "Aminatou, the Fateshifter", "battlefield"); t.state.objects[am].counters = { loyalty: 5 };
    const cmd = t.give("p1", "Fill Creature", "battlefield"); t.state.objects[cmd].isCommander = true;
    turnOf(t, "p1");
    let res = t.ok({ type: "activateAbility", player: "p1", sourceId: am, abilityId: "a2", targets: { t1: [cmd] } } as never);
    const asked: string[] = [];
    for (let i = 0; i < 10; i++) { if (res.pending) { asked.push(res.pending.prompt.title); res = t.answer(res, { yes: false } as never); } else if (t.state.stack.length) res = t.resolveTop(); else break; }
    const back = Object.values(t.state.objects).find((o) => o.isCommander);
    expect(back?.zone).toBe("battlefield");
    expect(back?.controller).toBe("p1");
    expect(asked).toEqual([]);
  });
});
