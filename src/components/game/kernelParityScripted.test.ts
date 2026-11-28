// PARITY on hand-built positions: targets, combat declarations (friend attacking / blocking), a split-pick spell and a free-text list. Both tables start from the same
// position; the same actions are applied to both; at every step the friend's table data must equal the solo table's, and answers given through the friend's table
// (board-pick clicks, the blocker intents) must leave the engine in the same state as the same clicks solo.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { DEFAULT_STOP_SETTINGS } from "@/lib/priorityStops";
import { KernelGameController } from "./kernelController";
import { KernelSeatGroup } from "./kernelSeats";
import { RemoteKernelSource } from "./remoteKernelSource";
import type { KernelTableSource } from "./kernelTableSource";

const strip = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "function" ? undefined : x)));

function pair(setup: (t: ReturnType<typeof mini>) => void, active: "p1" | "p2") {
  const t = mini(["p1", "p2"], { phase: "precombat_main" });
  for (let i = 0; i < 8; i++) { t.give("p1", "Swamp", "library"); t.give("p2", "Swamp", "library"); }
  setup(t);
  t.state = { ...t.state, turn: { ...t.state.turn, active, number: active === "p2" ? 2 : 1 }, priority: active, passes: [] };
  const seats = { p1: { kind: "human" as const }, p2: { kind: "human" as const } };
  const soloKs = KernelSession.fromState(structuredClone(t.state), { ctx, seats } as never);
  const mpKs = KernelSession.fromState(structuredClone(t.state), { ctx, seats } as never);
  const solo = new KernelGameController(soloKs, { human: "p2", pace: () => 0, stops: { ...DEFAULT_STOP_SETTINGS, fullControl: false } });
  const group = new KernelSeatGroup(mpKs, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "g" }], base: { pace: () => 0 } });
  group.setConnectedSlots(["g"]);
  let rev = 1; let n = 0;
  const snap = () => JSON.parse(JSON.stringify({ ...group.snapshotFor("g"), rev: ++rev }));
  const src: RemoteKernelSource = new RemoteKernelSource(snap(), (name, args) => { group.handleIntent("g", name, args, ++n); src.apply(snap()); });
  const sync = () => { solo.externalChange(); group.host.externalChange(); for (const c of group.controllers()) c.externalChange(); src.apply(snap()); };
  const project = (s: KernelTableSource) => {
    const tb = s.table();
    const ids = Object.keys(soloKs.state.objects).map((id) => soloKs.legacyIdOf(id) ?? id);
    return strip({ decision: tb.decision, pendingAction: tb.pendingAction, waitingFor: tb.waitingFor, declaring: tb.declaring, seats: tb.session.seats.map((x) => [x.id, x.board.hand.map((c) => c.id), x.board.battlefield.map((c) => [c.id, c.tapped, c.attacking, c.blocking])]),
      pick: s.boardPick(), paying: s.paying(), hints: s.handHints(), cmd: s.commanderCast(), actions: ids.map((id) => [id, s.cardActions(id)]), combat: s.combatProps(), stackFeed: s.stackFeed().map((x: any) => x.id), phase: s.turnPhase() });
  };
  const same = (label: string) => { sync(); expect(project(src), label).toEqual(project(solo)); expect(mpKs.state, label + " (state)").toEqual(soloKs.state); };
  const both = (pred: (a: any) => boolean, label: string) => {
    const actor = soloKs.actor!;
    const a = soloKs.legal(actor).find(pred);
    expect(a, `${label}: legal action`).toBeTruthy();
    const r1 = soloKs.dispatch(actor, a!.action!), r2 = mpKs.dispatch(actor, a!.action!);
    expect(r2.ok, label).toBe(r1.ok);
    same(label);
  };
  return { soloKs, mpKs, solo, src, group, same, both, sync, project };
}

