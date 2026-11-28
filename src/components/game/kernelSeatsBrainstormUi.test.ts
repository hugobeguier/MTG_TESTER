// The friend's BROWSER side of Brainstorm: snapshots (JSON round-tripped like the relay) feed a RemoteKernelSource, the board pick is clicked and confirmed, drivers + timer run on fake timers.
import { afterEach, expect, it, vi } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelSeatGroup } from "./kernelSeats";
import { RemoteKernelSource } from "./remoteKernelSource";
import { PacingClock } from "./kernelPacing";

afterEach(() => vi.useRealTimers());

it("friend: board pick on Brainstorm via RemoteKernelSource with live drivers", async () => {
  vi.useFakeTimers();
  const t = mini(["p1", "p2"], { phase: "precombat_main" });
  for (let i = 0; i < 8; i++) { t.give("p1", "Island", "library"); t.give("p2", "Island", "library"); }
  t.give("p2", "Island", "battlefield");
  t.give("p2", "Brainstorm", "hand");
  t.give("p2", "Wall of Omens", "hand");
  t.state.turn.active = "p1"; t.state.priority = "p2";
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human" } } } as never);
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "guest-1" }], base: { pace: (ms: number) => ms * 0.3, pacing: new PacingClock() } });
  group.setConnectedSlots(["guest-1"]);
  const stopFriend = group.startDrivers();
  const stopHost = group.host.startDriver();
  const snap = () => JSON.parse(JSON.stringify({ ...group.snapshotFor("guest-1"), rev: 1 }));
  const sent: string[] = [];
  let src!: RemoteKernelSource;
  src = new RemoteKernelSource(snap(), (n, a) => { sent.push(n); group.handleIntent("guest-1", n, a, sent.length); src.apply(snap()); });
  const refresh = () => src.apply(snap());
  const act = (pred: (a: any) => boolean) => { const a = src.table() && (group.snapshotFor("guest-1") as any).view.actions.find(pred); expect(a).toBeTruthy(); src.doOption(a.id); };
  act((a) => a.kind === "castSpell" && a.label.includes("Brainstorm"));
  act((a) => a.kind === "activateAbility" && a.label.startsWith("Island"));
  act((a) => a.kind === "passPriority");
  await vi.advanceTimersByTimeAsync(5000); // host driver / timers run: nothing may answer for the friend
  if (ks.state.stack.length) (group.host as any).act({ type: "passPriority", player: "p1" } as never); // host stopped on the friend cast
  await vi.advanceTimersByTimeAsync(20000);
  refresh();
  expect(src.table().decision?.kind).toBe("choose_cards");
  const pick = src.boardPick();
  const hand = src.table().session.seats.find((s: any) => s.kind === "human")!.board.hand.map((c: any) => c.id);
  expect(src.table().session.seats.find((s: any) => s.kind === "human")!.id).toBe("p2");
  for (const id of pick!.legalCardIds) expect(hand).toContain(id);
  expect(pick, "board pick present").toBeTruthy();
  expect(pick!.legalCardIds.length).toBeGreaterThanOrEqual(2);
  pick!.onToggleCard(pick!.legalCardIds[0]);
  expect(src.boardPick()!.selectedCardIds).toHaveLength(1);
  src.boardPick()!.onToggleCard(src.boardPick()!.legalCardIds[1]);
  expect(src.boardPick()!.canConfirm).toBe(true);
  src.boardPick()!.onConfirm();
  await vi.advanceTimersByTimeAsync(2000);
  refresh();
  expect(src.table().decision?.kind).toBe("order_library");
  await vi.advanceTimersByTimeAsync(170000); // still inside 3:00
  expect(ks.state.pending).toBeTruthy();
  stopFriend(); stopHost();
});
