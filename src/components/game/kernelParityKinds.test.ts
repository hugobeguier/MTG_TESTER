// PARITY for the prompt kinds a friend can be asked: numbers / X, modes, cast options, pay-or-not, library search, assign damage / mana / counters, order triggers,
// the commander cast. Both tables start from the same position (kernelParityKit.ts); the same actions run on both; at every step the friend's table data and the engine
// state equal solo's; the prompt is answered through the table's own entry points (answer / boardPick clicks / doOption / tableProps) on both and the states must match again.
import { describe, expect, it } from "vitest";
import type { Step } from "@/kernel/schema";
import { ctxOf, realTable } from "@/kernel/engine/testdb";
import { famCards, mk, sorcery } from "@/kernel/engine/famkit";
import { lookup as testLookup } from "@/kernel/engine/testkit";
import { mulberry, pickAction } from "@/kernel/integration/randomPlay";
import type { LegalAction } from "@/kernel/engine/legal";
import type { DecisionView } from "@/kernel/integration/tableState";
import { pairFromState, strip, type Pair } from "./kernelParityKit";
import { classifyDecision, splitModel } from "./kernelDecisionView";
import type { KernelTableSource } from "./kernelTableSource";

type T = ReturnType<typeof realTable>;
const eq = (a: unknown, m: string) => expect(a, m);

function scene(extra: Record<string, any>, setup: (t: T) => void) {
  const t = realTable(["p1", "p2"], { ...famCards, ...extra });
  setup(t);
  t.state = { ...t.state, turn: { ...t.state.turn, active: "p2", number: 2 }, priority: "p2", passes: [] };
  return { t, p: pairFromState(t.state, ctxOf(t) as never) };
}

/** play both sides forward with the same (deterministic) choices until `until` holds; `first` is the one deliberate action (the cast), everything else is a pass / the default answer / a mana tap */
function advance(p: Pair, until: () => boolean, first?: (acts: LegalAction[]) => LegalAction | undefined, max = 60): void {
  const rng = mulberry(1);
  let used = !first;
  for (let i = 0; i < max; i++) {
    p.same(`advance ${i}`, eq);
    if (until()) return;
    const actor = p.soloKs.actor!;
    const acts = p.soloKs.legal(actor);
    let act = undefined as ReturnType<typeof pickAction>;
    if (!used && !p.soloKs.state.pending) { const a = first!(acts); if (a) { act = a.action; used = true; } }
    if (!act) {
      const mana = p.soloKs.state.pending?.kind === "pay_mana" ? acts.find((a) => a.kind === "activateAbility" && a.isMana) : undefined;
      act = mana?.action ?? (p.soloKs.state.pending ? pickAction(acts, rng, p.soloKs.state) : (acts.find((a) => a.kind === "passPriority") ?? acts[0]).action);
    }
    expect(act, "an action to take").toBeTruthy();
    const r1 = p.soloKs.dispatch(actor, act!), r2 = p.mpKs.dispatch(actor, act!);
    expect(r2.ok, `advance ${i} same result`).toBe(r1.ok);
  }
  throw new Error("never reached the wanted prompt; pending=" + JSON.stringify(p.soloKs.state.pending?.kind));
}
const pendingKind = (p: Pair, kind: string) => () => p.soloKs.state.pending?.kind === kind && p.soloKs.state.pending.player === "p2";
const cast = (name: string) => (acts: LegalAction[]) => acts.find((a) => a.kind === "castSpell" && new RegExp(name).test(a.label));
const dec = (p: Pair): DecisionView => p.solo.table().decision!;

/** answer the open prompt through the TABLE on both sides (`how` gets the source) and require the same outcome */
function answerBoth(p: Pair, label: string, how: (c: KernelTableSource, d: DecisionView) => unknown): void {
  const d = dec(p);
  expect(p.src.table().decision, label + " same prompt").toEqual(d);
  const r1 = how(p.solo, d), r2 = how(p.src, d);
  expect(r2, label + " same result").toEqual(r1);
  p.same(label + " after answer", eq);
}

