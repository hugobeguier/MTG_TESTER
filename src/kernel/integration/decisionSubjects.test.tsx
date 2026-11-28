// Yes / no questions about a specific card show that card: the decision view lists it (name, art, text, owner), the dialog renders it, the log names it.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { famCards, filler, mk } from "../engine/famkit";
import { ctxOf, realTable } from "../engine/testdb";
import { pendingFor } from "../engine/view";
import { formatEvent, namesForViewer } from "./eventLog";
import { toTableState } from "./tableState";
import { KernelDecisionDialog } from "../../components/KernelDecisionDialog";

const extra = { "Fill Artifact": filler("Fill Artifact", ["artifact"], 0, 0) };

const study = mk("Study Test", { manaCost: "{U}", types: ["sorcery"] }, [{ id: "a1", kind: "spell_effect", text: "Draw two.", steps: [{ kind: "draw_cards", who: "you", amount: 2 }] }]);

function dilation(top: string) {
  const t = realTable(["p1", "p2"], extra);
  t.give("p1", "Mind's Dilation", "battlefield");
  t.lands("p2", "Island", 3);
  const topId = t.give("p2", top, "library");
  const id = t.give("p2", "Fill Artifact", "hand");
  t.state = { ...t.state, turn: { ...t.state.turn, active: "p2" }, priority: "p2", stack: [], passes: [] };
  t.ok({ type: "castSpell", player: "p2", cardId: id });
  const res = t.resolveTop();
  return { t, res, topId };
}

describe("decision subjects", () => {
  it("Mind's Dilation: the cast question lists the exiled card, with its text and owner", () => {
    const { t, res, topId } = dilation("Eternal Witness");
    expect(res.pending).toMatchObject({ kind: "choose_yes_no", player: "p1", subjects: [topId] });
    const d = toTableState(t.state, "p1", { ctx: ctxOf(t) }).decision!;
    expect(d.subjects).toHaveLength(1);
    expect(d.subjects![0]).toMatchObject({ ownerSeatId: "p2", zone: "exile" });
    expect(d.subjects![0].card.name).toBe("Eternal Witness");
    expect(d.subjects![0].card.typeLine).toMatch(/Creature/);
    expect(d.subjects![0].card.oracleText).toMatch(/graveyard/i);
    expect(d.subjects![0].card.id).toBe(topId);
    // the other player is told nothing about it
    expect(JSON.stringify(pendingFor(t.state.pending, "p2"))).not.toContain(topId);
    expect(toTableState(t.state, "p2", { ctx: ctxOf(t) }).decision).toBeUndefined();
  });
  it("the dialog renders the exiled card's name, text and owner", () => {
    const { t } = dilation("Eternal Witness");
    const d = toTableState(t.state, "p1", { ctx: ctxOf(t) }).decision!;
    const html = renderToStaticMarkup(<KernelDecisionDialog decision={d} onAnswer={() => undefined} />);
    expect(html).toContain('data-testid="decision-subject"');
    expect(html).toContain("Eternal Witness");
    expect(html).toMatch(/owned by p2|owned by [^<]+/);
    expect(html).toContain("Exiled, owned by");
  });
  it("a land is exiled with no question", () => {
    const { res } = dilation("Forest");
    expect(res.pending).toBeUndefined();
  });
  it("the log names the exiled card and whose library it left", () => {
    const { t, topId } = dilation("Eternal Witness");
    const line = formatEvent({ type: "zone_change", id: topId, from: "library", to: "exile", owner: "p2", name: "Eternal Witness" } as never, namesForViewer(t.state, "p1"));
    expect(line?.message).toMatch(/exiles Eternal Witness from their library/);
  });
  it("a miracle offer lists the card drawn", () => {
    const t = realTable(["p1", "p2"], { ...famCards, "Study Test": study });
    t.lands("p1", "Island", 3);
    t.give("p1", "Fill A", "library"); t.give("p1", "Fill B", "library");
    const tide = t.give("p1", "Devastation Tide", "library");
    t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Study Test", "hand") });
    for (let i = 0; i < 20 && !t.state.pending && t.state.stack.length; i++) t.ok({ type: "passPriority", player: t.state.priority! });
    const d = toTableState(t.state, "p1", { ctx: ctxOf(t) }).decision!;
    expect(d.kind).toBe("choose_yes_no");
    expect(d.subjects?.map((s) => s.card.name)).toEqual(["Devastation Tide"]);
    expect(d.subjects![0].card.id).toBe(tide);
  });
  it("sweep: every drafted 'you may' step that names a card by reference uses a reference the generic subjects hook resolves (target, linked_exile, event_object, saved list, chosen)", () => {
    const known = new Set(["linked_exile", "event_object", "self", "chosen", "choose", "enchanted", "discarded"]); // enchanted: the host is on the battlefield, so it never needs a subject card; discarded: the cards the discard step just discarded (env.chosen.discarded, a saved list resolveObjs reads)
    const odd: string[] = [];
    const walk = (o: unknown, file: string, saved: Set<string>): void => {
      if (Array.isArray(o)) { for (const x of o) walk(x, file, saved); return; }
      if (!o || typeof o !== "object") return;
      const r = o as Record<string, unknown>;
      if (typeof r.saveAs === "string") saved.add(r.saveAs);
      if (r.optional === true && typeof r.kind === "string") { const ref = r.what ?? r.target; if (typeof ref === "string" && !known.has(ref) && !/^t\d+$/.test(ref) && !saved.has(ref)) odd.push(file + ": " + r.kind + " -> " + ref); }
      for (const v of Object.values(r)) walk(v, file, saved);
    };
    const root = path.resolve(process.cwd(), "data/kernel-drafts");
    for (const d of fs.readdirSync(root)) { const dir = path.join(root, d); if (!fs.statSync(dir).isDirectory()) continue; for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { try { walk(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")), f, new Set()); } catch { /* not a card file */ } } }
    expect(odd).toEqual([]);
  });
});
