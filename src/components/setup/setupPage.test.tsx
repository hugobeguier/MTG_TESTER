import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { deckWindowCapabilities } from "@/lib/deckView";
import type { LobbyMessage } from "@/lib/multiplayer/lobby";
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
  it("the host sees the Load saved deck dropdown on every playing seat", () => {
    const seats = seatColumnsFromLobby(lobby).filter((s) => !s.open);
    const html = renderToStaticMarkup(<SeatColumns role="host" seats={seats} library={library} />);
    expect((html.match(/Load saved deck/g) ?? []).length).toBe(3);
    expect(html).toContain("Aminatou");
    expect(html).not.toContain("Take this seat");
  });
});
