// The host's friend-seat drivers and 1 s decision-timer loop run on injected timers (a worker clock in the browser, so a hidden tab does not slow them).
import { expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelSeatGroup } from "./kernelSeats";
import { timersOverPort, type ClockPort } from "@/lib/multiplayer/backgroundTimer";
import { TIMER_TOTAL_MS } from "@/lib/multiplayer/decisionTimer";

it("startDrivers loops on the given timers, expires a friend's decision with the clock's time, and stops cleanly", () => {
  const t = mini(["p1", "p2"], { phase: "precombat_main" });
  for (let i = 0; i < 6; i++) { t.give("p1", "Island", "library"); t.give("p2", "Island", "library"); }
  t.give("p2", "Island", "battlefield"); t.give("p2", "Brainstorm", "hand"); t.give("p2", "Wall of Omens", "hand");
  t.state.turn.active = "p2"; t.state.priority = "p2";
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human" } } } as never);
  let clock = 1_000_000;
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "g" }], base: { pace: () => 0 }, now: () => clock });
  group.setConnectedSlots(["g"]);
  // a manual clock behind the port: timers fire when we advance it
  const pending = new Map<number, { at: number }>(); let fire: (id: number) => void = () => undefined; let now0 = 0;
  const port: ClockPort = { post: (m) => { if (m.op === "set") pending.set(m.id, { at: now0 + (m.ms ?? 0) }); else pending.delete(m.id); }, onFire: (fn) => { fire = fn; } };
  const timers = timersOverPort(port);
  const advance = (ms: number) => { const end = now0 + ms; for (;;) { const due = [...pending].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break; now0 = due[1].at; clock = 1_000_000 + now0; pending.delete(due[0]); fire(due[0]); } now0 = end; clock = 1_000_000 + now0; };
  const stop = group.startDrivers(timers);
  const a = (pred: (x: any) => boolean) => { const x = (group.snapshotFor("g") as any).view.actions.find(pred); group.handleIntent("g", "legalAction", [x.id], 1); };
  a((x) => x.kind === "castSpell" && x.label.includes("Brainstorm")); a((x) => x.kind === "activateAbility" && x.label.startsWith("Island")); a((x) => x.kind === "passPriority");
  (group.host as any).act({ type: "passPriority", player: "p1" });
  advance(1000);
  expect(ks.state.pending?.kind).toBe("choose_cards");
  expect(group.timerWire()).toBeTruthy();
  advance(TIMER_TOTAL_MS - 5000); expect(ks.state.pending?.kind).toBe("choose_cards"); // still waiting before 3:00
  advance(8000);
  expect(ks.state.pending?.kind).not.toBe("choose_cards"); // the loop ran on the injected timers and the default move was made
  stop();
  expect(pending.size).toBe(0);
});
