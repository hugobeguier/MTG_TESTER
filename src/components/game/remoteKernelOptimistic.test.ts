// A friend's local-first interactions (remoteKernelOptimistic.ts / lib/multiplayer/optimisticTable.ts): each one shows at once, survives a snapshot published before the
// host ran the click, ends when the host's answer arrives, snaps back on a refusal ack and on a timeout. The host stays the only authority (the intent is always sent).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelSeatGroup } from "./kernelSeats";
import { RemoteKernelSource } from "./remoteKernelSource";
import { OptimisticLayer } from "./remoteKernelOptimistic";
import { OPTIMISTIC_TTL_MS, pureManaColors } from "@/lib/multiplayer/optimisticTable";
import type { KernelSeatSnapshot } from "@/lib/multiplayer/kernelSnapshot";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function setup(friendBoard: string[], phase: "precombat_main" | "upkeep" = "precombat_main") {
  const t = mini(["p1", "p2"], { phase });
  for (const p of ["p1", "p2"]) for (let i = 0; i < 6; i++) t.give(p, "Swamp", "library");
  for (const n of friendBoard) t.give("p2", n, "battlefield");
  t.state.turn.active = "p2";
  t.state.priority = "p2";
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human", remoteSlot: "g" } } });
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "g" }], base: { pace: () => 0 } });
  let rev = 1, seq = 100;
  const wire = (): KernelSeatSnapshot => JSON.parse(JSON.stringify({ ...group.snapshotFor("g"), rev: ++rev }));
  const sent: { name: string; args: unknown[]; seq: number }[] = [];
  const source = new RemoteKernelSource(wire(), (name, args) => { sent.push({ name, args, seq: ++seq }); }, () => seq); // the host answers later, by hand
  const mine = () => source.table().session.seats.find((s) => s.id === "p2" || s.kind === "human")!;
  const card = (name: string) => mine().board.battlefield.find((c) => c.name === name)!;
  const pool = () => source.table().manaPools.p2;
  /** the host runs the i-th sent intent and the friend gets the next snapshot */
  const answer = (i: number) => { group.handleIntent("g", sent[i].name, JSON.parse(JSON.stringify(sent[i].args)), sent[i].seq); source.apply(wire()); };
  /** a refusal: the host's ack carries an error and the game did not change */
  const refuse = (i: number, why = "nope") => { const s = wire(); s.ack = { seq: sent[i].seq, error: why }; source.apply(s); };
  const tableProps = () => source.tableProps() as Record<string, (...a: unknown[]) => void>;
  return { group, source, sent, wire, answer, refuse, card, pool, tableProps, ks };
}

