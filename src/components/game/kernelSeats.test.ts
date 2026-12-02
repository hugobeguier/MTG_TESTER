// Kernel multiplayer, host side: friends' seats on one shared game (kernelSeats.ts). Covers: nothing hidden leaks into another seat's snapshot, a friend's seat is
// never driven by the host's AI loop / auto-passes, intents act only as the sender's seat, the decision timer auto-advances a waiting friend, and a disconnected
// friend's seat waits.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelSeatGroup } from "./kernelSeats";
import { TIMER_TOTAL_MS } from "@/lib/multiplayer/decisionTimer";
import { isKernelSnapshot } from "@/lib/multiplayer/kernelSnapshot";

const SEATS = { p1: { kind: "human" as const }, p2: { kind: "human" as const, remoteSlot: "guest-1" }, p3: { kind: "agent" as const } };

function game(o: { active?: string } = {}) {
  const t = mini(["p1", "p2", "p3"], { phase: "precombat_main" });
  for (const p of ["p1", "p2", "p3"]) for (let i = 0; i < 4; i++) t.give(p, "Swamp", "library");
  const hostSecret = t.give("p1", "Gravecrawler", "hand");
  t.give("p1", "Go for the Throat", "hand");
  t.give("p1", "Swamp", "battlefield");
  t.give("p1", "Swamp", "battlefield");
  const hostLibrarySecret = t.give("p1", "Undead Augur", "library", { top: true });
  const friendCard = t.give("p2", "Go for the Throat", "hand");
  t.give("p2", "Swamp", "battlefield");
  t.give("p2", "Swamp", "battlefield");
  const aiSecret = t.give("p3", "Gravecrawler", "hand");
  t.give("p3", "Undead Augur", "battlefield");
  if (o.active) { t.state.turn.active = o.active; t.state.priority = o.active; }
  const ks = KernelSession.fromState(t.state, { ctx, seats: SEATS });
  let clock = 1_000_000;
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "guest-1" }], base: { pace: () => 0 }, now: () => clock });
  return { ks, group, hostSecret, hostLibrarySecret, friendCard, aiSecret, advance: (ms: number) => (clock += ms) };
}

describe("KernelSeatGroup snapshots", () => {
  it("never puts another seat's hand or library into a friend's or a spectator's snapshot", () => {
    const { group, hostSecret, hostLibrarySecret, aiSecret } = game();
    for (const slot of ["guest-1", "guest-9"]) {
      const json = JSON.stringify(group.snapshotFor(slot));
      expect(json).not.toContain(hostSecret);
      expect(json).not.toContain(aiSecret);
      expect(json).not.toContain(hostLibrarySecret);
      expect(json).not.toContain("Gravecrawler"); // the card NAMES of the other hands
    }
    // the friend sees their own hand; the spectator sees nobody's
    expect(JSON.stringify(group.snapshotFor("guest-1"))).toContain("Go for the Throat");
    expect(JSON.stringify(group.snapshotFor("guest-9"))).not.toContain("Go for the Throat");
  });

  it("is a recognised, JSON-safe kernel snapshot; a spectator has no seat ui and no actions", () => {
    const { group } = game();
    const seated = { ...group.snapshotFor("guest-1"), rev: 1 };
    const spectator = { ...group.snapshotFor("guest-9"), rev: 1 };
    expect(isKernelSnapshot(JSON.parse(JSON.stringify(seated)))).toBe(true);
    expect(seated.ui?.human).toBe("p2");
    expect(spectator.ui).toBeUndefined();
    expect(spectator.view.actions).toEqual([]);
  });

  it("keeps the host's open decision out of the friend's snapshot (they only see who is being waited for)", () => {
    const { group, ks } = game();
    const spell = group.host.legalNow().find((a) => a.kind === "castSpell");
    expect(spell).toBeTruthy();
    group.host.doOption(spell!.id);
    expect(ks.state.pending?.player).toBe("p1"); // the host is choosing a target
    const friend = group.snapshotFor("guest-1");
    expect(friend.view.table.decision).toBeUndefined();
    expect(friend.ui?.boardPick).toBeUndefined();
    expect(friend.view.table.waitingFor?.player).toBe("p1");
  });
});

