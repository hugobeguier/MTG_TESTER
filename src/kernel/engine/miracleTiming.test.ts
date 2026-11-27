// Miracle (and every "you may cast it" during a resolving ability) ignores timing: also in an OPPONENT's turn, with the stack non-empty, and also for
// cards whose cast asks a later question (Adventure face choice). A normal cast of the same card still respects timing.
import { describe, expect, it } from "vitest";
import { G, base, lands, abId } from "./aminatoukit";
import type { PendingView } from "./types";

function oppTurn(m: ReturnType<typeof base>) { m.state.turn.active = "p2"; m.state.priority = "p1"; }
const yes = (p: PendingView) => (p.kind === "choose_yes_no" ? { yes: true } : undefined);

describe("miracle ignores timing", () => {
  it("Virtue of Persistence via Aminatou miracle in the opponent's turn (Adventure card, stack non-empty)", () => {
    const m = base({ lib: false }); m.give("p1", "Aminatou, Veil Piercer", "battlefield");
    lands(m, "p1", "Island", "Swamp", "Swamp"); for (let i = 0; i < 6; i++) m.give("p1", "Island", "library");
    const v = m.give("p1", "Virtue of Persistence", "library", { top: true });
    const bs = m.give("p1", "Greed", "battlefield"); lands(m, "p1", "Swamp"); oppTurn(m);
    const g = new G(m); const asked: string[] = [];
    g.act("p1", bs, abId("Greed", /Draw a card/), {}, (p) => { asked.push(`${p.kind}:${p.prompt?.title ?? ""}`); if (p.kind === "choose_yes_no") return { yes: true }; return undefined; });
    expect(g.zone(v), asked.join("\n") + "\n" + g.log().join("\n")).toBe("battlefield");
    expect(asked.some((a) => /which face/.test(a))).toBe(false); // the miracle cast is the enchantment half: no face prompt
    expect(g.unresolved()).toEqual([]);
  });
  it("a Room cast with Aminatou's miracle asks for a door and unlocks the chosen door", () => {
    const m = base({ lib: false });
    m.give("p1", "Aminatou, Veil Piercer", "battlefield");
    lands(m, "p1", "Swamp", "Plains", "Plains");
    for (let i = 0; i < 4; i++) m.give("p1", "Island", "library");
    const room = m.give("p1", "Secret Arcade", "library", { top: true });
    const greed = m.give("p1", "Greed", "battlefield");
    const g = new G(m);
    g.act("p1", greed, abId("Greed", /Draw a card/), {}, (p) => {
      if (p.kind === "choose_yes_no") return { yes: true };
      if (p.kind === "choose_cast_option" && /which face/i.test(p.prompt?.title ?? "")) return { ids: ["Dusty Parlor"] };
      return undefined;
    });
    expect(g.asked).toContain("choose_cast_option");
    expect(g.zone(room)).toBe("battlefield");
    expect(g.obj(room).face).toBe("Dusty Parlor");
    expect(g.obj(room).unlocked).toEqual(["Dusty Parlor"]);
    expect(g.unresolved()).toEqual([]);
  });
  it("a normal cast of Virtue in the opponent's turn is refused with the timing reason", () => {
    const m = base(); lands(m, "p1", "Swamp", "Swamp", "Swamp", "Swamp", "Swamp", "Swamp"); const v = m.give("p1", "Virtue of Persistence", "hand"); oppTurn(m);
    const g = new G(m);
    const r = g.ks.dispatch("p1", { type: "castSpell", player: "p1", cardId: v, autoPay: true, face: "Virtue of Persistence" } as never);
    expect(r.ok).toBe(false); expect(JSON.stringify(r.error)).toMatch(/main phase/);
  });
  it("Temporal Mastery (sorcery) via its printed miracle in the opponent's turn", () => {
    const m = base({ lib: false }); lands(m, "p1", "Island", "Island", "Island"); for (let i = 0; i < 6; i++) m.give("p1", "Island", "library");
    const t = m.give("p1", "Temporal Mastery", "library", { top: true }); const bs = m.give("p1", "Greed", "battlefield"); lands(m, "p1", "Swamp"); oppTurn(m);
    const g = new G(m); g.act("p1", bs, abId("Greed", /Draw a card/), {}, yes);
    expect(["battlefield", "exile"].includes(g.zone(t)!) || g.zone(t) === "exile", g.zone(t) + "\n" + g.log().join("\n")).toBe(true);
    expect(g.unresolved()).toEqual([]);
  });

  // The same defect existed for every "you may cast it" granted while an ability resolves: here Mind's Dilation (p1) on p2's turn, with p2's own spell still on the stack.
  for (const name of ["Virtue of Persistence", "Temporal Mastery"]) {
    it(`Mind's Dilation: free cast of ${name} during the opponent's turn`, () => {
      const m = base({ lib: false }); m.give("p1", "Mind's Dilation", "battlefield"); lands(m, "p2", "Island");
      for (let i = 0; i < 4; i++) m.give("p2", "Island", "library");
      const c = m.give("p2", name, "library", { top: true }); const a = m.give("p2", "Brainstorm", "hand");
      m.state.turn.active = "p2"; m.state.priority = "p2";
      const g = new G(m); g.cast("p2", a, {}, (p) => (p.kind === "choose_yes_no" ? { yes: true } : p.player === "p2" ? { ids: p.options.slice(0, p.min).map((o) => o.id) } : undefined));
      const z = g.zone(c); void z;
      expect(g.log().some((l) => l.startsWith(`Resolving ${name}`)), `${z} ${g.log().join(" | ")}`).toBe(true); // it WAS cast and resolved (not just exiled)
      expect(g.unresolved()).toEqual([]);
    });
  }
});
