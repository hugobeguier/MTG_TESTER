// Cards data/cards.db lacks (data/kernel-drafts/extra-cards.json) and Secret Lair flavor names must validate in the legacy deck builder
// (createDeckFromList + the real card catalog) and still pass the kernel hand-off gate. Real decks: decks/custom (Tatyova, Sigarda, Edric).
import { describe, expect, it } from "vitest";
import { loadCardCatalog, lookupCard, buildCatalog } from "./cardCatalog";
import { FLAVOR_NAMES } from "./cardAliases";
import { createDeckFromList } from "./deckParser";
import { createSelfPlayGame } from "./selfplay/orchestrator";
import { buildPack } from "@/kernel/integration/nodePack";
import { packKit } from "@/kernel/integration/cardPack";
import { kernelReadiness, type LoadedPacks } from "@/components/game/kernelPacks";
import type { CardRecord } from "./types";

const catalog = loadCardCatalog();
const lookup = { lookup: (name: string) => lookupCard(catalog, name) };

describe("legacy catalog knows the extra cards and flavor names", () => {
  it("looks up Yavimaya Hollow and Triumph of the Hordes with their printed data and Scryfall art", () => {
    const hollow = lookupCard(catalog, "Yavimaya Hollow");
    expect(hollow?.typeLine).toBe("Legendary Land");
    expect(hollow?.imageUris?.normal).toContain("cards.scryfall.io");
    const triumph = lookupCard(catalog, "triumph of the hordes");
    expect(triumph?.manaCost).toBe("{2}{G}{G}");
    expect(triumph?.manaValue).toBe(4);
  });

  it("resolves I Hate Mondays to the Beast Within record (the table's single alias list)", () => {
    expect(FLAVOR_NAMES["I Hate Mondays"]).toBe("Beast Within");
    expect(lookupCard(catalog, "I Hate Mondays")?.name).toBe("Beast Within");
  });

  it("a card with no art and a real catalog row still wins over an extra row", () => {
    const real: CardRecord = { id: "r", name: "Beast Within", typeLine: "Instant", oracleText: "x", manaValue: 3, colors: [], colorIdentity: [] };
    expect(buildCatalog([real], undefined, "builtin").byName.get("i hate mondays")).toBe(real);
  });
});

describe("the three friend decks validate and hand off to the kernel", () => {
  const files = ["Tatyova, Benthic Druid.txt", "Sigarda, Host of Herons.txt", "Edric, Spymaster of Trest.txt"];
  const slugs = ["tatyova-benthic-druid", "sigarda-host-of-herons", "edric-spymaster-of-trest"];

  it("createDeckFromList reports no Unknown card for the pasted lists", () => {
    const tatyova = createDeckFromList({ owner: "t", deckList: "Commander: Tatyova, Benthic Druid\n1 I Hate Mondays (SLD) 2671\n1 Yavimaya Hollow\n1 Triumph of the Hordes", catalog: lookup });
    expect(tatyova.validation.errors.filter((e) => e.startsWith("Unknown card"))).toEqual([]);
    // the deck carries the oracle name: the kernel packs and the decklist display agree on it
    expect(tatyova.cards.map((c) => c.name)).toContain("Beast Within");
    expect(tatyova.cards.map((c) => c.name)).not.toContain("I Hate Mondays");
    expect(tatyova.cards.find((c) => c.name === "Yavimaya Hollow")?.card?.imageUris?.normal).toBeTruthy();
  });

  it("legacy seats built from the real deck files have no unknown cards and pass kernelReadiness", () => {
    const session = createSelfPlayGame({ deckListPaths: files, seed: 11, forceFirstSeatIndex: 0 });
    for (const seat of session.seats) expect(seat.deck?.validation.errors.filter((e) => e.startsWith("Unknown card")) ?? []).toEqual([]);
    const packs = slugs.map((s) => JSON.parse(JSON.stringify(buildPack(s, { catalog: false }))));
    const loaded: LoadedPacks = { kit: packKit(packs), packs, readyCommanders: new Set(packs.map((p: { decks: Array<{ commander?: string }> }) => p.decks[0].commander!)) };
    const seated = { ...session, seats: session.seats.map((s, i) => ({ ...s, kind: i === 0 ? ("human" as const) : ("agent" as const) })) };
    expect(kernelReadiness(seated, loaded, { multiplayer: true })).toEqual({ ok: true });
    // even a seat card still named by the flavor name resolves in the packs
    expect(loaded.kit.lookup("I Hate Mondays")?.name).toBe("Beast Within");
  });
});