describe("friend seats are never auto-driven by the host", () => {
  it("the host's loop makes no move while the game waits for the friend", () => {
    const { group, ks } = game({ active: "p2" });
    const before = ks.version;
    expect(group.host.needsStep()).toBe(false);
    expect(group.host.step()).toBe(false);
    expect(ks.version).toBe(before);
    expect(ks.actor).toBe("p2");
  });

  it("a disconnected friend's seat waits instead of being auto-passed", () => {
    const { group, ks } = game({ active: "p2" });
    const friend = group.controllers()[0];
    group.setConnectedSlots([]);
    expect(friend.needsStep()).toBe(false);
    expect(group.absentNames()).toEqual(["p2"]);
    expect(ks.actor).toBe("p2");
  });
});

describe("friend intents", () => {
  it("refuses unknown names, bad arguments and guests without a seat, and records the ack", () => {
    const { group } = game({ active: "p2" });
    expect(group.handleIntent("guest-9", "onPassPriority", [], 1)).toMatchObject({ ok: false });
    expect(group.handleIntent("guest-1", "nope", [], 3)).toMatchObject({ ok: false, reason: expect.stringContaining("unknown intent") });
    expect(group.handleIntent("guest-1", "legalAction", [123], 4)).toMatchObject({ ok: false });
    const ack = group.snapshotFor("guest-1").ack;
    expect(ack?.seq).toBe(4);
    expect(ack?.error).toBeTruthy();
  });

  it("forces any seat argument to the sender's seat", () => {
    const { group, ks, hostSecret } = game({ active: "p2" });
    const before = ks.version;
    group.handleIntent("guest-1", "onPlayCard", ["p1", hostSecret], 1); // "play the host's card, as the host"
    expect(ks.version).toBe(before);
    expect(ks.state.players.find((p) => p.id === "p1")!.hand).toContain(hostSecret);
  });

  it("passes priority for the friend with onPassPriority", () => {
    const { group, ks } = game({ active: "p2" });
    const r = group.handleIntent("guest-1", "onPassPriority", [], 1);
    expect(r.ok).toBe(true);
    expect(ks.actor === "p2" && ks.state.priority === "p2").toBe(false);
  });
});

describe("decision timer", () => {
  it("starts when the friend is waited for and passes for them after 3:00, also for a disconnected friend", () => {
    const { group, ks, advance } = game({ active: "p2" });
    group.setConnectedSlots([]);
    group.tick(advance(0));
    expect(group.timerWire()?.seat).toBe("p2");
    expect(group.timerWire()?.remainingMs).toBe(TIMER_TOTAL_MS);
    group.tick(advance(TIMER_TOTAL_MS - 10_000));
    expect(group.timerWire()?.warning).toBe(true);
    expect(ks.actor).toBe("p2");
    expect(group.tick(advance(10_000))).toBe(true);
    expect(ks.actor === "p2" && ks.state.priority === "p2" && ks.state.stack.length === 0 && ks.state.turn.phase === "precombat_main").toBe(false);
  });

  it("runs for the host's own seat too (own main phase stop) and expires into the host's default move", () => {
    const { group, ks, advance } = game({ active: "p1" });
    expect(group.host.needsStep()).toBe(false);
    group.tick(advance(0));
    expect(group.timerWire()?.seat).toBe("p1");
    expect(group.timerWire()?.remainingMs).toBe(TIMER_TOTAL_MS);
    const before = ks.version;
    expect(group.tick(advance(TIMER_TOTAL_MS))).toBe(true); // the host's default move was made (stack extension is covered by decisionTimer.test.ts)
    expect(ks.version).not.toBe(before);
  });

  it("has no timer for AI seats", () => {
    const { group, advance } = game({ active: "p3" });
    group.tick(advance(0));
    expect(group.timerWire()).toBeUndefined();
  });

  it("has no timer in a solo game (no friend seat), even when the human is stopped", () => {
    const t = mini(["p1", "p3"], { phase: "precombat_main" });
    for (const p of ["p1", "p3"]) for (let i = 0; i < 4; i++) t.give(p, "Swamp", "library");
    t.give("p1", "Swamp", "battlefield");
    const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" as const }, p3: { kind: "agent" as const } } });
    const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [], base: { pace: () => 0 }, now: () => 1_000_000 });
    group.tick(1_000_000);
    expect(group.timerWire()).toBeUndefined();
  });

  it("no clock for the host while its controller is about to auto-pass (yield / no stop)", () => {
    const { group, advance } = game({ active: "p1" });
    (group.host as any).humanAutoAction = () => ({ type: "passPriority", player: "p1" });
    group.tick(advance(0));
    expect(group.timerWire()).toBeUndefined();
  });
});

