// Sigarda, Host of Herons deck (data/kernel-drafts/sigarda-host-of-herons): every card has a draft the engine fully supports.
// The per-card rule tests are in sigardaB1..B4.test.ts.
import { describe, expect, it } from "vitest";
import { ctx } from "../integration/testgame";
import { cardUnsupported } from "./support";
import { readDeck } from "../integration/nodePack";
import { loadDraftLookup } from "../observer/draftLookup";

describe("Sigarda deck: every card is supported", () => {
  it("has no engine-unsupported card and no missing draft", () => {
    const deck = readDeck("Sigarda, Host of Herons")!;
    const dl = loadDraftLookup();
    const names = [deck.commander!, ...deck.cards.map((c) => c.name)];
    expect(names.length).toBeGreaterThanOrEqual(80);
    for (const n of names) {
      const def = ctx.cards(dl.resolve(n))!;
      expect(def, n).toBeTruthy();
      expect(dl.noDraft.has(dl.resolve(n)), n).toBe(false);
      expect(def.kernel?.abilities.length || /^(Forest|Plains)$/.test(n), n).toBeTruthy();
      expect(cardUnsupported(def).all, n).toEqual([]);
    }
  });
});
