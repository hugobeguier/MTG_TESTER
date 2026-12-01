import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { deckWindowCapabilities } from "@/lib/deckView";
import type { LobbyMessage } from "@/lib/multiplayer/lobby";
import { DeckPicker } from "./DeckPicker";
import { DeckWindow } from "./DeckWindow";
import { SeatColumns } from "./SeatColumns";
import { seatColumnsFromLobby } from "./seatColumnModels";

const view = {
  label: "Meren deck",
  commander: "Meren",
  commanderCard: { name: "Meren", count: 1, typeLine: "Legendary Creature", art: "https://img.example/meren.jpg" },
  cards: [{ name: "Forest", count: 30, typeLine: "Basic Land", art: "https://img.example/forest.jpg" }, { name: "Sol Ring", count: 1, typeLine: "Artifact" }]
};
const noop = () => {};

describe("DeckWindow markup", () => {
  it("host edit mode shows the list of decks and Create New / Save / Delete", () => {
    const html = renderToStaticMarkup(<DeckWindow title="Create or edit decks" caps={deckWindowCapabilities("host", "edit")} entries={[{ id: "decks/a.txt", label: "Aminatou", commander: "Aminatou", kernelReady: true }]} selectedId="decks/a.txt" view={view} onClose={noop} />);
    expect(html).toContain("Create New");
    expect(html).toContain(">Save<");
    expect(html).toContain(">Delete<");
    expect(html).toContain("List of Decks");
    expect(html).toContain("Aminatou");
    expect(html).toContain("kernel");
  });
  it("guest / view mode shows the deck grouped by type but no edit controls and no deck list", () => {
    const html = renderToStaticMarkup(<DeckWindow title="Veyra" caps={deckWindowCapabilities("guest", "view")} view={view} onClose={noop} />);
    for (const hidden of ["Create New", ">Save<", ">Delete<", "List of Decks", "Edit list"]) expect(html).not.toContain(hidden);
    expect(html).toContain("Lands 30:");
    expect(html).toContain("Artifacts 1:");
    expect(html).toContain("Commander");
    expect(html).toContain("Card will show here when it&#x27;s hovered");
  });
  it("host viewing a seat's deck (view mode) has no edit buttons either", () => {
    const html = renderToStaticMarkup(<DeckWindow title="Seat" caps={deckWindowCapabilities("host", "view")} view={view} onClose={noop} />);
    expect(html).not.toContain("Create New");
  });
});