describe("KernelSeatGroup stack log (read-only copy in each snapshot)", () => {
  function hostCasts() {
    const g = game();
    const spell = g.group.host.legalNow().find((a) => a.kind === "castSpell" && a.label.includes("Go for the Throat"));
    g.group.host.doOption(spell!.id);
    for (let i = 0; i < 6 && g.ks.state.pending; i++) {
      const pend = g.ks.state.pending!;
      if (pend.kind === "choose_targets") { g.ks.dispatch(pend.player, { type: "answerDecision", player: pend.player, decisionId: pend.id, choice: { ids: [pend.options[0].id] } }); continue; }
      const pick = g.group.host.boardPick();
      if (pick) { pick.onConfirm(); pick.onConfirm(); continue; }
      break;
    }
    return g;
  }

  it("a friend and a spectator see what was cast, and nothing from the host's hand or library", () => {
    const { group, ks, hostSecret, hostLibrarySecret } = hostCasts();
    expect(ks.state.stack.length).toBe(1);
    for (const slot of ["guest-1", "guest-9"]) {
      const snap = JSON.parse(JSON.stringify(group.snapshotFor(slot)));
      const log = snap.stackLog;
      expect(log.groups.length).toBeGreaterThan(0);
      const json = JSON.stringify(log);
      expect(json).toContain("Go for the Throat");
      expect(json).not.toContain("Gravecrawler");
      expect(json).not.toContain(hostSecret);
      expect(json).not.toContain(hostLibrarySecret);
    }
  });

  it("is the seat's own log: the host's live log stays on the host, and Debug lines are stripped from copies", () => {
    const { group, ks } = hostCasts();
    ks.stackLog("p2").groups.push({ id: 99, title: "t", cat: "trigger", stackEmpty: false, lines: [{ id: 1, depth: 0, cat: "trigger", text: "Debug: hand size was 7" }, { id: 2, depth: 0, cat: "trigger", text: "ok" }] });
    const wire = group.snapshotFor("guest-1").stackLog!;
    const lines = wire.groups.flatMap((x) => x.lines.map((l) => l.text));
    expect(lines).toContain("ok");
    expect(lines.some((t) => t.startsWith("Debug:"))).toBe(false);
    expect(group.host.stackLogView()).toBe(ks.stackLog("p1"));
  });
});

describe("decision timer for a CONNECTED friend in their own main phase", () => {
  it("starts at 3:00 and warns at 2:30 while the friend sits in main 1", () => {
    const { group, ks, advance } = game({ active: "p2" });
    group.setConnectedSlots(["guest-1"]);
    expect(ks.state.turn.phase).toBe("precombat_main");
    group.tick(advance(0));
    expect(group.timerWire()?.seat).toBe("p2");
    group.tick(advance(149_000));
    expect(group.timerWire()?.warning).toBe(false);
    group.tick(advance(2_000));
    expect(group.timerWire()?.warning).toBe(true);
    expect(ks.state.turn.phase).toBe("precombat_main");
  });
});