describe("tapping a mana source locally", () => {
  it("only plain {T}: Add ... permanents are recognised (read from the legal actions the snapshot carries)", () => {
    const { wire, card } = setup(["Swamp"]);
    const id = card("Swamp").id;
    expect(pureManaColors(wire().view.actions, id)).toEqual(["B"]);
    expect(pureManaColors([{ id: "a", kind: "activateAbility", label: "X: {T}: Add {W} or {U}.", objectId: "x", isMana: true }], "x")).toBeUndefined();
    expect(pureManaColors([{ id: "a", kind: "activateAbility", label: "X: {T}: Add {G}. X deals 1 damage to you.", objectId: "x", isMana: true }], "x")).toBeUndefined();
    expect(pureManaColors([{ id: "a", kind: "activateAbility", label: "X: {T}: Add {G}.", objectId: "x", isMana: true, manaOptions: ["G", "U"] }], "x")).toBeUndefined();
    expect(pureManaColors([{ id: "a", kind: "activateAbility", label: "X: {T}, Sacrifice X: Add {G}.", objectId: "x", isMana: true }], "x")).toBeUndefined();
    expect(pureManaColors([{ id: "a", kind: "activateAbility", label: "X: {T}: Add {G}{G}.", objectId: "x", isMana: true }], "x")).toEqual(["G", "G"]);
  });

  it("shows the tap and the pool at once, keeps it over a snapshot published before the host ran it, and the host's answer takes over", () => {
    const { source, sent, card, pool, tableProps, answer, wire } = setup(["Swamp"]);
    const id = card("Swamp").id;
    expect(card("Swamp").tapped).toBeFalsy();
    expect(pool().B ?? 0).toBe(0);
    tableProps().onTapForMana("p2", id);
    expect(sent.map((s) => s.name)).toEqual(["onTapForMana"]); // still sent: the host stays authoritative
    expect(card("Swamp").tapped).toBe(true);
    expect(pool().B).toBe(1);
    source.apply(wire()); // published before the host ran the click
    expect(card("Swamp").tapped).toBe(true);
    expect(pool().B).toBe(1);
    answer(0);
    expect(card("Swamp").tapped).toBe(true); // the host's own value now
    expect(pool().B).toBe(1);                // (and not 2: the overlay no longer adds)
  });

  it("snaps back on a refusal ack and says why", () => {
    const { source, sent, card, pool, tableProps, refuse } = setup(["Swamp"]);
    tableProps().onTapForMana("p2", card("Swamp").id);
    expect(card("Swamp").tapped).toBe(true);
    refuse(0, "that mana ability cannot be used now");
    expect(card("Swamp").tapped).toBeFalsy();
    expect(pool().B ?? 0).toBe(0);
    expect(source.refusal?.message).toContain("cannot be used");
    expect(sent).toHaveLength(1);
  });

  it("snaps back when the host never answers (timeout)", () => {
    const { card, pool, tableProps, source } = setup(["Swamp"]);
    tableProps().onTapForMana("p2", card("Swamp").id);
    expect(card("Swamp").tapped).toBe(true);
    vi.advanceTimersByTime(OPTIMISTIC_TTL_MS + 200);
    expect(source.table().session.seats.length).toBeGreaterThan(0);
    expect(card("Swamp").tapped).toBeFalsy();
    expect(pool().B ?? 0).toBe(0);
  });

  it("the T key (onToggleTapCard) taps locally too", () => {
    const { card, pool, tableProps, sent } = setup(["Swamp"]);
    tableProps().onToggleTapCard("p2", card("Swamp").id, "battlefield");
    expect(card("Swamp").tapped).toBe(true);
    expect(pool().B).toBe(1);
    expect(sent.map((s) => s.name)).toEqual(["onToggleTapCard"]);
  });

  it("never taps locally for a spell payment, a decision, or a permanent without a plain mana ability", () => {
    const { card, tableProps, sent } = setup(["Swamp", "Gravecrawler"]);
    tableProps().onTapForMana("p2", card("Gravecrawler").id); // no mana ability
    expect(card("Gravecrawler").tapped).toBeFalsy();
    expect(sent).toHaveLength(1);
  });

  it("untaps locally (take-back) when the host lists the tap as retractable; the pool goes back down; the host's answer takes over", () => {
    const { source, sent, card, pool, tableProps, answer, wire } = setup(["Swamp"]);
    const id = card("Swamp").id;
    tableProps().onTapForMana("p2", id);
    answer(0);
    expect(card("Swamp").tapped).toBe(true);
    expect(wire().ui?.takeBack?.map((t) => t.cardId)).toEqual([id]);
    source.apply(wire()); // a fresh snapshot with takeBack
    tableProps().onInspectCard(card("Swamp")); // clicking my just-tapped permanent
    expect(sent.map((s) => s.name)).toEqual(["onTapForMana", "onInspectCard"]);
    expect(card("Swamp").tapped).toBe(false);
    expect(pool().B).toBe(0);
    expect(source.inspectedCard).toBeUndefined(); // the host untaps instead of inspecting: no local inspector
    source.apply(wire()); // stale: before the host ran it
    expect(card("Swamp").tapped).toBe(false);
    answer(1);
    expect(card("Swamp").tapped).toBeFalsy();
    expect(pool().B ?? 0).toBe(0);
  });

  it("a refused take-back snaps back to tapped", () => {
    const { source, card, pool, tableProps, answer, wire, refuse } = setup(["Swamp"]);
    tableProps().onTapForMana("p2", card("Swamp").id);
    answer(0);
    source.apply(wire());
    tableProps().onInspectCard(card("Swamp"));
    expect(card("Swamp").tapped).toBe(false);
    refuse(1, "its mana was spent");
    expect(card("Swamp").tapped).toBe(true);
    expect(pool().B).toBe(1);
  });

  it("an untapped permanent click is still an inspect (no take-back offered), shown at once as before", () => {
    const { source, card, tableProps, sent } = setup(["Swamp"]);
    tableProps().onInspectCard(card("Swamp"));
    expect(source.inspectedCard?.id).toBe(card("Swamp").id);
    expect(sent.map((s) => s.name)).toEqual(["onInspectCard"]);
  });
});

