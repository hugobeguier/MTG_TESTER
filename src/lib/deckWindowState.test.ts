import { describe, expect, it } from "vitest";
import { NEW_DECK_TEMPLATE, canDeleteSelection, canSaveDraft, deckWindowReducer, draftCommander, draftNeedsConfirm, initialDeckWindowState, setCommanderLine } from "./deckWindowState";

describe("deck window state", () => {
  it("selects a deck and drops an open draft", () => {
    let s = deckWindowReducer(initialDeckWindowState(), { type: "create" });
    expect(s.draft).toMatchObject({ name: "", text: NEW_DECK_TEMPLATE, dirty: false });
    expect(s.selectedId).toBeUndefined();
    s = deckWindowReducer(s, { type: "select", id: "decks/a.txt" });
    expect(s).toEqual({ selectedId: "decks/a.txt" });
  });
  it("editing the selected deck's list marks the draft dirty only after a change", () => {
    let s = deckWindowReducer({ selectedId: "decks/a.txt" }, { type: "edit", id: "decks/a.txt", name: "A", text: "Commander: A\n1 X" });
    expect(draftNeedsConfirm(s)).toBe(false);
    expect(canSaveDraft(s.draft)).toBe(false); // existing deck, nothing changed
    s = deckWindowReducer(s, { type: "change", patch: { text: "Commander: A\n1 X\n1 Y" } });
    expect(draftNeedsConfirm(s)).toBe(true);
    expect(canSaveDraft(s.draft)).toBe(true);
    expect(deckWindowReducer(s, { type: "cancel" })).toEqual({ selectedId: "decks/a.txt" });
    expect(deckWindowReducer(s, { type: "saved", id: "decks/b.txt" })).toEqual({ selectedId: "decks/b.txt" });
  });
  it("a new deck needs a name and at least one card", () => {
    let s = deckWindowReducer(initialDeckWindowState(), { type: "create" });
    expect(canSaveDraft(s.draft)).toBe(false);
    s = deckWindowReducer(s, { type: "change", patch: { name: "My Deck" } });
    expect(canSaveDraft(s.draft)).toBe(true); // template has 2 cards
    s = deckWindowReducer(s, { type: "change", patch: { text: "Commander: X\n" } });
    expect(canSaveDraft(s.draft)).toBe(false);
  });
  it("change without a draft is a no-op; delete applies to a selection", () => {
    const s = initialDeckWindowState("decks/a.txt");
    expect(deckWindowReducer(s, { type: "change", patch: { name: "x" } })).toBe(s);
    expect(canDeleteSelection(s)).toBe(true);
    expect(canDeleteSelection(deckWindowReducer(s, { type: "deleted" }))).toBe(false);
  });
  it("reads and writes the Commander line", () => {
    expect(draftCommander({ text: "Commander: Atraxa\n1 Sol Ring" })).toBe("Atraxa");
    expect(setCommanderLine("Commander: \n1 Sol Ring\n", "Meren")).toBe("Commander: Meren\n1 Sol Ring\n");
    expect(setCommanderLine("1 Sol Ring", "Meren")).toBe("Commander: Meren\n1 Sol Ring");
  });
});
