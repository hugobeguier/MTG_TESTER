// A friend casting Brainstorm through the multiplayer intents: pay, host passes, choose 2 cards from their own hand, order them, done.
import { expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelSeatGroup } from "./kernelSeats";

it("a friend casting Brainstorm gets the choose-2 and ordering decisions with their own cards and can answer them", () => {
  const t = mini(["p1", "p2"], { phase: "precombat_main" });
  for (let i = 0; i < 8; i++) { t.give("p1", "Island", "library"); t.give("p2", "Island", "library"); }
  t.give("p2", "Island", "battlefield");
  t.give("p2", "Brainstorm", "hand");
  t.give("p2", "Wall of Omens", "hand");
  t.state.turn.active = "p2"; t.state.priority = "p2";
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human" } } } as never);
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "guest-1" }], base: { pace: () => 0 } });
  group.setConnectedSlots(["guest-1"]);
  let seq = 0;
  const view = () => (group.snapshotFor("guest-1") as any).view;
  const act = (pred: (a: any) => boolean) => { const a = view().actions.find(pred); expect(a).toBeTruthy(); return group.handleIntent("guest-1", "legalAction", [a.id], ++seq); };

  expect(act((a) => a.kind === "castSpell" && a.label.includes("Brainstorm")).ok).toBe(true);
  expect(act((a) => a.kind === "activateAbility" && a.label.startsWith("Island")).ok).toBe(true); // pays {U}
  expect(act((a) => a.kind === "passPriority").ok).toBe(true);
  expect((group.host as any).act({ type: "passPriority", player: "p1" } as never)).toBe(true); // the host lets it resolve

  const choose = view().table.decision;
  expect(choose).toMatchObject({ kind: "choose_cards", player: "p2", min: 2, max: 2 });
  expect(choose.options.map((o: any) => o.label)).toContain("Wall of Omens");
  expect(group.handleIntent("guest-1", "answerDecision", [choose.id, { ids: choose.options.slice(0, 2).map((o: any) => o.id) }], ++seq).ok).toBe(true);

  const order = view().table.decision;
  expect(order).toMatchObject({ kind: "order_library", player: "p2" });
  expect(group.handleIntent("guest-1", "answerDecision", [order.id, { ids: order.options.map((o: any) => o.id) }], ++seq).ok).toBe(true);
  expect(ks.state.pending).toBeFalsy();
  expect(ks.state.players.find((p) => p.id === "p2")!.hand).toHaveLength(2);
});