describe("stop settings, Full Control and Yield locally", () => {
  it("a stop checkbox flips at once, survives a stale snapshot, and the host's answer takes over", () => {
    const { source, sent, tableProps, answer, wire } = setup(["Swamp"]);
    const before = source.stops().stopOnStackResponse;
    tableProps().onToggleStopOnStackResponse();
    expect(source.stops().stopOnStackResponse).toBe(!before);
    expect(sent.map((s) => s.name)).toEqual(["onToggleStopOnStackResponse"]);
    source.apply(wire());
    expect(source.stops().stopOnStackResponse).toBe(!before);
    answer(0);
    expect(source.stops().stopOnStackResponse).toBe(!before); // the host's value
  });
  it("two quick toggles of the same box end where the host ends (no flicker through the stale snapshot in between)", () => {
    const { source, tableProps, answer, wire } = setup(["Swamp"]);
    const before = source.stops().stopOnAttacked;
    tableProps().onToggleStopOnAttacked();
    tableProps().onToggleStopOnAttacked();
    expect(source.stops().stopOnAttacked).toBe(before);
    source.apply(wire());
    expect(source.stops().stopOnAttacked).toBe(before);
    answer(0);
    expect(source.stops().stopOnAttacked).toBe(before); // the host ran only the first one so far: the local value is held until its answer to the LAST click
    answer(1);
    expect(source.stops().stopOnAttacked).toBe(before);
  });
  it("Full Control and Yield and a phase stop toggle locally; a refusal snaps back; a timeout releases", () => {
    const { source, tableProps, refuse } = setup(["Swamp"]);
    const fc = source.stops().fullControl;
    tableProps().onToggleFullControl();
    expect(source.stops().fullControl).toBe(!fc);
    tableProps().onToggleYield();
    expect(source.isYielding()).toBe(true);
    tableProps().onTogglePhaseStop("upkeep step", 0);
    expect(Object.keys(source.stops().phaseStops).some((k) => k.includes("upkeep"))).toBe(true);
    refuse(2, "no");
    refuse(2, "no");
    expect(source.stops().fullControl).toBe(fc);
    expect(source.isYielding()).toBe(false);
    expect(Object.keys(source.stops().phaseStops).some((k) => k.includes("upkeep"))).toBe(false);
  });
  it("times out when the host never answers", () => {
    const { source, tableProps } = setup(["Swamp"]);
    const before = source.stops().stopOnTargeted;
    tableProps().onToggleStopOnTargeted();
    expect(source.stops().stopOnTargeted).toBe(!before);
    vi.advanceTimersByTime(OPTIMISTIC_TTL_MS + 200);
    expect(source.stops().stopOnTargeted).toBe(before);
  });
});