/** minimal answer: through the board pick when the prompt is board-clickable, else the dialog's answer */
const minimal = (c: KernelTableSource, d: DecisionView): boolean => {
  if (d.numeric || d.kind === "choose_number" || d.kind === "choose_x") return c.answer(d.id, { number: Math.max(d.min, Math.min(d.max, 1)) });
  if (d.kind === "choose_yes_no" || d.kind === "pay_unless") return c.answer(d.id, { yes: false });
  if (classifyDecision(d).board && !c.paying()) {
    const want = d.options.slice(0, Math.max(0, d.min));
    for (const o of want) { if (o.seatId) c.boardPick()!.onToggleSeat(o.seatId); else c.boardPick()!.onToggleCard(o.card!.id); }
    if (!c.boardPick()!.canConfirm) return false;
    c.boardPick()!.onConfirm(); return true;
  }
  return c.answer(d.id, { ids: d.options.slice(0, Math.max(0, d.min)).map((o) => o.id) });
};
const split = (c: KernelTableSource, d: DecisionView): boolean => {
  const m = splitModel(d); let left = m.total ?? m.min ?? 0; const assign: Record<string, number> = {};
  for (const id of m.ids) { const v = Math.min(m.caps[id] ?? left, left); if (v > 0) assign[id] = v; left -= v; }
  return c.answer(d.id, { assign });
};

const countSpell = sorcery("Count Spell", "{U}", [
  { kind: "choose", id: "n1", choice: "number", min: 0, max: 3 } as Step,
  { kind: "draw_cards", amount: { ref: "step_result", step: "n1" }, who: "you" } as Step
]);
const lands = (t: T, owner: string, name: string, n: number) => { for (let i = 0; i < n; i++) t.give(owner, name, "battlefield"); };

