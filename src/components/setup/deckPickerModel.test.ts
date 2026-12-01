import { describe, expect, it } from "vitest";
import { filterDecks, loadRecent, orderDecks, pickRandomDeck, pushRecent, saveRecent, usedByMap } from "./deckPickerModel";

const decks = [
  { id: "a", label: "Aminatou", commander: "Aminatou, the Fateshifter" },
  { id: "m", label: "Meren deck", commander: "Meren of Clan Nel Toth" },
  { id: "z", label: "Zur", commander: "Zur the Enchanter" }
];

describe("deckPickerModel", () => {
  it("filters by deck or commander name, case and accent insensitive, all words must match", () => {
    expect(filterDecks(decks, "").length).toBe(3);
    expect(filterDecks(decks, "MEREN").map((d) => d.id)).toEqual(["m"]);
    expect(filterDecks(decks, "fateshifter").map((d) => d.id)).toEqual(["a"]);
    expect(filterDecks(decks, "nel toth").map((d) => d.id)).toEqual(["m"]);
    expect(filterDecks(decks, "meren zur")).toEqual([]);
  });
  it("orders recently used first, ignoring unknown ids and duplicates", () => {
    expect(orderDecks(decks, ["z", "gone", "z", "a"]).map((d) => d.id)).toEqual(["z", "a", "m"]);
    expect(orderDecks(decks, []).map((d) => d.id)).toEqual(["a", "m", "z"]);
  });
  it("maps decks to the OTHER seats using them", () => {
    const seats = [
      { seatId: "1", name: "You", savedDeckId: "a" },
      { seatId: "2", name: "Malik", savedDeckId: "a" },
      { seatId: "3", name: "Sable", savedDeckId: "" }
    ];
    expect(usedByMap(seats, "1")).toEqual({ a: ["Malik"] });
    expect(usedByMap(seats, "3")).toEqual({ a: ["You", "Malik"] });
  });
  it("random pick: undefined for an empty library, avoids the current and used decks when it can", () => {
    expect(pickRandomDeck([])).toBeUndefined();
    for (const rng of [() => 0, () => 0.5, () => 0.999]) expect(pickRandomDeck(decks, { currentId: "a", usedIds: ["m"] }, rng)?.id).toBe("z");
    expect(pickRandomDeck(decks, { currentId: "a", usedIds: ["m", "z"] }, () => 0)?.id).toBe("m"); // everything else used: any other deck
    expect(pickRandomDeck([decks[0]], { currentId: "a" })?.id).toBe("a"); // single deck: still picks it
  });
  it("recent list: newest first, deduped, capped; storage failures are swallowed", () => {
    expect(pushRecent(["a", "b", "c"], "c", 3)).toEqual(["c", "a", "b"]);
    expect(pushRecent(["a", "b", "c"], "d", 3)).toEqual(["d", "a", "b"]);
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveRecent(["x", "y"], storage);
    expect(loadRecent(storage)).toEqual(["x", "y"]);
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(loadRecent(broken)).toEqual([]);
    expect(() => saveRecent(["x"], broken)).not.toThrow();
    expect(loadRecent(undefined)).toEqual([]);
  });
});
