import { describe, expect, it } from "vitest";
import { deckGroupOf, deckViewFromDeck, deckViewSize, deckWindowCapabilities, groupDeckByType, kernelReadyMatcher, savedDeckIdOfSeat, seatColumnCapabilities, type DeckSource } from "./deckView";

const art = (name: string) => ({ imageUris: { normal: `https://img.example/${name}.jpg` } });
const rec = (name: string, typeLine: string) => ({ name, typeLine, oracleText: "", manaValue: 0, colors: [], colorIdentity: [], ...art(name) });

describe("deckGroupOf", () => {
  it("picks the group by the first matching type", () => {
    expect(deckGroupOf("Basic Land — Forest")).toBe("Lands");
    expect(deckGroupOf("Artifact Land")).toBe("Lands");
    expect(deckGroupOf("Artifact Creature — Golem")).toBe("Creatures");
    expect(deckGroupOf("Enchantment Creature — Nymph")).toBe("Creatures");
    expect(deckGroupOf("Legendary Planeswalker — Jace")).toBe("Planeswalkers");
    expect(deckGroupOf("Instant")).toBe("Instants");
    expect(deckGroupOf("Sorcery")).toBe("Sorceries");
    expect(deckGroupOf("Legendary Artifact — Equipment")).toBe("Artifacts");
    expect(deckGroupOf("Enchantment — Aura")).toBe("Enchantments");
    expect(deckGroupOf("Instant // Land")).toBe("Instants"); // front face only
    expect(deckGroupOf(undefined)).toBe("Other");
  });
});

describe("groupDeckByType", () => {
  it("groups with copy counts, fixed heading order, sorted names, merged duplicates", () => {
    const groups = groupDeckByType([
      { name: "Forest", count: 20, typeLine: "Basic Land — Forest" },
      { name: "Command Tower", count: 1, typeLine: "Land" },
      { name: "Sol Ring", count: 1, typeLine: "Artifact" },
      { name: "Llanowar Elves", count: 1, typeLine: "Creature — Elf Druid" },
      { name: "Forest", count: 2, typeLine: "Basic Land — Forest" },
      { name: "Mystery", count: 1 }
    ]);
    expect(groups.map((g) => [g.name, g.count])).toEqual([["Creatures", 1], ["Artifacts", 1], ["Lands", 23], ["Other", 1]]);
    expect(groups[2].cards.map((c) => [c.name, c.count])).toEqual([["Command Tower", 1], ["Forest", 22]]);
  });
  it("returns nothing for an empty deck", () => {
    expect(groupDeckByType([])).toEqual([]);
  });
});

describe("deckViewFromDeck", () => {
  const deck: DeckSource = {
    commander: "Meren of Clan Nel Toth",
    cards: [
      { name: "Meren of Clan Nel Toth", count: 1, role: "commander", card: rec("Meren of Clan Nel Toth", "Legendary Creature — Elf Shaman") as never },
      { name: "Forest", count: 30, card: rec("Forest", "Basic Land — Forest") as never },
      { name: "Sol Ring", count: 1, card: rec("Sol Ring", "Artifact") as never }
    ]
  };
  it("separates the commander from the other cards and carries art URLs", () => {
    const view = deckViewFromDeck(deck, "Meren");
    expect(view.label).toBe("Meren");
    expect(view.commander).toBe("Meren of Clan Nel Toth");
    expect(view.commanderCard).toMatchObject({ name: "Meren of Clan Nel Toth", count: 1, art: "https://img.example/Meren of Clan Nel Toth.jpg" });
    expect(view.cards.map((c) => c.name)).toEqual(["Forest", "Sol Ring"]);
    expect(deckViewSize(view)).toBe(32);
  });
  it("falls back to the deck's commander name when the catalog has no card", () => {
    const view = deckViewFromDeck({ commander: "Unknown Guy", cards: [{ name: "Sol Ring", count: 1 }] });
    expect(view.commanderCard).toMatchObject({ name: "Unknown Guy", art: undefined });
    expect(view.cards[0].art).toBeUndefined();
  });
});

describe("capabilities: host vs guest", () => {
  it("only the host in edit mode may browse, create, save and delete", () => {
    expect(deckWindowCapabilities("host", "edit")).toEqual({ canBrowse: true, canCreate: true, canSave: true, canDelete: true });
    expect(deckWindowCapabilities("host", "view")).toEqual({ canBrowse: false, canCreate: false, canSave: false, canDelete: false });
    expect(deckWindowCapabilities("guest", "view")).toEqual({ canBrowse: false, canCreate: false, canSave: false, canDelete: false });
    expect(deckWindowCapabilities("guest", "edit")).toEqual({ canBrowse: false, canCreate: false, canSave: false, canDelete: false });
  });
  it("a guest cannot choose decks but can open the deck window", () => {
    expect(seatColumnCapabilities("host")).toEqual({ canChooseDeck: true, canOpenDeckWindow: true });
    expect(seatColumnCapabilities("guest")).toEqual({ canChooseDeck: false, canOpenDeckWindow: true });
  });
  it("a guest can choose the deck of their OWN seat only, and never edits the library", () => {
    expect(seatColumnCapabilities("guest", true).canChooseDeck).toBe(true);
    expect(seatColumnCapabilities("guest", false).canChooseDeck).toBe(false);
    expect(deckWindowCapabilities("guest", "view")).toEqual({ canBrowse: false, canCreate: false, canSave: false, canDelete: false });
    expect(deckWindowCapabilities("guest", "edit")).toEqual({ canBrowse: false, canCreate: false, canSave: false, canDelete: false });
  });
});

describe("seat helpers", () => {
  it("finds the saved deck a seat holds by its list text", () => {
    const lib = [{ id: "decks/a.txt", deckList: "Commander: A\n1 X" }, { id: "decks/b.txt", deckList: "Commander: B\n1 Y" }];
    expect(savedDeckIdOfSeat({ deckList: "Commander: B\n1 Y\n" }, lib)).toBe("decks/b.txt");
    expect(savedDeckIdOfSeat({ deckList: "other" }, lib)).toBeUndefined();
    expect(savedDeckIdOfSeat({ deckList: "  " }, lib)).toBeUndefined();
  });
  it("matches kernel-ready packs by deck label or commander, ignoring case", () => {
    const match = kernelReadyMatcher({ packs: [{ deck: "Aminatou", ready: true }, { deck: "Breena, the Demagogue", ready: false }] });
    expect(match({ label: "aminatou", commander: "?" })).toBe(true);
    expect(match({ label: "x", commander: "AMINATOU" })).toBe(true);
    expect(match({ label: "Breena, the Demagogue", commander: "Breena, the Demagogue" })).toBe(false);
    expect(kernelReadyMatcher(undefined)({ label: "Aminatou", commander: "" })).toBe(false);
  });
});
