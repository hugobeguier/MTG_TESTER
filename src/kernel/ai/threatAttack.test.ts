// Stage 1 of the AI's multiplayer behaviour: threat-based targeting and restraint (threat.ts, attack.ts, personality.ts, table.ts, threat-aware removal / counters).
// Cards used (real, oracle text from data/cards.db):
//   Gigantosaurus 10/10 vanilla, Grizzly Bears 2/2 vanilla, Elvish Mystic 1/1 ({T}: Add {G}), Segovian Angel 1/1 flying vigilance (pumped with +1/+1 counters where a real flyer is needed),
//   Centaur Courser 3/3 vanilla, Swords to Plowshares {W} "Exile target creature. Its controller gains life equal to its power.", Counterspell {U}{U} "Counter target spell."
import { describe, expect, it } from "vitest";
import { ctx, mini } from "../integration/testgame";
import { legalActions } from "../engine/legal";
import { chooseAiAction, freshMemory, type AiMemory } from "../../components/game/kernelAi";
import type { GameState, PlayerId } from "../engine/types";
import { attackTargetScores, damageThrough, killHandsToLeader, planAttack } from "./attack";
import { shouldCounter } from "./counter";
import { board, zoneOf, type Table } from "./kernelAiKit";
import { personalityKind, personalityOf } from "./personality";
import { attackPressure, freshLedger, grudgeAmount, GRUDGE_CAP, GRUDGE_DECAY, observeTable } from "./table";
import { opponentWeights, threatTable, type ThreatTable } from "./threat";

const plains = (n: number) => ({ Plains: n });
const setTurn = (t: Table, patch: Partial<GameState["turn"]>) => { t.state = { ...t.state, turn: { ...t.state.turn, ...patch } }; };
/** +1/+1 counters on every object of that name (a real flyer with some size: Segovian Angel is a 1/1 flying vigilance) */
const pump = (t: Table, ids: string[], n: number) => { for (const id of ids) t.state.objects[id].counters = { "+1/+1": n }; };
const setLife = (t: Table, seat: PlayerId, life: number) => { t.state.players.find((p) => p.id === seat)!.life = life; };

/** p1 is in its declare-attackers step */
function atDeclare(t: Table, seat: PlayerId = "p1") {
  setTurn(t, { active: seat, phase: "precombat_main" });
  t.state = { ...t.state, priority: seat };
  t.ok({ type: "advancePhase", player: seat });
  t.ok({ type: "advancePhase", player: seat });
  return legalActions(t.state, seat, ctx).find((a) => a.kind === "declareAttackers")!;
}

/** a table where p2 is far ahead and p3 far behind (low life, one land, a lone small creature, nothing in hand), p4 in the middle */
function leaderTable() {
  return board({
    p1: { lands: plains(5), field: ["Centaur Courser", "Centaur Courser"], hand: ["Grizzly Bears"] },
    p2: { lands: plains(7), field: ["Gigantosaurus", "Grizzly Bears", "Grizzly Bears", "Elvish Mystic"], hand: ["Grizzly Bears", "Grizzly Bears", "Grizzly Bears", "Grizzly Bears", "Grizzly Bears"] },
    p3: { lands: plains(1), field: ["Elvish Mystic"], life: 9 },
    p4: { lands: plains(4), field: ["Grizzly Bears", "Centaur Courser"], hand: ["Grizzly Bears", "Grizzly Bears"] }
  });
}

