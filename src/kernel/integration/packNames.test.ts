// Name resolution of the pack builder: "A / B" deck-list names resolve to the draft index's "A // B", a card cards.db does not know takes its printed data
// from the legacy catalog (so its existing draft is used), and every shipped deck is free of "missing draft".
import { describe, expect, it } from "vitest";
import { loadDraftLookup } from "../observer/draftLookup";
import { buildPack, draftSlugs } from "./nodePack";
import { packKit } from "./cardPack";

describe("draft name resolution", { timeout: 180000 }, () => {
  const dl = loadDraftLookup();
  it("a single slash between faces resolves to the double-slash draft name", () => {
    expect(dl.resolve("Find / Finality")).toBe("Find // Finality");
    expect(dl.resolve("Deathbonnet Sprout / Deathbonnet Hulk")).toBe("Deathbonnet Sprout // Deathbonnet Hulk");
    expect(dl.resolve("Find // Finality")).toBe("Find // Finality");
  });
  it("a face name resolves to the draft that carries it (front-face-only index names too)", () => {
    expect(dl.resolve("Heliod, the Radiant Dawn / Heliod, the Warped Eclipse")).toBe("Heliod, the Radiant Dawn");
    expect(dl.resolve("Secret Arcade / Dusty Parlor")).toBe("Secret Arcade");
    expect(dl.hasDraft("Find / Finality")).toBe(true);
    expect(dl.resolve("A Card Nobody Drafted")).toBe("A Card Nobody Drafted");
  });
  it("lookup of the single-slash name returns the drafted card, not a stub", () => {
    const def = dl.lookup("Find / Finality");
    expect(def?.kernel?.abilities.length).toBeGreaterThan(0);
    expect(dl.noDraft.has("Find / Finality")).toBe(false);
  });
  it("packKit resolves single-slash names against a pack's double-slash entries", () => {
    const kit = packKit([buildPack("meren-built-on-my-own", { catalog: false })]);
    expect(kit.lookup("Find / Finality")?.name).toBe("Find // Finality");
    expect(kit.lookup("Growing Rites of Itlimoc / Itlimoc, Cradle of the Sun")?.name).toBe("Growing Rites of Itlimoc // Itlimoc, Cradle of the Sun");
  });
});

describe("decks that were ready before the missing-draft check", { timeout: 180000 }, () => {
  for (const slug of ["aminatou", "lathliss", "meren-built-on-my-own", "reign-of-dragons"]) {
    it(`${slug}: no unsupported cards`, () => {
      expect(draftSlugs()).toContain(slug);
      const pack = buildPack(slug); // with the legacy catalog: Desolation of Smaug / Draconic Visitor / The Misty Mountains Cold are not in cards.db
      expect(pack.unsupported, JSON.stringify(pack.unsupported)).toEqual([]);
    });
  }
  it("a card absent from cards.db gets its printed data from the catalog", () => {
    const pack = buildPack("lathliss");
    const d = pack.cards["Draconic Visitor"];
    expect(d.types.length).toBeGreaterThan(0);
    expect(d.kernel.abilities.length).toBeGreaterThan(0);
  });
});