describe("prompt kinds: friend table == solo table", () => {
  it("choose_number (Count Spell)", () => {
    const { p } = scene({ "Count Spell": countSpell }, (t) => { lands(t, "p2", "Island", 1); t.give("p2", "Count Spell", "hand"); for (const n of ["Fill A", "Fill B", "Fill C", "Fill D"]) t.give("p2", n, "library"); });
    advance(p, pendingKind(p, "choose_number"), cast("Count Spell"));
    answerBoth(p, "choose_number", minimal);
  });

  it("choose_x (Fireball Lite) and its target", () => {
    const { p } = scene({ "Fireball Lite": testLookup("Fireball Lite")! }, (t) => { lands(t, "p2", "Mountain", 4); t.give("p2", "Fireball Lite", "hand"); });
    advance(p, () => ["choose_x", "choose_targets", "cast_target_player"].includes(p.soloKs.state.pending?.kind ?? "") && p.soloKs.state.pending!.player === "p2", cast("Fireball Lite"));
    for (let i = 0; i < 3 && p.soloKs.state.pending && p.soloKs.state.pending.kind !== "choose_x"; i++) answerBoth(p, "target " + i, minimal);
    if (p.soloKs.state.pending?.kind === "choose_x") answerBoth(p, "choose_x", minimal);
  });

  it("choose_modes (Valorous Stance) and its target", () => {
    const { p } = scene({}, (t) => { lands(t, "p2", "Plains", 2); t.give("p2", "Valorous Stance", "hand"); t.give("p1", "Gravecrawler", "battlefield"); });
    advance(p, pendingKind(p, "choose_modes"), cast("Valorous Stance"));
    answerBoth(p, "choose_modes", minimal);
    for (let i = 0; i < 2 && p.soloKs.state.pending?.kind === "choose_targets"; i++) answerBoth(p, "mode target", minimal);
  });

  it("choose_cast_option (Tear Asunder kicker)", () => {
    const { p } = scene({}, (t) => { lands(t, "p2", "Forest", 2); lands(t, "p2", "Swamp", 2); t.give("p2", "Tear Asunder", "hand"); t.give("p1", "Sol Ring", "battlefield"); t.give("p1", "Gravecrawler", "battlefield"); });
    advance(p, pendingKind(p, "choose_cast_option"), cast("Tear Asunder"));
    answerBoth(p, "choose_cast_option", minimal);
  });

  it("pay_unless (Esper Sentinel taxing the friend's noncreature spell)", () => {
    const { p } = scene({}, (t) => { t.give("p1", "Esper Sentinel", "battlefield"); lands(t, "p2", "Island", 2); t.give("p2", "Brainstorm", "hand"); for (let i = 0; i < 5; i++) t.give("p1", "Island", "library"); });
    advance(p, pendingKind(p, "pay_unless"), cast("Brainstorm"));
    answerBoth(p, "pay_unless", minimal);
  });

  it("library search (Rampant Growth): the library cards are listed in the dialog, same answer", () => {
    const { p } = scene({}, (t) => { lands(t, "p2", "Forest", 2); t.give("p2", "Rampant Growth", "hand"); for (let i = 0; i < 4; i++) t.give("p2", "Forest", "library"); t.give("p2", "Island", "library"); });
    advance(p, () => p.soloKs.state.pending?.player === "p2" && p.soloKs.state.pending.kind === "choose_cards", cast("Rampant Growth"));
    const d = dec(p);
    expect(classifyDecision(d).board).toBe(false);
    expect(p.src.boardPick()).toBeUndefined();
    answerBoth(p, "search", minimal);
  });

  it("assign_counters (a permanent with two kinds of counters)", () => {
    const some = sorcery("Strip Some", "{1}", [{ kind: "remove_counters", on: "t1", counterKind: "any", amount: 1, saveAs: "moved" } as Step], [{ id: "t1", what: "object", filter: { zone: "battlefield" }, count: { min: 1, max: 1 } }]);
    const { p } = scene({ "Strip Some": some }, (t) => { lands(t, "p2", "Plains", 1); t.give("p2", "Strip Some", "hand"); t.give("p2", "Llanowar Elves", "battlefield", { counters: { a: 1, b: 1 } }); });
    advance(p, () => p.soloKs.state.pending?.kind === "assign_counters", cast("Strip Some"));
    answerBoth(p, "assign_counters", split);
  });

  it("choose_number + tokens on the board + assign_mana (Hazel of the Rootbloom)", () => {
    const squirrel = { name: "Squirrel", types: ["creature"], subtypes: ["Squirrel"], colors: ["green"], power: 1, toughness: 1, keywords: [] as string[] };
    const { p } = scene({}, (t) => {
      const h = t.give("p2", "Hazel of the Rootbloom", "battlefield"); t.obj(h).controlledSince = -1;
      for (let i = 0; i < 3; i++) { const id = t.give("p2", "Fill A", "battlefield"); t.obj(id).token = structuredClone(squirrel) as never; t.obj(id).controlledSince = -1; }
    });
    const hazel = [...p.soloKs.state.battlefield].find((id) => p.soloKs.state.objects[id].cardName === "Hazel of the Rootbloom")!;
    const rs = [p.soloKs, p.mpKs].map((ks) => ks.dispatch("p2", { type: "activateAbility", player: "p2", sourceId: hazel, abilityId: "a1" } as never));
    expect(rs[0].ok).toBe(true); expect(rs[1].ok).toBe(true);
    p.same("activated", eq);
    expect(p.soloKs.state.pending?.kind).toBe("choose_number");
    answerBoth(p, "choose_number", (c, d) => c.answer(d.id, { number: 2 }));
    expect(p.soloKs.state.pending?.kind).toBe("choose_cards");
    expect(classifyDecision(dec(p)).board).toBe(true); // tokens on the board: clicked, not listed
    answerBoth(p, "choose tokens on the board", (c, d) => { // identical tokens are ONE stack on the table: each click on it adds one more member
      for (let i = 0; i < 6 && !c.boardPick()!.canConfirm; i++) c.boardPick()!.onToggleCard(c.boardPick()!.legalCardIds[0]);
      expect(c.boardPick()!.canConfirm, "enough tokens picked for " + d.min).toBe(true); c.boardPick()!.onConfirm(); return true; });
    expect(p.soloKs.state.pending?.kind).toBe("assign_mana");
    answerBoth(p, "assign_mana", split);
  });

  it("order_triggers (several triggers at once)", () => {
    const watcher = mk("Echo Watcher", { manaCost: "{1}", types: ["creature"], subtypes: ["Spirit"], power: 1, toughness: 1 }, [{ id: "a1", kind: "triggered", text: "Whenever a creature enters the battlefield, you gain 1 life.", trigger: { event: "etb", subject: { types: ["creature"] } }, steps: [{ kind: "life_change", lifeDelta: 1, who: "you" }] } as never]);
    const { p } = scene({ "Echo Watcher": watcher }, (t) => { for (let i = 0; i < 3; i++) t.give("p2", "Echo Watcher", "battlefield"); lands(t, "p2", "Swamp", 2); t.give("p2", "Gravecrawler", "hand"); });
    advance(p, pendingKind(p, "order_triggers"), cast("Gravecrawler"));
    answerBoth(p, "order_triggers", (c, d) => c.answer(d.id, { ids: [...d.options].reverse().map((o) => o.id) }));
  });

  it("assign_damage: the friend attacks, the host double-blocks, the friend divides the damage", () => {
    const { p } = scene({}, (t) => { t.give("p2", "Gravecrawler", "battlefield", { fresh: false }); t.give("p1", "Undead Augur", "battlefield"); t.give("p1", "Undead Augur", "battlefield"); });
    let g = 0;
    while (p.soloKs.state.combat?.expect?.kind !== "attackers" && g++ < 20) { const who = p.soloKs.actor!; const a = p.soloKs.legal(who).find((x) => x.kind === "passPriority")!; for (const ks of [p.soloKs, p.mpKs]) ks.dispatch(who, a.action!); }
    const att = p.soloKs.legal("p2").find((x) => x.kind === "declareAttackers")!.attackers![0];
    for (const ks of [p.soloKs, p.mpKs]) ks.dispatch("p2", { type: "declareAttackers", player: "p2", attackers: [{ id: att.id, defender: "p1" }] });
    for (let i = 0; i < 6 && p.soloKs.state.combat?.expect?.kind !== "blockers"; i++) { const who = p.soloKs.actor!; const a = p.soloKs.legal(who).find((x) => x.kind === "passPriority")!; for (const ks of [p.soloKs, p.mpKs]) ks.dispatch(who, a.action!); }
    const bl = p.soloKs.legal("p1").find((x) => x.kind === "declareBlockers")!.blockers!;
    for (const ks of [p.soloKs, p.mpKs]) ks.dispatch("p1", { type: "declareBlockers", player: "p1", blocks: bl.map((b) => ({ blocker: b.id, attacker: att.id })) });
    advance(p, pendingKind(p, "assign_damage"), undefined, 40);
    answerBoth(p, "assign_damage", split);
  });

  it("commander cast: the command-zone cast offered and made through the table", () => {
    const { p } = scene({}, (t) => { lands(t, "p2", "Swamp", 3); const id = t.give("p2", "Gravecrawler", "command" as never); t.obj(id).isCommander = true; });
    p.same("start", eq);
    const cmd = strip(p.solo.commanderCast()) as { castable: boolean; cardId?: string };
    expect(strip(p.src.commanderCast())).toEqual(cmd);
    expect(cmd.castable, JSON.stringify(cmd)).toBe(true);
    const act = p.soloKs.legal("p2").find((a) => a.kind === "castSpell" && a.zone === "command");
    expect(act, "a command-zone cast action").toBeTruthy();
    for (const c of [p.solo, p.src] as KernelTableSource[]) expect(c.doOption(act!.id)).toBe(true);
    p.same("commander cast", eq);
    expect(p.mpKs.state.stack.length > 0 || p.mpKs.state.pending?.kind === "pay_mana").toBe(true);
  });
});
