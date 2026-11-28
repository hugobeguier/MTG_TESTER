// TEST SUPPORT: two identical kernel games over one position, one played SOLO (a plain controller on seat p2) and one with p2 as a connected FRIEND (KernelSeatGroup +
// a RemoteKernelSource fed by JSON-round-tripped snapshots), so a test can compare what each table offers and what the same click does to the engine.
import { KernelSession } from "@/kernel/integration/kernelSession";
import type { EngineContext, GameState } from "@/kernel/engine/types";
import { DEFAULT_STOP_SETTINGS } from "@/lib/priorityStops";
import { KernelGameController } from "./kernelController";
import { KernelSeatGroup } from "./kernelSeats";
import { RemoteKernelSource } from "./remoteKernelSource";
import type { KernelTableSource } from "./kernelTableSource";

export const strip = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "function" ? undefined : x)));

export function pairFromState(state: GameState, ctx: EngineContext) {
  const seats = { p1: { kind: "human" as const }, p2: { kind: "human" as const } };
  const soloKs = KernelSession.fromState(structuredClone(state), { ctx, seats } as never);
  const mpKs = KernelSession.fromState(structuredClone(state), { ctx, seats } as never);
  const solo = new KernelGameController(soloKs, { human: "p2", pace: () => 0, stops: { ...DEFAULT_STOP_SETTINGS, fullControl: false } });
  const group = new KernelSeatGroup(mpKs, { hostSeat: "p1", remote: [{ seatId: "p2", slot: "g" }], base: { pace: () => 0 } });
  group.setConnectedSlots(["g"]);
  let rev = 1, n = 0;
  const snap = () => JSON.parse(JSON.stringify({ ...group.snapshotFor("g"), rev: ++rev }));
  const src: RemoteKernelSource = new RemoteKernelSource(snap(), (name, args) => { group.handleIntent("g", name, args, ++n); src.apply(snap()); });
  const sync = (): void => { solo.externalChange(); group.host.externalChange(); for (const c of group.controllers()) c.externalChange(); src.apply(snap()); };
  const project = (s: KernelTableSource) => {
    const tb = s.table();
    const ids = Object.keys(soloKs.state.objects).map((id) => soloKs.legacyIdOf(id) ?? id);
    return strip({
      decision: tb.decision, pendingAction: tb.pendingAction, waitingFor: tb.waitingFor, declaring: tb.declaring,
      seats: tb.session.seats.map((x) => [x.id, x.board.hand.map((c) => c.id), x.board.battlefield.map((c) => [c.id, c.tapped, c.attacking, c.blocking, c.counters]), x.board.graveyard?.map((c) => c.id), x.board.commander]),
      pick: s.boardPick(), paying: s.paying(), manaChoice: s.manaChoice(), hints: s.handHints(), cmd: s.commanderCast(), actions: ids.map((id) => [id, s.cardActions(id)]),
      combat: s.combatProps(), stackFeed: s.stackFeed().map((x: any) => x.id), phase: s.turnPhase(), art: s.decisionSourceArt()
    });
  };
  const same = (label: string, expectFn: (a: unknown, msg: string) => { toEqual(b: unknown): void }): void => { sync(); expectFn(project(src), label).toEqual(project(solo)); expectFn(mpKs.state, label + " (state)").toEqual(soloKs.state); };
  return { soloKs, mpKs, solo, src, group, sync, project, same };
}
export type Pair = ReturnType<typeof pairFromState>;