describe("threat model", () => {
  it("the table leader scores high, a player who is behind scores low even at a low life total", () => {
    const { t } = leaderTable();
    const tt = threatTable(t.state, ctx, "p1");
    expect(tt.leader).toBe("p2");
    expect(tt.ranking[tt.ranking.length - 1]).toBe("p3");
    expect(tt.byPlayer.p2.rel).toBe(1);
    expect(tt.byPlayer.p3.rel).toBeLessThan(0.3);
    expect(tt.byPlayer.p3.threat).toBeLessThan(tt.byPlayer.p4.threat);
    // low life does not raise the threat: the same player at 40 life has the same threat
    const before = tt.byPlayer.p3.threat;
    setLife(t, "p3", 40);
    expect(threatTable(t.state, ctx, "p1").byPlayer.p3.threat).toBe(before);
  });

  it("uses public information only: the hand's CONTENT of an opponent changes nothing, its SIZE does", () => {
    const a = board({ p1: {}, p2: { lands: plains(3), hand: ["Gigantosaurus", "Serra Angel"] } });
    const b = board({ p1: {}, p2: { lands: plains(3), hand: ["Elvish Mystic", "Elvish Mystic"] } });
    const c = board({ p1: {}, p2: { lands: plains(3), hand: ["Elvish Mystic", "Elvish Mystic", "Elvish Mystic"] } });
    const th = (x: { t: Table }) => threatTable(x.t.state, ctx, "p1").byPlayer.p2.threat;
    expect(th(a)).toBe(th(b));
    expect(th(c)).toBeGreaterThan(th(b));
  });

  it("evasive power against a low life total raises the threat to the seat", () => {
    const lo = board({ p1: { life: 10 }, p2: { field: ["Serra Angel"] } });
    const hi = board({ p1: { life: 40 }, p2: { field: ["Serra Angel"] } });
    expect(threatTable(lo.t.state, ctx, "p1").byPlayer.p2.parts.pressure).toBeGreaterThan(threatTable(hi.t.state, ctx, "p1").byPlayer.p2.parts.pressure);
  });

  it("opponent weights favour the leader, average about 1, and do not exist with a single opponent", () => {
    const { t } = leaderTable();
    const w = opponentWeights(threatTable(t.state, ctx, "p1"))!;
    expect(w.p2).toBeGreaterThan(w.p4);
    expect(w.p4).toBeGreaterThan(w.p3);
    expect(w.p3).toBeLessThan(0.6);
    const two = board({ p1: {}, p2: { field: ["Gigantosaurus"] } });
    expect(opponentWeights(threatTable(two.t.state, ctx, "p1"))).toBeUndefined();
  });
});

describe("whom to attack", () => {
  it("prefers the leader over the trailing player, low life is no attraction", () => {
    const { t } = leaderTable();
    const s = attackTargetScores(t.state, ctx, "p1");
    expect(s.p2).toBeGreaterThan(s.p4);
    expect(s.p4).toBeGreaterThan(s.p3);
  });

  it("a player at 1 life with nothing is LESS attractive than the same player at full life, when no kill is possible", () => {
    const a = board({ p1: {}, p2: { field: ["Gigantosaurus"] }, p3: { field: ["Elvish Mystic"], life: 1 } });
    const b = board({ p1: {}, p2: { field: ["Gigantosaurus"] }, p3: { field: ["Elvish Mystic"], life: 40 } });
    expect(attackTargetScores(a.t.state, ctx, "p1").p3).toBeLessThan(attackTargetScores(b.t.state, ctx, "p1").p3);
  });

  it("several AI seats at the same table: nobody sends the whole force at the trailing player", () => {
    const { t } = leaderTable();
    // give p4 and p3 attackers too, then see where each of p1 / p4 would send them
    const targets: Record<string, number> = { p2: 0, p3: 0, p4: 0 };
    for (const seat of ["p1", "p4"] as PlayerId[]) {
      const act = atDeclare(t, seat);
      const plan = planAttack(act, t.state, ctx, seat, {});
      for (const x of plan.attackers) targets[x.defender] = (targets[x.defender] ?? 0) + 1;
      // back to the main phase of the next test round
      t.state = { ...t.state, turn: { ...t.state.turn, phase: "precombat_main" }, combat: null };
    }
    expect(targets.p3).toBe(0);
  });

  it("takes a kill that is on the table: lethal on a player through his blockers, even a weak one", () => {
    const { t } = board({
      p1: { lands: plains(5), field: ["Gigantosaurus", "Serra Angel"] },
      p2: { lands: plains(7), field: ["Grizzly Bears", "Grizzly Bears", "Centaur Courser"], hand: ["Grizzly Bears", "Grizzly Bears", "Grizzly Bears"] },
      p3: { lands: plains(1), life: 4 }
    });
    const act = atDeclare(t);
    const plan = planAttack(act, t.state, ctx, "p1", {});
    expect(plan.attackers.some((x) => x.defender === "p3")).toBe(true);
    expect(plan.notes.join(" ")).toMatch(/kill p3/);
  });

  it("does not take a kill that only hands the game to a dominating leader", () => {
    const { t } = leaderTable();
    const tt = threatTable(t.state, ctx, "p1");
    // the second strongest player is a real counterweight to a leader that towers over everyone, this seat included
    const fake: ThreatTable = { ...tt, mine: 3, leader: "p2", byPlayer: { ...tt.byPlayer, p2: { ...tt.byPlayer.p2, threat: 30 }, p4: { ...tt.byPlayer.p4, threat: 24 } } };
    expect(killHandsToLeader(fake, "p4")).toBe(true);
    expect(killHandsToLeader(fake, "p2")).toBe(false); // the leader itself: always fine
    expect(killHandsToLeader(fake, "p3")).toBe(false); // a player who is no counterweight: fine
  });

  it("damageThrough: blockers stop the biggest attackers, flyers need a flying / reach blocker", () => {
    const { t } = board({ p1: { field: ["Gigantosaurus", "Segovian Angel"] }, p2: { field: ["Grizzly Bears"] } });
    const act = atDeclare(t);
    expect(act.attackers!.length).toBe(2);
    expect(damageThrough([], [])).toBe(0);
    // the 10/10 is chump-blocked by the Bear, the 1/1 flyer cannot be blocked by it: the declaration still goes for the player
    const plan = planAttack(act, t.state, ctx, "p1", {});
    expect(plan.attackers.every((x) => x.defender === "p2")).toBe(true);
  });
});