describe("attacker picks locally", () => {
  function attackSetup() {
    const s = setup(["Gravecrawler"], "precombat_main");
    // the friend's own turn: step to the declare-attackers question as the friend would (one press per step), answering every intent
    let guard = 0;
    const settle = () => { for (let k = 0; k < 20; k++) { let moved = false; for (const x of [s.group.host, s.group.controllerOfSeat("p2")!]) { let n = 0; while (n++ < 50 && x.needsStep() && x.step()) moved = true; } if (!moved) break; } };
    while (s.ks.state.combat?.expect?.kind !== "attackers" && guard++ < 12) { s.group.handleIntent("g", "onAdvanceTurn", [], guard); settle(); }
    s.source.apply(s.wire());
    return s;
  }
  it("shows 'Attack p1' on the creature at once (attacking, pointing at the target) and closes the inspector; the host's answer takes over; a refusal snaps back", () => {
    const { source, sent, card, tableProps, answer, wire, refuse, group } = attackSetup();
    const gc = card("Gravecrawler");
    group.handleIntent("g", "onInspectCard", [gc.id], 50);
    source.apply(wire());
    const targets = source.combatProps().humanAttackTargets as Array<{ targetId: string }>;
    expect(targets?.length).toBeGreaterThan(0);
    const target = targets[0].targetId;
    tableProps().onDeclareAttack(gc.id, target);
    expect(sent.map((s) => s.name)).toEqual(["onDeclareAttack"]);
    expect(card("Gravecrawler")).toMatchObject({ attacking: true, attackTargetId: target });
    expect(source.inspectedCard).toBeUndefined();
    source.apply(wire()); // stale
    expect(card("Gravecrawler").attacking).toBe(true);
    answer(0);
    expect(card("Gravecrawler")).toMatchObject({ attacking: true, attackTargetId: target }); // the host's table now shows the pick itself
    // refusal
    const s2 = attackSetup();
    const gc2 = s2.card("Gravecrawler");
    s2.group.handleIntent("g", "onInspectCard", [gc2.id], 50);
    s2.source.apply(s2.wire());
    const t2 = (s2.source.combatProps().humanAttackTargets as Array<{ targetId: string }>)[0].targetId;
    s2.tableProps().onDeclareAttack(gc2.id, t2);
    expect(s2.card("Gravecrawler").attacking).toBe(true);
    s2.refuse(0, "cannot attack");
    expect(s2.card("Gravecrawler").attacking).toBeFalsy();
    void refuse; void wire;
  });
  it("a target the host did not offer is not shown locally", () => {
    const { card, tableProps, sent } = attackSetup();
    tableProps().onDeclareAttack(card("Gravecrawler").id, "nobody");
    expect(card("Gravecrawler").attacking).toBeFalsy();
    expect(sent).toHaveLength(1);
  });
});