describe("SeatColumns markup", () => {
  const lobby: Pick<LobbyMessage, "seats"> = {
    seats: [
      { seatId: "a", label: "You", kind: "host", you: false, deckView: view },
      { seatId: "b", label: "Veyra", kind: "agent", you: false, deckView: view },
      { seatId: "c", label: "Malik", kind: "open", you: false },
      { seatId: "d", label: "Sable", kind: "friend", takenBy: "Pat", connected: true, you: true, deck: { status: "ready", errors: [], warnings: [] }, deckView: view }
    ]
  };
  const library = [{ id: "decks/a.txt", label: "Aminatou", commander: "Aminatou" }];

  it("a friend sees the same columns with commander art and Decklist buttons, but no deck dropdown", () => {
    const html = renderToStaticMarkup(<SeatColumns role="guest" seats={seatColumnsFromLobby(lobby)} hasSeat />);
    expect(html).toContain("https://img.example/meren.jpg");
    expect((html.match(/Decklist<\/button>/g) ?? []).length).toBe(3);
    expect(html).not.toContain("Load saved deck");
    expect(html).toContain("Move here");
    expect(html).toContain("Leave seat");
  });
  it("the host sees the art-picker button and Change deck on every seat with a deck, and no dropdown", () => {
    const seats = seatColumnsFromLobby(lobby).filter((s) => !s.open);
    const html = renderToStaticMarkup(<SeatColumns role="host" seats={seats} library={library} />);
    expect(html).not.toContain("Load saved deck");
    expect(html).not.toContain("<select");
    expect((html.match(/Change deck<\/button>/g) ?? []).length).toBe(3);
    expect(html).not.toContain("Take this seat");
  });
  it("a friend gets the picker button only on their OWN seat, with art from the host's list; no library editing", () => {
    const hostDecks = [{ id: "decks/a.txt", label: "Aminatou", commander: "Aminatou", art: "https://img.example/aminatou.jpg" }];
    const own = seatColumnsFromLobby(lobby).map((s) => (s.you ? { ...s, savedDeckId: "decks/a.txt" } : s));
    const html = renderToStaticMarkup(<SeatColumns role="guest" seats={own} library={hostDecks} hasSeat />);
    expect((html.match(/Change deck<\/button>/g) ?? []).length).toBe(1);
    expect(html).toContain("Change deck of Sable");
    expect(html).not.toContain("Change deck of Veyra");
    expect(html).not.toContain("Change deck of You");
    for (const hidden of ["Create New", "Create or edit decks", "Edit list", ">Delete<", ">Save<"]) expect(html).not.toContain(hidden);
    // a friend with a seat but no deck yet sees "+ Choose deck" on that seat only
    const bare = seatColumnsFromLobby({ seats: [{ seatId: "d", label: "Sable", kind: "friend", takenBy: "Pat", connected: true, you: true }, { seatId: "e", label: "Other", kind: "friend", takenBy: "Q", connected: true, you: false }] });
    const bareHtml = renderToStaticMarkup(<SeatColumns role="guest" seats={bare} library={hostDecks} hasSeat />);
    expect((bareHtml.match(/\+ Choose deck/g) ?? []).length).toBe(1);
    expect(bareHtml).toContain("Choose a deck for Sable");
  });
  it("a host seat without a deck shows the + Choose deck tile; a friend never sees picker controls on seats that are not theirs", () => {
    const bare = [{ seatId: "x", name: "Veyra", roleLabel: "Agent seat", tone: "empty" as const, statusLabel: "No deck", savedDeckId: "", empty: false }];
    const host = renderToStaticMarkup(<SeatColumns role="host" seats={bare} library={library} />);
    expect(host).toContain("+ Choose deck");
    expect(host).not.toContain("<select");
    expect(host).not.toContain("Change deck<");
    const guest = renderToStaticMarkup(<SeatColumns role="guest" seats={bare} />);
    for (const hidden of ["Choose deck", "Change deck", "Random", "<select"]) expect(guest).not.toContain(hidden);
  });
});

describe("DeckPicker markup", () => {
  const decks = [
    { id: "decks/a.txt", label: "Aminatou", commander: "Aminatou, the Fateshifter" },
    { id: "decks/m.txt", label: "Meren deck", commander: "Meren of Clan Nel Toth" }
  ];
  const seats = [
    { seatId: "s1", name: "You", savedDeckId: "decks/a.txt" },
    { seatId: "s2", name: "Malik", savedDeckId: "decks/m.txt" }
  ];
  it("renders the search box, Random, a tile per deck with name and kernel badge, used-by and current marks", () => {
    const html = renderToStaticMarkup(<DeckPicker title="You: choose a deck" seatId="s1" library={decks} seats={seats} selectedId="decks/a.txt" recentIds={["decks/m.txt"]} kernelReady={(deck) => deck.label === "Aminatou"} loadArt={false} onPick={noop} onClose={noop} />);
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('type="search"');
    expect(html).toContain(">Random<");
    expect(html).toContain("Aminatou</strong>");
    expect(html).toContain("Meren deck</strong>");
    expect(html).toContain("kernel");
    expect(html).toContain("Used by Malik");
    expect(html).toContain("current");
    expect(html.indexOf("Meren deck")).toBeLessThan(html.indexOf("Aminatou</strong>")); // recently used first
  });
  it("uses the art URLs the host sent (a friend cannot call /api/cards/art)", () => {
    const withArt = [{ ...decks[0], art: "https://img.example/aminatou.jpg" }, decks[1]];
    const html = renderToStaticMarkup(<DeckPicker title="t" seatId="s1" library={withArt} seats={seats} loadArt={false} onPick={noop} onClose={noop} />);
    expect(html).toContain("https://img.example/aminatou.jpg");
  });
});