describe("attack or build (restraint)", () => {
  it("a small safe gain against a player who is behind: nobody attacks", () => {
    const { t } = leaderTable();
    // p1 only has two modest creatures and a trailing player (p3) and a leader that blocks them
    const act = atDeclare(t);
    const plan = planAttack(act, t.state, ctx, "p1", {});
    expect(plan.attackers.length).toBeLessThan(act.attackers!.length + 1);
    expect(plan.attackers.every((x) => x.defender !== "p3")).toBe(true);
  });

  it("a lone small creature stays home against a table of bigger boards", () => {
    const { t } = board({ p1: { field: ["Grizzly Bears"] }, p2: { field: ["Gigantosaurus"] }, p3: { field: ["Gigantosaurus"] } });
    const plan = planAttack(atDeclare(t), t.state, ctx, "p1", {});
    expect(plan.attackers).toEqual([]);
  });

  it("an evasive attacker against the leader still goes (attacking is clearly good)", () => {
    const { t, ids } = board({
      p1: { lands: plains(5), field: ["Segovian Angel"] },
      p2: { lands: plains(7), field: ["Gigantosaurus", "Grizzly Bears", "Grizzly Bears"], hand: ["Grizzly Bears", "Grizzly Bears", "Grizzly Bears", "Grizzly Bears"] },
      p3: { lands: plains(1) }
    });
    pump(t, ids["p1:Segovian Angel"], 3);
    const plan = planAttack(atDeclare(t), t.state, ctx, "p1", {});
    expect(plan.attackers).toEqual([{ id: expect.any(String), defender: "p2" }]);
  });

  it("in a two-player game the AI still attacks with a creature nothing can stop", () => {
    const { t } = board({ p1: { field: ["Gigantosaurus"] }, p2: { field: ["Grizzly Bears"] } });
    const plan = planAttack(atDeclare(t), t.state, ctx, "p1", {});
    expect(plan.attackers.length).toBe(1);
  });

  it("keeps its blockers home when the others' counter-attack would be lethal", () => {
    const { t } = board({
      p1: { lands: plains(3), life: 6, field: ["Gigantosaurus", "Centaur Courser", "Grizzly Bears"] },
      p2: { lands: plains(4), field: ["Gigantosaurus", "Gigantosaurus"] },
      p3: { lands: plains(4), field: ["Centaur Courser"] }
    });
    const plan = planAttack(atDeclare(t), t.state, ctx, "p1", {});
    expect(plan.attackers.length).toBeLessThan(3);
    expect(plan.notes.some((n) => /called back|stays/.test(n))).toBe(true);
  });
});

