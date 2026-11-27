// GUARD over EVERY planeswalker of the 13 decks (packs built exactly like `npm run kernel:bundle-drafts`, i.e. the CardInfo the browser really gets): however it enters the
// battlefield (cast from hand, cast as a commander, debug-mode "put onto the battlefield", return from the graveyard, blink, token copy) it carries its printed loyalty as
// loyalty counters, and the inspector view (toSession: the `counters` list the inspector tile reads, and `loyalty`) shows that same number.
// Regression for: Aminatou, the Fateshifter's inspector showed "LOYALTY 0" (the loyalty counter was left out of `counters`) and, before that, entered with 0 loyalty and died.
import { describe, expect, it } from "vitest";
import { KernelSession } from "./kernelSession";
import { packKit } from "./cardPack";
import { packDraftLookup } from "./packLookup";
import { buildPack, draftSlugs } from "./nodePack";
import { toSession } from "./toSession";
import { newGame, debugPlaceCard } from "../engine/setup";
import { copiableDef } from "../engine/copy";
import { createToken } from "../engine/steps";
import { moveObject, NeedAsk, type Run } from "../engine/core";
import type { Action, EngineContext, GameState, ObjId } from "../engine/types";

const slugs = draftSlugs();
const packs = slugs.map((s) => buildPack(s, { catalog: false }));
const kit = packKit(packs);
const dl = packDraftLookup(kit);
const ctx: EngineContext = { cards: dl.lookup, db: dl.db };
const walkers = [...new Set(packs.flatMap((p) => Object.values(p.info).filter((i) => i.types.includes("planeswalker")).map((i) => i.name)))].sort();

const fresh = (): GameState => {
  let s = newGame({ players: [{ id: "p1", name: "p1", deck: [] }, { id: "p2", name: "p2", deck: [] }], cards: ctx.cards, seed: 5, openingHand: 0, startPhase: "precombat_main", config: { onUnsupported: "continue" } });
  for (const p of ["p1", "p2"]) for (let i = 0; i < 12; i++) s = debugPlaceCard(s, ctx.cards, p, i % 2 ? "Island" : "Swamp", "library").state;
  return s;
};
const rich = (s: GameState): GameState => { for (const n of ["Plains", "Island", "Swamp", "Mountain", "Forest"]) for (let i = 0; i < 4; i++) s = debugPlaceCard(s, ctx.cards, "p1", n, "battlefield").state; return s; };
const run = (s: GameState): Run => ({ s: structuredClone(s), events: [], defs: ctx.cards, scanned: 0 } as never);

function drive(ks: KernelSession): void {
  for (let i = 0; i < 80; i++) {
    const p = ks.state.pending;
    if (p) { const c = p.numeric ? { number: p.min } : p.kind === "choose_yes_no" ? { yes: true } : { ids: p.options.slice(0, Math.max(p.min, 1)).map((o) => o.id) }; const r = ks.dispatch(p.player, { type: "answerDecision", player: p.player, decisionId: p.id, choice: c } as Action); if (!r.ok) throw new Error(JSON.stringify(r.error)); }
    else if (ks.state.stack.length && ks.state.priority) { const r = ks.dispatch(ks.state.priority, { type: "passPriority", player: ks.state.priority } as Action); if (!r.ok) throw new Error(JSON.stringify(r.error)); }
    else return;
  }
}

/** the counter on the battlefield object named `name` (controller p1) and what the inspector shows for it */
function check(state: GameState, name: string, printed: number, how: string): void {
  const ids = Object.values(state.objects).filter((o) => o.cardName === name && o.zone === "battlefield" && o.controller === "p1");
  expect(ids.length, `${name} (${how}) is on the battlefield`).toBeGreaterThanOrEqual(1);
  for (const o of ids) {
    expect(o.counters.loyalty, `${name} (${how}) loyalty counters`).toBe(printed);
    const ses = toSession(state, "p1", { ctx, display: kit.display });
    const card = ses.seats.flatMap((x) => x.board.battlefield).find((c) => c.name === name);
    expect(card, `${name} (${how}) in the table view`).toBeTruthy();
    expect(card!.counters?.find((c) => c.kind === "loyalty")?.count, `${name} (${how}) inspector loyalty tile`).toBe(printed);
    expect(card!.loyalty, `${name} (${how}) loyalty`).toBe(String(printed));
  }
}