describe("scripted parity", () => {
  it("target pick: Go for the Throat on a creature, answered by clicking the board", () => {
    const p = pair((t) => { t.give("p2", "Swamp", "battlefield"); t.give("p2", "Swamp", "battlefield"); t.give("p2", "Go for the Throat", "hand"); t.give("p1", "Undead Augur", "battlefield"); }, "p2");
    p.same("start");
    p.both((a) => a.kind === "castSpell" && /Go for the Throat/.test(a.label), "cast");
    for (let i = 0; i < 6 && p.soloKs.state.pending?.kind !== "choose_targets"; i++) p.both((a) => a.kind === "activateAbility" && a.isMana || a.kind === "answerDecision" || a.kind === "passPriority", "pay " + i);
    const d = p.solo.table().decision;
    expect(d?.kind, "the target prompt opened").toBe("choose_targets");
    {
      expect(p.src.table().decision).toEqual(d);
      // "Show list" / back to the board is the same toggle on both sides
      for (const c of [p.solo, p.src]) c.showList(d!.id, true);
      p.same("list view"); expect(p.src.boardPick()).toBeUndefined();
      for (const c of [p.solo, p.src]) c.showList(d!.id, false);
      p.same("board view");
      for (const c of [p.solo, p.src]) { const pick = c.boardPick()!; expect(pick).toBeTruthy(); c.boardPick()!.onToggleCard(pick.legalCardIds[0]); expect(c.boardPick()!.canConfirm).toBe(true); c.boardPick()!.onConfirm(); }
      p.same("after target click");
    }
  });

  /** advance both games to the active player's declare-attackers step */
  function toAttackers(p: ReturnType<typeof pair>) {
    let guard = 0;
    while (p.soloKs.state.combat?.expect?.kind !== "attackers" && guard++ < 20) { const act = p.soloKs.actor!; const adv = p.soloKs.legal(act).find((x) => x.kind === "passPriority"); if (!adv) break; p.soloKs.dispatch(act, adv.action!); p.mpKs.dispatch(act, adv.action!); p.same("advance " + guard); }
    expect(p.soloKs.state.combat?.expect?.kind).toBe("attackers");
  }

  it("blocking: the friend is attacked and settles the block through the table's own intents", () => {
    const p = pair((t) => { t.give("p1", "Gravecrawler", "battlefield", { fresh: false }); t.give("p2", "Undead Augur", "battlefield", { fresh: false }); t.give("p2", "Undead Augur", "battlefield", { fresh: false }); }, "p1");
    toAttackers(p);
    const att = p.soloKs.legal("p1").find((x) => x.kind === "declareAttackers")!.attackers![0];
    for (const ks of [p.soloKs, p.mpKs]) expect(ks.dispatch("p1", { type: "declareAttackers", player: "p1", attackers: [{ id: att.id, defender: "p2" }] }).ok).toBe(true);
    p.same("attackers declared");
    for (let i = 0; i < 6 && p.soloKs.state.combat?.expect?.kind !== "blockers"; i++) p.both((x) => x.kind === "passPriority", "to blockers " + i);
    expect(p.soloKs.state.combat?.expect?.kind).toBe("blockers");
    p.same("blockers open");
    const choice = (c: KernelTableSource) => c.combatProps().blockChoice as { blockers: Array<{ id: string }> };
    expect(choice(p.src)).toBeTruthy();
    expect(strip(choice(p.src))).toEqual(strip(choice(p.solo)));
    for (const c of [p.solo, p.src] as KernelTableSource[]) { const first = choice(c).blockers[0].id; (c.tableProps().onToggleBlocker as (id: string) => void)(first); }
    p.sync();
    expect(p.project(p.src)).toEqual(p.project(p.solo)); // the selected blocker is shown alike
    for (const c of [p.solo, p.src] as KernelTableSource[]) (c.tableProps().onConfirmBlockers as () => void)();
    p.same("block confirmed");
    expect(p.mpKs.state.combat?.attackers.some((x) => x.blockers.length)).toBe(true);
  });

  it("attacking: the friend declares attackers through the table's intents; same declaration as solo", () => {
    const p = pair((t) => { t.give("p2", "Gravecrawler", "battlefield", { fresh: false }); t.give("p1", "Undead Augur", "battlefield"); }, "p2");
    p.same("start");
    toAttackers(p);
    p.same("declaring");
    expect(strip(p.src.combatProps())).toEqual(strip(p.solo.combatProps()));
    const gc = p.solo.table().session.seats.find((x) => x.id === "p2")!.board.battlefield.find((x) => x.name === "Gravecrawler")!;
    for (const c of [p.solo, p.src] as KernelTableSource[]) (c.tableProps().onDeclareAttack as (id: string, target: string) => void)(gc.id, "p1");
    p.same("attack target chosen");
    for (const c of [p.solo, p.src] as KernelTableSource[]) (c.tableProps().onAdvanceTurn as () => void)(); // "Continue" declares
    p.same("declared");
    expect(p.mpKs.state.combat?.attackers.length).toBe(1);
  });
});
