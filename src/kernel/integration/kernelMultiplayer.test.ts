import { describe, expect, it } from "vitest";
import { mini, ctx } from "./testgame";
import { KernelSession, SPECTATOR } from "./kernelSession";
import { KernelMultiplayerBridge } from "./kernelMultiplayer";

function game() {
  const t = mini();
  t.give("p1", "Swamp", "hand");
  t.give("p1", "Swamp", "battlefield");
  t.give("p1", "Swamp", "battlefield");
  const spell = t.give("p1", "Go for the Throat", "hand");
  const secret = t.give("p2", "Gravecrawler", "hand");
  const victim = t.give("p2", "Undead Augur", "battlefield");
  const session = KernelSession.fromState(t.state, {
    ctx,
    seats: { p1: { kind: "human" }, p2: { kind: "human", remoteSlot: "guest-1" } }
  });
  return { bridge: new KernelMultiplayerBridge(session), session, spell, secret, victim };
}

describe("KernelMultiplayerBridge views", () => {
  it("gives each player only their own hidden information and gives spectators no actions", () => {
    const { bridge, secret } = game();
    const p1 = bridge.view("p1");
    const p2 = bridge.view("p2");
    const spectator = bridge.view(SPECTATOR);

    expect(p1.table.session.seats.find((seat) => seat.id === "p2")!.board.hand.every((card) => card.name === "Hidden card")).toBe(true);
    expect(JSON.stringify(p1)).not.toContain(secret);
    expect(p2.table.session.seats.find((seat) => seat.id === "p2")!.board.hand.some((card) => card.name === "Gravecrawler")).toBe(true);
    expect(spectator.table.session.seats.every((seat) => seat.board.hand.every((card) => card.name === "Hidden card"))).toBe(true);
    expect(spectator.actions).toEqual([]);
  });

  it("sends action descriptions but never executable kernel actions", () => {
    const { bridge } = game();
    const view = bridge.view("p1");
    expect(view.actions.some((action) => action.kind === "castSpell")).toBe(true);
    expect(view.actions.every((action) => !("action" in action) && !("player" in action))).toBe(true);
    expect(() => structuredClone(view)).not.toThrow();
  });
});

describe("KernelMultiplayerBridge intents", () => {
  it("executes only a currently legal action id for the sending seat", () => {
    const { bridge, session, spell } = game();
    const cast = bridge.view("p1").actions.find((action) => action.kind === "castSpell" && action.objectId === spell)!;
    expect(bridge.dispatch("p1", { type: "legalAction", actionId: cast.id }).ok).toBe(true);
    expect(session.state.pending?.kind).toBe("choose_targets");

    const before = JSON.stringify(session.state);
    expect(bridge.dispatch("p2", { type: "legalAction", actionId: cast.id })).toMatchObject({ ok: false });
    expect(JSON.stringify(session.state)).toBe(before);
  });

  it("answers only the sender's current decision and rejects a late id as stale", () => {
    const { bridge, session, spell, victim } = game();
    const cast = bridge.view("p1").actions.find((action) => action.kind === "castSpell" && action.objectId === spell)!;
    bridge.dispatch("p1", { type: "legalAction", actionId: cast.id });
    const decision = bridge.view("p1").table.decision!;

    expect(bridge.view("p2").table.decision).toBeUndefined();
    expect(bridge.dispatch("p2", { type: "answerDecision", decisionId: decision.id, choice: { ids: [victim] } })).toMatchObject({ ok: false, stale: true });
    expect(bridge.dispatch("p1", { type: "answerDecision", decisionId: decision.id, choice: { ids: [victim] } }).ok).toBe(true);
    const after = session.version;
    expect(bridge.dispatch("p1", { type: "answerDecision", decisionId: decision.id, choice: { ids: [victim] } })).toMatchObject({ ok: false, stale: true, version: after });
    expect(session.version).toBe(after);
  });

  it("never lets a spectator act", () => {
    const { bridge } = game();
    expect(bridge.dispatch(SPECTATOR, { type: "legalAction", actionId: "passPriority" })).toMatchObject({ ok: false, reason: "spectators cannot act" });
  });
});
