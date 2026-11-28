// PARITY: a friend's table (RemoteKernelSource fed by the host's real snapshots) must offer exactly what the same seat's solo table (a plain KernelGameController) offers,
// at every position of seeded random games on real decks: same decision, same board pick, same payment / mana prompts, same hand hints, card actions, combat props.
// And an answer given through the friend's table must reach the engine exactly like the same answer given solo.
import { describe, expect, it } from "vitest";
import { ctx, dl } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { mulberry, pickAction } from "@/kernel/integration/randomPlay";
import { createSelfPlayGame, seedRuntime } from "@/lib/selfplay/orchestrator";
import { DEFAULT_STOP_SETTINGS } from "@/lib/priorityStops";
import { KernelGameController } from "./kernelController";
import { KernelSeatGroup } from "./kernelSeats";
import { RemoteKernelSource } from "./remoteKernelSource";
import type { KernelTableSource } from "./kernelTableSource";
import { classifyDecision } from "./kernelDecisionView";

const strip = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "function" ? undefined : x)));

function build(deck: string, seed: number) {
  const mk = () => {
    const restore = seedRuntime(seed);
    const legacy = (() => { try { return createSelfPlayGame({ deckListPaths: [deck, deck], seed, forceFirstSeatIndex: 0 }); } finally { restore(); } })();
    return legacy;
  };
  const legacy = mk();
  const [a, b] = legacy.seats;
  (a as any).kind = "human"; (b as any).kind = "human";
  const soloKs = KernelSession.fromLegacyHandoff(legacy, { ctx, lookup: dl, seed: 3 });
  const mpKs = KernelSession.fromLegacyHandoff(legacy, { ctx, lookup: dl, seed: 3 });
  const solo = new KernelGameController(soloKs, { human: b.id, pace: () => 0, stops: { ...DEFAULT_STOP_SETTINGS, fullControl: false } });
  const group = new KernelSeatGroup(mpKs, { hostSeat: a.id, remote: [{ seatId: b.id, slot: "g" }], base: { pace: () => 0 } });
  group.setConnectedSlots(["g"]);
  const sent: Array<[string, unknown[]]> = [];
  const src: RemoteKernelSource = new RemoteKernelSource(JSON.parse(JSON.stringify({ ...group.snapshotFor("g"), rev: 1 })), (n, args) => { sent.push([n, args]); group.handleIntent("g", n, args, sent.length); refresh(); });
  let rev = 1;
  const refresh = () => src.apply(JSON.parse(JSON.stringify({ ...group.snapshotFor("g"), rev: ++rev })));
  const bumpAll = () => { solo.externalChange(); group.host.externalChange(); for (const c of group.controllers()) c.externalChange(); refresh(); };
  return { soloKs, mpKs, solo, group, src, a, b, bumpAll, refresh };
}

/** everything a table reads from its source, as plain data */
function project(s: KernelTableSource, ownIds: string[]) {
  const t = s.table();
  const me = t.session.seats.find((x) => x.id === s.human)!;
  return strip({
    decision: t.decision, pendingAction: t.pendingAction, stack: t.stackActions, waitingFor: t.waitingFor, declaring: t.declaring, prio: t.prioritySeatId, passes: [t.priorityPasses, t.requiredPasses],
    mana: t.manaPools[s.human], life: t.session.seats.map((x) => [x.id, x.life, x.board.hand.length, x.board.battlefield.map((c) => [c.id, c.tapped])]),
    hand: me.board.hand.map((c) => c.id), phase: s.turnPhase(), boardPick: s.boardPick(), paying: s.paying(), manaChoice: s.manaChoice(), hints: s.handHints(), cmd: s.commanderCast(),
    actions: ownIds.map((id) => [id, s.cardActions(id)]), canRespond: s.selectedCanRespond(), art: s.decisionSourceArt(), stackFeed: s.stackFeed().map((x: any) => x.id), combat: s.combatProps()
  });
}

describe("parity: friend table vs solo table", () => {
  const kinds = new Set<string>(); let answered = 0;
  for (const [deck, seed] of [["Aminatou.txt", 5], ["Korvold, Fae-Cursed King.txt", 6], ["Sigarda, Host of Herons.txt", 7], ["The Ur Dragon.txt", 8]] as const) {
    it(`${deck}: identical UI data at every step of a random game`, () => {
      const { soloKs, mpKs, solo, src, b, bumpAll } = build(deck, seed);
      const rng = mulberry(seed * 13);
      for (let i = 0; i < 260; i++) {
        const actor = soloKs.actor; if (!actor || soloKs.state.gameOver) break;
        bumpAll();
        const own = soloKs.state.objects ? Object.values(soloKs.state.objects).filter((o: any) => o.owner === b.id || o.controller === b.id).map((o: any) => soloKs.legacyIdOf(o.id) ?? o.id) : [];
        const ps = project(solo, own), pf = project(src, own);
        const d = (ps as any).decision; if (d) kinds.add(d.kind + (classifyDecision(d).board ? "/board" : ""));
        expect(pf, `step ${i} (${deck})`).toEqual(ps);
        // every other time the friend's decision is answered through the TABLE's own click path (board pick toggles + confirm, or the dialog's answer) on both sides
        if (d && d.player === b.id && d.kind !== "pay_mana" && i % 2 === 0) {
          const viaTable = (c: KernelTableSource): boolean => {
            const pick = c.boardPick();
            const want = d.options.slice(0, Math.max(0, d.min));
            if (pick && classifyDecision(d).board && !c.paying()) {
              for (const o of want) { if (o.seatId) c.boardPick()!.onToggleSeat(o.seatId); else c.boardPick()!.onToggleCard(o.card!.id); }
              if (!c.boardPick()!.canConfirm) return false;
              c.boardPick()!.onConfirm();
              return true;
            }
            return c.answer(d.id, d.numeric || d.kind === "choose_number" ? { number: Math.max(0, d.min) } : d.kind === "choose_yes_no" ? { yes: false } : { ids: want.map((o: any) => o.id) });
          };
          const r1 = viaTable(solo), r2 = viaTable(src);
          answered++;
          expect(r2, `step ${i} ${d.kind}: friend's table answer reached the engine like solo`).toBe(r1);
          expect(mpKs.state, `step ${i} ${d.kind}: same game state after the answer`).toEqual(soloKs.state);
          continue;
        }
        const act = pickAction(soloKs.legal(actor), rng, soloKs.state);
        if (!act) break;
        const r1 = soloKs.dispatch(actor, act), r2 = mpKs.dispatch(actor, act);
        expect(r2.ok, `step ${i} same result`).toBe(r1.ok);
      }
    }, 120_000);
  }
  it("covered decision kinds", () => { console.log([...kinds].sort(), "answered via table:", answered); });
});
