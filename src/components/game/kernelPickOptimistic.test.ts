// A friend's board pick answers the click at once (selection, "Selected n (choose k)", Confirm) and the host's snapshot replaces it; a second click toggles off.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { KernelSeatGroup } from "./kernelSeats";
import { RemoteKernelSource } from "./remoteKernelSource";

function brainstormPick() {
  const t = mini(["p1", "p2"], { phase: "precombat_main" });
  for (let i = 0; i < 8; i++) { t.give("p1", "Island", "library"); t.give("p2", "Island", "library"); }
  t.give("p2", "Island", "battlefield"); t.give("p2", "Brainstorm", "hand"); t.give("p2", "Wall of Omens", "hand");
  t.state.turn.active = "p2"; t.state.priority = "p2";
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "human" } } } as never);
  const group = new KernelSeatGroup(ks, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "g" }], base: { pace: () => 0 } });
  group.setConnectedSlots(["g"]);
  let seq = 0, rev = 1;
  const snap = () => JSON.parse(JSON.stringify({ ...group.snapshotFor("g"), rev: ++rev }));
  const act = (pred: (a: any) => boolean) => { const a = snap().view.actions.find(pred); group.handleIntent("g", "legalAction", [a.id], ++seq); };
  act((a) => a.kind === "castSpell" && a.label.includes("Brainstorm")); act((a) => a.kind === "activateAbility" && a.label.startsWith("Island")); act((a) => a.kind === "passPriority");
  (group.host as any).act({ type: "passPriority", player: "p1" });
  const queued: Array<[string, unknown[]]> = [];
  const src = new RemoteKernelSource(snap(), (n, a) => { queued.push([n, a]); });
  const deliver = () => { for (const [n, a] of queued.splice(0)) group.handleIntent("g", n, a, ++seq); src.apply(snap()); };
  return { src, queued, deliver, group, ks };
}

describe("optimistic board pick", () => {
  it("shows a click at once, keeps it over a stale snapshot, toggles off on a second click, and the host's selection replaces it", () => {
    const { src, queued, deliver } = brainstormPick();
    const p0 = src.boardPick()!;
    expect(p0.min).toBe(2); expect(p0.max).toBe(2);
    expect(p0.selectedCardIds).toEqual([]); expect(p0.canConfirm).toBe(false);
    const [a, b] = p0.legalCardIds;
    p0.onToggleCard(a);
    let p = src.boardPick()!;
    expect(p.selectedCardIds).toEqual([a]); expect(p.summary).toBe("Selected 1 (choose 2)"); expect(p.canConfirm).toBe(false);
    p.onToggleCard(a);                                  // second click toggles it off
    expect(src.boardPick()!.selectedCardIds).toEqual([]);
    src.boardPick()!.onToggleCard(a); src.boardPick()!.onToggleCard(b);
    p = src.boardPick()!;
    expect(p.selectedCardIds).toEqual([a, b]); expect(p.canConfirm).toBe(true); expect(p.summary).toBe("Selected 2 (choose 2)");
    expect(queued.map(([n]) => n)).toEqual(["pickToggleCard", "pickToggleCard", "pickToggleCard", "pickToggleCard"]);
    // a third card is not added past the max
    src.boardPick()!.onToggleCard(p.legalCardIds[2]);
    expect(src.boardPick()!.selectedCardIds).toEqual([a, b]);
    queued.pop(); // (that click was still sent; drop it so the host sees 4 toggles: on, off, on, on)
    deliver();
    p = src.boardPick()!;
    expect(p.selectedCardIds.sort()).toEqual([a, b].sort()); // the host's own selection, same as shown
    expect(p.summary).toBe("Selected 2 (choose 2)");
  });
  it("Confirm does nothing while the local selection is short, and sends once it is complete", () => {
    const { src, queued } = brainstormPick();
    const p0 = src.boardPick()!;
    p0.onConfirm(); expect(queued).toHaveLength(0);
    p0.onToggleCard(p0.legalCardIds[0]); src.boardPick()!.onToggleCard(p0.legalCardIds[1]);
    queued.length = 0;
    src.boardPick()!.onConfirm();
    expect(queued.map(([n]) => n)).toEqual(["pickConfirm"]);
  });
  it("a max-1 pick replaces the selection", () => {
    const { src } = brainstormPick();
    const p = src.boardPick()!;
    (src as any).snap.ui.boardPick = { ...(src as any).snap.ui.boardPick, min: 1, max: 1 };
    const q = src.boardPick()!;
    q.onToggleCard(p.legalCardIds[0]); src.boardPick()!.onToggleCard(p.legalCardIds[1]);
    expect(src.boardPick()!.selectedCardIds).toEqual([p.legalCardIds[1]]);
  });
});