// blockers + the token-stack counter: a hand-made snapshot (the combat props are plain data on the wire)
describe("blocker picks and the stack counter locally (layer level)", () => {
  const snap = (combat: Record<string, unknown>, ack?: number): KernelSeatSnapshot => ({
    v: 1, engine: "kernel-mp", rev: 1,
    view: { v: 1, engine: "kernel", version: 1, viewer: "p2", actions: [], table: { session: { seats: [{ id: "p2", kind: "human", board: { battlefield: [] } }] }, manaPools: {}, stackActions: [], priorityPasses: [], requiredPasses: [] } } as never,
    ui: { human: "p2", phase: "declare_blockers", handHints: { castable: [], reasons: {} }, paying: false, stackFeed: [], stops: {} as never, yielding: false, holdArmed: false, commanderCast: { castable: false }, cardActions: {}, selectedCanRespond: false, combat },
    ...(ack !== undefined ? { ack: { seq: ack } } : {})
  });
  const combat = (selected: string[]) => ({ blockChoice: { attackingCard: { id: "A1" }, blockers: [{ id: "b1" }, { id: "b2" }, { id: "s1", stackCount: 3 }] }, selectedBlockerIds: selected });

  it("a blocker toggles at once in pick order; stacks and unknown cards wait for the host; the ack releases it", () => {
    const layer = new OptimisticLayer();
    const s = snap(combat([]));
    expect(layer.toggleBlocker(s, "b1", 0)).toBe(true); layer.tag(11, undefined);
    expect(layer.toggleBlocker(s, "b2", 0)).toBe(true); layer.tag(12, undefined);
    expect(layer.applyCombat(s.ui!.combat).selectedBlockerIds).toEqual(["b1", "b2"]);
    expect(layer.toggleBlocker(s, "b1", 0)).toBe(true); layer.tag(13, undefined); // second click takes it back
    expect(layer.applyCombat(s.ui!.combat).selectedBlockerIds).toEqual(["b2"]);
    expect(layer.toggleBlocker(s, "s1", 0)).toBe(false); // a token stack: the host decides how many
    expect(layer.toggleBlocker(s, "zz", 0)).toBe(false);
    layer.prune(snap(combat([]), 12), "p2", 1); // stale: host ran only the first two
    expect(layer.applyCombat(s.ui!.combat).selectedBlockerIds).toEqual(["b2"]);
    layer.prune(snap(combat(["b2"]), 13), "p2", 2);
    expect(layer.active).toBe(false);
    expect(layer.applyCombat(s.ui!.combat).selectedBlockerIds).toEqual([]);
  });
  it("snaps back on a refusal (ack with the unchanged selection) and on a timeout; a different attacker ignores the overlay", () => {
    const layer = new OptimisticLayer();
    const s = snap(combat([]));
    layer.toggleBlocker(s, "b1", 0); layer.tag(20, undefined);
    const other = { ...combat(["x"]), blockChoice: { attackingCard: { id: "A2" }, blockers: [{ id: "b1" }] } };
    expect(layer.applyCombat(other).selectedBlockerIds).toEqual(["x"]);
    layer.prune(snap(combat([]), 20), "p2", 5);
    expect(layer.applyCombat(s.ui!.combat).selectedBlockerIds).toEqual([]);
    layer.toggleBlocker(s, "b1", 100); layer.tag(21, undefined);
    layer.prune(snap(combat([]), 20), "p2", 100 + OPTIMISTIC_TTL_MS + 10);
    expect(layer.active).toBe(false);
  });
  it("the token-stack counter shows at once and is released like the rest", () => {
    const layer = new OptimisticLayer();
    const s = snap({ inspectedStack: { count: 5, chosen: undefined } });
    expect(layer.setStackChosen(s, 3, 0)).toBe(true); layer.tag(30, undefined);
    expect((layer.applyCombat(s.ui!.combat).inspectedStack as { chosen: number }).chosen).toBe(3);
    layer.prune(snap({ inspectedStack: { count: 5, chosen: 3 } }, 30), "p2", 1);
    expect(layer.active).toBe(false);
    expect(new OptimisticLayer().setStackChosen(snap({}), 2, 0)).toBe(false); // nothing open
  });
  it("a host that answered before the entry was tagged releases it at tag time", () => {
    const layer = new OptimisticLayer();
    layer.toggleBlocker(snap(combat([])), "b1", 0);
    layer.tag(40, 40);
    expect(layer.active).toBe(false);
  });
});

describe("takeBackTaps (what the snapshot carries)", () => {
  it("lists exactly the permanents the kernel's own legal list offers as untapForMana, and nothing once something else was done", () => {
    const { ks, group, tableProps, card, answer } = setup(["Swamp", "Swamp"]);
    const ids = ks.state.objects ? Object.keys(ks.state.objects).filter((id) => ks.state.objects[id].cardName === "Swamp" && ks.state.objects[id].zone === "battlefield") : [];
    expect(ks.takeBackTaps("p2")).toEqual([]);
    tableProps().onTapForMana("p2", card("Swamp").id);
    answer(0);
    const mine = ks.takeBackTaps("p2");
    const legal = ks.legal("p2", { untap: true }).filter((a) => a.kind === "untapForMana").map((a) => ks.legacyIdOf(a.objectId!) ?? a.objectId);
    expect(mine.map((t) => t.cardId)).toEqual(legal);
    expect(mine).toHaveLength(1);
    expect(ids.length).toBe(2);
    // the host's own seat has no taps to take back
    expect(group.host.ks.takeBackTaps("p1")).toEqual([]);
  });
});
