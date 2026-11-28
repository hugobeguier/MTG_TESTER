// Log lines for resolutions that used to read "No visible effect": scry / surveil ("X scries 2: kept 1 on top, put 1 on the bottom", counts only, no card names)
// and a permanent returned to its owner's hand by a decision-chosen move (Simic Growth Chamber), plus the soak trigger audit ignoring a permanent that lost its abilities.
import { describe, expect, it } from "vitest";
import type { Step } from "../schema";
import { fam, sorcery } from "./famkit";
import { G, base, ids } from "./aminatoukit";
import { ctx } from "../integration/testgame";
import { formatEvent, namesForViewer } from "../integration/eventLog";
import { eventsFor } from "./view";
import { effectiveView } from "./legal";
import { TriggerAudit } from "../soak/triggerAudit";

const S = (s: Record<string, unknown>) => s as unknown as Step;

function scryGame(step: Step) {
  const t = fam({ Spell: sorcery("Spell", "{U}", [step]) });
  t.give("p1", "Island", "battlefield");
  for (const x of ["E", "D", "C", "B", "A"]) t.give("p1", `Fill ${x}`, "library");
  t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Spell", "hand") });
  const res = t.resolveTop();
  return { t, res, ids: res.pending!.options.map((o) => o.id) };
}

describe("scry / surveil log lines", () => {
  it("scry: says how many stayed on top and how many went to the bottom, to every viewer, without naming a card", () => {
    const { t, res, ids } = scryGame(S({ kind: "scry", amount: 3 }));
    const out = t.answer(res, { place: { toBottom: [ids[1]], top: [ids[2], ids[0]] } });
    for (const viewer of ["p1", "p2"]) {
      const evs = eventsFor(t.state, viewer, out.events);
      const lines = evs.map((e) => formatEvent(e, namesForViewer(t.state, viewer))?.message).filter(Boolean);
      expect(lines).toContain("p1 scries 3: kept 2 on top, put 1 on the bottom.");
      expect(lines.join(" ")).not.toMatch(/Fill/);
    }
  });

  it("surveil: counts the cards put into the graveyard; keeping everything is said too", () => {
    const a = scryGame(S({ kind: "surveil", amount: 2 }));
    const out = a.t.answer(a.res, { place: { toGraveyard: [a.ids[0]], top: [a.ids[1]] } });
    expect(out.events.map((e) => formatEvent(e, namesForViewer(a.t.state, "p2"))?.message)).toContain("p1 surveils 2: kept 1 on top, put 1 into the graveyard.");
    const b = scryGame(S({ kind: "scry", amount: 2 }));
    const out2 = b.t.answer(b.res, { place: { top: b.ids } });
    expect(out2.events.map((e) => formatEvent(e, namesForViewer(b.t.state, "p2"))?.message)).toContain("p1 scries 2: kept 2 on top.");
  });
});

describe("return to hand by a chosen move", () => {
  it("Simic Growth Chamber: the land it returns is logged as returning to its owner's hand", () => {
    const m = base(); const f = m.give("p1", "Forest", "battlefield"); const c = m.give("p1", "Simic Growth Chamber", "hand"); const g = new G(m);
    g.land("p1", c, ids(f));
    expect(g.zone(f)).toBe("hand");
    const lines = g.events.map((e) => formatEvent(e, namesForViewer(g.s, "p1"))?.message);
    expect(lines).toContain("Forest returns to its owner's hand.");
    // another seat does not see the card in that hand: it still gets the line, without the name
    expect(g.events.map((e) => formatEvent(e, namesForViewer(g.s, "p2"))?.message)).toContain("a card returns to its owner's hand.");
  });
});

describe("soak trigger audit", () => {
  const landfall = (stripped: boolean) => {
    const m = base(); const t = m.give("p1", "Tatyova, Benthic Druid", "battlefield"); const f = m.give("p1", "Forest", "hand");
    const moon = m.give("p1", "Imprisoned in the Moon", "hand"); m.give("p1", "Island", "battlefield"); m.give("p1", "Island", "battlefield"); m.give("p1", "Island", "battlefield");
    const g = new G(m);
    if (stripped) { g.cast("p1", moon, {}, ids(t)); expect(effectiveView(g.s, t, ctx).abilities.some((a) => a.kind === "triggered")).toBe(false); }
    const audit = new TriggerAudit(ctx);
    const before = g.events.length;
    g.land("p1", f);
    audit.observe(g.s, g.events.slice(before), 0);
    return audit.rows().find((r) => r.card === "Tatyova, Benthic Druid");
  };
  it("counts the landfall as met while the permanent has its ability (control)", () => {
    expect(landfall(false)).toMatchObject({ met: 1, fired: 1 });
  });
  it("does not expect a landfall trigger from a permanent that lost all abilities (Imprisoned in the Moon on Tatyova)", () => {
    const row = landfall(true);
    expect(row?.met ?? 0).toBe(0);
    expect(row?.fired ?? 0).toBe(0);
  });
});