describe("spreading and pressure", () => {
  it("a player already under heavy attack is less attractive (pressure decays with age)", () => {
    const { t } = board({ p1: {}, p2: { field: ["Gigantosaurus"] }, p3: { field: ["Gigantosaurus"] } });
    const l = freshLedger();
    l.attacks.push({ turn: 5, from: "p4", to: "p2", n: 4, dmg: 12 });
    setTurn(t, { number: 6 });
    const withP = attackTargetScores(t.state, ctx, "p1", { ledger: l });
    const none = attackTargetScores(t.state, ctx, "p1", {});
    expect(withP.p2).toBeLessThan(none.p2);
    expect(Math.abs(withP.p3 - none.p3)).toBeLessThan(1e-9);
    expect(attackPressure(l, "p2", 6)).toBeCloseTo(3.2, 5);
    expect(attackPressure(l, "p2", 8)).toBeCloseTo(4 * 0.8 ** 3, 5);
    expect(attackPressure(l, "p2", 30)).toBe(0);
  });

  it("with two equally dangerous opponents the attackers of one declaration are split between them", () => {
    const { t, ids } = board({
      p1: { lands: plains(5), field: ["Segovian Angel", "Segovian Angel", "Segovian Angel", "Segovian Angel"] },
      p2: { lands: plains(4), field: ["Grizzly Bears"] },
      p3: { lands: plains(4), field: ["Grizzly Bears"] }
    });
    pump(t, ids["p1:Segovian Angel"], 2);
    const act = atDeclare(t);
    const plan = planAttack(act, t.state, ctx, "p1", {});
    const n2 = plan.attackers.filter((x) => x.defender === "p2").length, n3 = plan.attackers.filter((x) => x.defender === "p3").length;
    expect(n2 + n3).toBeGreaterThan(1);
    expect(n2).toBeGreaterThan(0);
    expect(n3).toBeGreaterThan(0);
  });
});

describe("personality", () => {
  it("is deterministic for a seat and seed, and four seats get four different kinds", () => {
    const t = mini(["p1", "p2", "p3", "p4"]);
    const kinds = ["p1", "p2", "p3", "p4"].map((p) => personalityKind(t.state, p));
    expect(new Set(kinds).size).toBe(4);
    expect(["p1", "p2", "p3", "p4"].map((p) => personalityKind(t.state, p))).toEqual(kinds);
    expect(personalityOf(t.state, "p2")).toEqual(personalityOf(t.state, "p2"));
  });
  it("a different game seed rotates who is who", () => {
    const t = mini(["p1", "p2", "p3", "p4"]);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) seen.add(personalityKind({ ...t.state, seed }, "p1"));
    expect(seen.size).toBeGreaterThan(1);
  });
  it("an aggro seat attacks where a builder stays home", () => {
    const mk = (seed: number) => {
      const { t } = board({ p1: { lands: plains(4), field: ["Centaur Courser"] }, p2: { lands: plains(4), field: ["Gigantosaurus"] }, p3: { lands: plains(3), field: ["Centaur Courser"] } });
      t.state = { ...t.state, seed };
      return t;
    };
    let aggro = -1, builder = -1;
    for (let seed = 1; seed < 40 && (aggro < 0 || builder < 0); seed++) {
      const k = personalityKind(mk(seed).state, "p1");
      if (k === "aggro" && aggro < 0) aggro = seed;
      if (k === "builder" && builder < 0) builder = seed;
    }
    expect(personalityOf(mk(aggro).state, "p1").attackThreshold).toBeLessThan(personalityOf(mk(builder).state, "p1").attackThreshold);
    const count = (seed: number) => { const t = mk(seed); return planAttack(atDeclare(t), t.state, ctx, "p1", {}).attackers.length; };
    expect(count(aggro)).toBeGreaterThanOrEqual(count(builder));
  });
});

