// Wording of the questions a human sees (prompt audit findings): articles by sound, the search / shuffle / copy-replacement sentences, optional "exile target" naming the
// chosen target (and showing it), the optional step of an ability showing its chosen target.
import { describe, expect, it } from "vitest";
import { fixArticles, withArticle } from "../prompts";
import { ctx, mini } from "@/kernel/integration/testgame";

const promptsOf = (card: string): Array<{ title: string; instruction: string; yesLabel?: string; noLabel?: string }> => {
  const out: Array<{ title: string; instruction: string; yesLabel?: string; noLabel?: string }> = [];
  const rec = (n: unknown): void => { if (Array.isArray(n)) n.forEach(rec); else if (n && typeof n === "object") { const o = n as Record<string, unknown>; if (typeof o.title === "string" && typeof o.instruction === "string") out.push(o as never); Object.values(o).forEach(rec); } };
  rec(ctx.cards(card)!.kernel);
  return out;
};

describe("prompt wording", () => {
  it("articles follow the sound", () => {
    expect(withArticle("enchantment")).toBe("an enchantment");
    expect(withArticle("Aura")).toBe("an Aura");
    expect(withArticle("unicorn")).toBe("a unicorn");
    expect(withArticle("hour")).toBe("an hour");
    expect(fixArticles("Choose a opponent. Search for a Aura or a artifact; a creature, a one-shot.")).toBe("Choose an opponent. Search for an Aura or an artifact; a creature, a one-shot.");
  });
  it("Moon-Blessed Cleric: 'an enchantment', put on top of the library", () => {
    const text = promptsOf("Moon-Blessed Cleric").map((p) => p.instruction).join("\n");
    expect(text).not.toMatch(/\ba enchantment/);
    expect(text).not.toMatch(/onto the library/);
  });
  it("Ponder / Portent: the shuffle question has real button labels", () => {
    for (const c of ["Ponder", "Portent"]) {
      const p = promptsOf(c).find((x) => /shuffle/i.test(x.instruction))!;
      expect(p.yesLabel).toBe("Shuffle your library");
      expect(p.noLabel).toBe("Don't shuffle");
    }
  });
  it("enter-as-copy replacements say what they do", () => {
    for (const c of ["Copy Enchantment", "Estrid's Invocation", "Mirrormade"]) {
      const p = promptsOf(c).find((x) => /copy/i.test(x.title))!;
      expect(p, c).toBeDefined();
      expect(p.instruction).not.toMatch(/apply this replacement/);
      expect(p.noLabel).toBe("Enter as itself");
      expect(p.yesLabel).toMatch(/^Copy an? /);
    }
    expect(promptsOf("Estrid's Invocation").find((x) => /copy/i.test(x.title))!.instruction).toContain("you control");
  });
  it("Return to Dust: the optional second exile names its target and shows it", () => {
    const t = mini(["p1", "p2"], { phase: "precombat_main" });
    for (let i = 0; i < 4; i++) t.give("p1", "Plains", "battlefield");
    const a = t.give("p2", "Sol Ring", "battlefield");
    const b = t.give("p2", "Sphere of Safety", "battlefield");
    const spell = t.give("p1", "Return to Dust", "hand");
    t.ok({ type: "castSpell", player: "p1", cardId: spell, targets: { t1: [a], t2: [b] }, autoPay: true });
    t.settle();
    const p = t.state.pending!;
    expect(p.kind).toBe("choose_yes_no");
    expect(p.prompt.instruction).toMatch(/Sphere of Safety/);
    expect(p.prompt.instruction).not.toMatch(/exile target\?/);
    expect(p.subjects).toContain(b);
  });
});
