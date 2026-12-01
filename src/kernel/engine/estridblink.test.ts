// Estrid's Invocation blinks itself at upkeep: the return is a NEW object entering (enters-observers fire, the as-enters copy is asked again).
import { describe, expect, it } from "vitest";
import { G, base, lands, toUpkeep, type Answerer } from "./aminatoukit";

type Plan = { first?: "copy" | "decline"; second?: "same" | "other" | "decline"; exile?: boolean };
function run(plan: Plan) {
  const m = base();
  lands(m, "p1", "Island", "Island", "Island");
  const crucible = m.give("p1", "Crucible of Fire", "battlefield");
  const prop = m.give("p1", "Propaganda", "battlefield");
  const eid = m.give("p1", "Eidolon of Blossoms", "battlefield");
  const inv = m.give("p1", "Estrid's Invocation", "hand");
  const g = new G(m);
  const seen: Array<{ kind: string; title: string; instruction: string; labels: string[] }> = [];
  let phase = 1;
  const ans: Answerer = (p) => {
    seen.push({ kind: p.kind, title: p.prompt.title, instruction: p.prompt.instruction, labels: p.options.map((o) => o.label) });
    const isCopyQ = /copy|enter/i.test(JSON.stringify(seen[seen.length - 1]));
    if (p.kind === "choose_yes_no") {
      if (/exile/i.test(seen[seen.length - 1].title + seen[seen.length - 1].instruction)) return { yes: plan.exile ?? true };
      const want = phase === 1 ? plan.first !== "decline" : plan.second !== "decline";
      return { yes: want };
    }
    if (p.kind === "choose_cards" && isCopyQ) {
      const pick = phase === 1 ? crucible : plan.second === "other" ? prop : crucible;
      return { ids: [pick] };
    }
    return undefined;
  };
  const hand0 = g.pl("p1").hand.length;
  g.cast("p1", inv, {}, ans);
  const afterCast = { hand: g.pl("p1").hand.length, id: g.obj(inv).timestamp, name: g.chars(inv).name };
  const eidBefore = g.pl("p1").hand.length;
  phase = 2; g.events.length = 0;
  toUpkeep(g, "p1", ans); g.drive(ans);
  return { g, inv, eid, afterCast, hand0, eidBefore, seen };
}
const sub = (g: G, id: string) => g.events.filter((e) => JSON.stringify(e).includes(`"${id}"`));
const kinds = (g: G, id: string) => sub(g, id).map((e) => (e as { type: string }).type);

describe("Estrid's Invocation blinks itself", () => {
  it("same copy again: leaves, re-enters as a new object, observers fire once, copy is re-asked, upkeep ability applies again", () => {
    const r = run({ first: "copy", second: "same" });
    expect(r.afterCast.name).toBe("Crucible of Fire");
    expect(r.afterCast.hand).toBe(r.hand0); // cast Estrid (-1), Eidolon draw (+1)
    const { g, inv } = r;
    expect(g.zone(inv)).toBe("battlefield");
    expect(g.obj(inv).timestamp).toBeGreaterThan(r.afterCast.id);
    expect(g.chars(inv).name).toBe("Crucible of Fire");
    expect(g.chars(inv).abilities.some((a) => /exile this enchantment/.test(a.text))).toBe(true);
    const zc = g.events.filter((e) => (e as { type: string; id?: string }).type === "zone_change" && (e as { id?: string }).id === inv).map((e) => `${(e as never as { from: string }).from}>${(e as never as { to: string }).to}`);
    expect(zc).toEqual(["battlefield>exile", "exile>battlefield"]);
    expect(kinds(g, inv)).toContain("etb");
    expect(g.events.filter((e) => (e as { type: string }).type === "replacement_applied" && (e as { id?: string }).id === inv)).toHaveLength(1); // as-enters copy replacement ran again
    expect(g.pl("p1").hand.length).toBe(r.afterCast.hand + 1); // Eidolon fired exactly once for the re-entry
    expect(r.seen.filter((s) => /enter as a copy\?/.test(s.title))).toHaveLength(2);
    expect(r.seen.filter((s) => /choose what to copy/.test(s.title))).toHaveLength(2);
  });
  it("different copy: re-enters as the other enchantment (with the upkeep ability), observers fire once", () => {
    const r = run({ first: "copy", second: "other" });
    expect(r.g.chars(r.inv).name).toBe("Propaganda");
    expect(r.g.chars(r.inv).abilities.some((a) => /exile this enchantment/.test(a.text))).toBe(true);
    expect(r.g.pl("p1").hand.length).toBe(r.afterCast.hand + 1);
  });
  it("declining the copy: re-enters as itself, observers still fire, and it no longer has the upkeep ability", () => {
    const r = run({ first: "copy", second: "decline" });
    expect(r.g.zone(r.inv)).toBe("battlefield");
    expect(r.g.chars(r.inv).name).toBe("Estrid's Invocation");
    expect(r.g.chars(r.inv).abilities.some((a) => /exile this enchantment/.test(a.text) && a.id.startsWith("copy:"))).toBe(false);
    expect(kinds(r.g, r.inv)).toContain("etb");
    expect(r.g.pl("p1").hand.length).toBe(r.afterCast.hand + 1);
  });
  it("declining the upkeep 'may': nothing leaves, no observer fires", () => {
    const r = run({ first: "copy", exile: false });
    expect(kinds(r.g, r.inv)).not.toContain("etb");
    expect(r.g.pl("p1").hand.length).toBe(r.afterCast.hand);
  });
  it("prompts read clearly", () => {
    const r = run({ first: "copy", second: "same" });
    const exileQ = r.seen.find((s) => /exile/.test(s.instruction))!;
    expect(exileQ.instruction).toBe("Do you want to exile this enchantment? If you do, return it to the battlefield under its owner's control.");
    const pick = r.seen.find((s) => /choose what to copy/.test(s.title))!;
    expect(pick.instruction).toBe("Choose an enchantment you control to copy.");
    expect(pick.labels).toEqual(expect.arrayContaining(["Crucible of Fire", "Propaganda"]));
  });
});