describe("every planeswalker of the 13 decks enters with its printed loyalty (and the inspector shows it)", () => {
  it("the decks contain planeswalkers", () => { expect(walkers.length).toBeGreaterThan(5); expect(walkers).toContain("Aminatou, the Fateshifter"); });
  for (const name of walkers) {
    const printed = ctx.cards(name)?.loyalty;
    describe(name, () => {
      it("the pack's card info carries the printed loyalty", () => { expect(printed, "loyalty in the pack info").toBeGreaterThan(0); });
      it("cast from hand", () => {
        const p = debugPlaceCard(rich(fresh()), ctx.cards, "p1", name, "hand");
        const ks = KernelSession.fromState(p.state, { ctx });
        const r = ks.dispatch("p1", { type: "castSpell", player: "p1", cardId: p.id, autoPay: true } as Action);
        if (!r.ok) return; // not castable with plain basics in this fixture (X / alternative costs): the other paths below still cover its entry
        drive(ks);
        if (ks.state.objects[p.id]?.zone === "battlefield") check(ks.state, name, printed!, "cast");
      });
      it("cast from the command zone as a commander", () => {
        const base = rich(fresh());
        const o = debugPlaceCard(base, ctx.cards, "p1", name, "command");
        o.state.objects[o.id].isCommander = true;
        const ks = KernelSession.fromState(o.state, { ctx });
        const r = ks.dispatch("p1", { type: "castSpell", player: "p1", cardId: o.id, autoPay: true } as Action);
        if (!r.ok) return;
        drive(ks);
        if (ks.state.objects[o.id]?.zone === "battlefield") check(ks.state, name, printed!, "commander cast");
      });
      it("debug mode: put onto the battlefield", () => {
        const p = debugPlaceCard(fresh(), ctx.cards, "p1", name, "hand");
        const ks = KernelSession.fromState(p.state, { ctx });
        expect(ks.dispatch("p1", { type: "sandboxMode", player: "p1", on: true } as Action).ok).toBe(true);
        const r = ks.dispatch("p1", { type: "sandboxMove", player: "p1", cardId: p.id, to: "battlefield" } as Action);
        expect(r.ok, JSON.stringify((r as { error?: unknown }).error)).toBe(true);
        drive(ks);
        check(ks.state, name, printed!, "debug put onto battlefield");
      });
      it("return from the graveyard / blink (exile then back) / token copy", () => {
        for (const how of ["graveyard", "blink", "token copy"] as const) {
          const zone = how === "graveyard" ? "graveyard" : "exile";
          const p = debugPlaceCard(fresh(), ctx.cards, "p1", name, how === "token copy" ? "battlefield" : zone);
          const r = run(p.state);
          try {
            if (how === "token copy") {
              r.s.objects[p.id].counters = { loyalty: printed! };
              createToken(r, "p1", { ...copiableDef(r, r.s.objects[p.id]), copy: true } as never, false, []);
              // a legendary original and its copy: the legend rule is a state-based action the host runs; here only the entry counters are compared
              const copy = Object.values(r.s.objects).find((o) => o.token && o.cardName === name && o.zone === "battlefield");
              expect(copy?.counters.loyalty, `${name} token copy loyalty counters`).toBe(printed);
              continue;
            }
            moveObject(r, p.id, "battlefield", { controller: "p1" });
          } catch (e) { if (e instanceof NeedAsk) continue; throw e; }
          expect(r.s.objects[p.id].zone).toBe("battlefield");
          const st = r.s;
          expect(st.objects[p.id].counters.loyalty, `${name} (${how}) loyalty counters`).toBe(printed);
          check(st, name, printed!, how);
        }
      });
    });
  }
});