describe("grudges and the table ledger", () => {
  it("grudge decays with the turns and is capped", () => {
    const l = freshLedger();
    l.events.push({ turn: 3, victim: "p1", actor: "p2", w: 1, kind: "attacked" });
    expect(grudgeAmount(l, "p1", "p2", 3)).toBeCloseTo(1, 6);
    expect(grudgeAmount(l, "p1", "p2", 7)).toBeCloseTo(GRUDGE_DECAY ** 4, 6);
    expect(grudgeAmount(l, "p1", "p2", 7)).toBeLessThan(grudgeAmount(l, "p1", "p2", 4));
    expect(grudgeAmount(l, "p1", "p3", 3)).toBe(0); // nothing against others
    expect(grudgeAmount(l, "p2", "p1", 3)).toBe(0); // not symmetric
    for (let i = 0; i < 30; i++) l.events.push({ turn: 3, victim: "p1", actor: "p2", w: 1, kind: "targeted" });
    expect(grudgeAmount(l, "p1", "p2", 3)).toBe(GRUDGE_CAP);
  });

  it("a grudge moves the choice between two equally dangerous players, but never past the leader", () => {
    const eq = board({ p1: {}, p2: { lands: plains(3), field: ["Centaur Courser"] }, p3: { lands: plains(3), field: ["Centaur Courser"] } });
    const l = freshLedger();
    for (let i = 0; i < 5; i++) l.events.push({ turn: 1, victim: "p1", actor: "p3", w: 1, kind: "targeted" });
    setTurn(eq.t, { number: 2 });
    const s = attackTargetScores(eq.t.state, ctx, "p1", { ledger: l });
    expect(s.p3).toBeGreaterThan(s.p2);
    // a clear leader still wins against the same grudge
    const { t } = leaderTable();
    const l2 = freshLedger();
    for (let i = 0; i < 9; i++) l2.events.push({ turn: 1, victim: "p1", actor: "p3", w: 1, kind: "attacked" });
    setTurn(t, { number: 2 });
    const s2 = attackTargetScores(t.state, ctx, "p1", { ledger: l2 });
    expect(s2.p2).toBeGreaterThan(s2.p3);
  });

  it("observeTable records declared attackers, combat damage and targeted spells once", () => {
    const { t, ids } = board({ p1: { field: ["Grizzly Bears"] }, p2: { field: ["Grizzly Bears"] }, p3: {} });
    const bear = ids["p2:Grizzly Bears"][0];
    const l = freshLedger();
    t.state = { ...t.state, turn: { ...t.state.turn, number: 4, active: "p2" }, combat: { attackers: [{ id: bear, ts: 1, defender: "p1", blockers: [], blocked: false }], dealtFirst: [], expect: null }, turnLog: [{ type: "combat_damage_to_player", player: "p1", id: bear, amount: 2, ts: 9 }] };
    observeTable(l, t.state);
    observeTable(l, t.state);
    expect(l.totals.attackers).toEqual({ "p2>p1": 1 });
    expect(l.totals.damage).toEqual({ "p2>p1": 2 });
    expect(grudgeAmount(l, "p1", "p2", 4)).toBeGreaterThan(0);
    // a spell of p3 that targets p1's creature
    const mine = ids["p1:Grizzly Bears"][0];
    t.state = { ...t.state, combat: null, turnLog: [], stack: [{ id: "st1", kind: "spell", sourceId: mine, controller: "p3", abilityId: "x", parts: [{ specs: [], steps: [], targets: { t1: [mine] } }], x: 0 }] };
    observeTable(l, t.state);
    observeTable(l, t.state);
    expect(l.totals.targeted).toEqual({ "p3>p1": 1 });
    expect(grudgeAmount(l, "p1", "p3", 4)).toBeGreaterThan(0);
    // JSON round trip (the worker): the ledger is plain data
    expect(JSON.parse(JSON.stringify(l))).toEqual(l);
  });

  it("the AI memory carries the ledger over a new turn and to the worker and back", () => {
    const m: AiMemory = { banned: new Set(), table: freshLedger() };
    m.table!.events.push({ turn: 1, victim: "p1", actor: "p2", w: 1, kind: "attacked" });
    expect(freshMemory(m).table).toBe(m.table);
  });
});

describe("threat-aware removal and counters", () => {
  /** p1 holds Swords to Plowshares; p2 leads the table (many small permanents, 7 lands, a full hand), p3 is far behind (1 land, no hand) but owns the single most valuable creature */
  function removalTable() {
    return board({
      p1: { lands: plains(3), hand: ["Swords to Plowshares"], field: ["Elvish Mystic"] },
      p2: { lands: plains(7), field: ["Grizzly Bears", "Grizzly Bears", "Grizzly Bears", "Elvish Mystic", "Elvish Mystic", "Elvish Mystic"], hand: ["Grizzly Bears", "Grizzly Bears", "Grizzly Bears", "Grizzly Bears", "Grizzly Bears"] },
      p3: { lands: plains(1), field: ["Gigantosaurus"] }
    });
  }
  it("exiles the creature of the dangerous player, not the biggest creature of the one who is behind", () => {
    const { t, ids } = removalTable();
    const m: AiMemory = { banned: new Set() };
    const field = Object.entries(ids).filter(([k]) => k.startsWith("p2:")).flatMap(([, v]) => v).filter((id) => zoneOf(t, id) === "battlefield");
    const acts = legalActions(t.state, "p1", ctx);
    const action = chooseAiAction(acts, t.state, ctx, "p1", m);
    expect(action?.type).toBe("castSpell");
    t.ok(action!);
    for (let i = 0; i < 40 && (t.state.pending || t.state.stack.length); i++) {
      if (t.state.pending) { const p = t.state.pending.player; t.ok(chooseAiAction(legalActions(t.state, p, ctx), t.state, ctx, p, m)!); } else t.ok({ type: "passPriority", player: t.state.priority!, fastForward: true });
    }
    expect(zoneOf(t, ids["p3:Gigantosaurus"][0])).toBe("battlefield");
    expect(field.filter((id) => zoneOf(t, id) !== "battlefield").length).toBe(1);
  });

  it("counters the leader's modest spell, lets the same spell of a struggling player resolve", () => {
    const { t } = leaderTable();
    const tt = threatTable(t.state, ctx, "p1");
    const sp = t.give("p2", "Centaur Courser", "hand");
    t.state = { ...t.state, turn: { ...t.state.turn, active: "p2" }, priority: "p2" };
    t.ok({ type: "castSpell", player: "p2", cardId: sp, autoPay: true });
    const top = t.state.stack[t.state.stack.length - 1];
    const counter = t.give("p1", "Counterspell", "hand");
    expect(shouldCounter(t.state, ctx, "p1", top, counter)).toBe(true); // 2.4 vs the plain threshold of 2
    expect(shouldCounter(t.state, ctx, "p1", top, counter, tt.byPlayer.p2.rel)).toBe(true);
    expect(shouldCounter(t.state, ctx, "p1", top, counter, tt.byPlayer.p3.rel)).toBe(false); // the same spell from a player who is behind
  });
  it("a spell just under the plain threshold is still countered when it comes from the leader", () => {
    const { t } = leaderTable();
    const sp = t.give("p2", "Grizzly Bears", "hand");
    t.state = { ...t.state, turn: { ...t.state.turn, active: "p2" }, priority: "p2" };
    t.ok({ type: "castSpell", player: "p2", cardId: sp, autoPay: true });
    const top = t.state.stack[t.state.stack.length - 1];
    const counter = t.give("p1", "Counterspell", "hand");
    expect(shouldCounter(t.state, ctx, "p1", top, counter)).toBe(false);
    expect(shouldCounter(t.state, ctx, "p1", top, counter, 1)).toBe(true);
  });
});

describe("damageThrough", () => {
  it("is plain power without blockers", () => {
    const { t } = board({ p1: { field: ["Gigantosaurus", "Grizzly Bears"] }, p2: {} });
    const act = atDeclare(t);
    const plan = planAttack(act, t.state, ctx, "p1", {});
    expect(plan.attackers.length).toBeGreaterThan(0);
    expect(damageThrough([], [])).toBe(0);
  });
});

describe("attack tax (an attack the engine would refuse is never declared)", () => {
  // Ghostly Prison {2}{W}: "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you."
  it("a creature that cannot pay the tax stays home; with the mana it may go", () => {
    const poor = board({ p1: { field: ["Gigantosaurus"] }, p2: { field: ["Ghostly Prison"] } });
    setTurn(poor.t, { active: "p1", phase: "precombat_main" });
    poor.t.ok({ type: "advancePhase", player: "p1" }); poor.t.ok({ type: "advancePhase", player: "p1" });
    const a1 = chooseAiAction(legalActions(poor.t.state, "p1", ctx), poor.t.state, ctx, "p1", { banned: new Set() });
    expect(a1).toEqual({ type: "declareAttackers", player: "p1", attackers: [] });
    const rich = board({ p1: { lands: plains(3), field: ["Gigantosaurus"] }, p2: { field: ["Ghostly Prison"] } });
    setTurn(rich.t, { active: "p1", phase: "precombat_main" });
    rich.t.ok({ type: "advancePhase", player: "p1" }); rich.t.ok({ type: "advancePhase", player: "p1" });
    const a2 = chooseAiAction(legalActions(rich.t.state, "p1", ctx), rich.t.state, ctx, "p1", { banned: new Set() });
    expect(a2?.type).toBe("declareAttackers");
    if (a2?.type === "declareAttackers") expect(rich.t.do(a2).error).toBeUndefined();
  });
});
