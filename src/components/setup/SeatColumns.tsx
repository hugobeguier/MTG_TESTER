"use client";
// The four seat columns of the setup page ("PAGE 1: DECK BUILDING"): per seat a "Load saved deck" dropdown (host only), the commander art of the chosen
// deck and a "Decklist" button that opens the read-only deck window of that seat's deck. The host's screen and a friend's screen render this same
// component from the same kind of model (setup/seatColumnModels.ts); only `role` differs: a friend gets no dropdown (decks cannot be changed) but can still
// take / leave an open seat.
import { useState } from "react";
import { deckWindowCapabilities, seatColumnCapabilities, type DeckWindowRole } from "@/lib/deckView";
import { DeckWindow, KernelBadge } from "./DeckWindow";
import type { SeatColumnModel } from "./seatColumnModels";

export interface SeatColumnsProps {
  role: DeckWindowRole;
  seats: SeatColumnModel[];
  /** the host's saved decks for the dropdown */
  library?: { id: string; label: string; commander: string }[];
  onChooseDeck?: (seatId: string, deckId: string) => void;
  onSeatRole?: (seatId: string, role: string) => void;
  /** friend page: take / leave an open seat */
  onTakeSeat?: (seatId: string) => void;
  onLeaveSeat?: () => void;
  /** a friend already holds a seat (the button then says "Move here") */
  hasSeat?: boolean;
  busy?: boolean;
}

export function SeatColumns(props: SeatColumnsProps) {
  const [openSeatId, setOpenSeatId] = useState<string | undefined>();
  const caps = seatColumnCapabilities(props.role);
  const openSeat = props.seats.find((seat) => seat.seatId === openSeatId);
  const library = props.library ?? [];

  return (
    <>
      <div className="seat-columns">
        {props.seats.map((seat) => (
          <article key={seat.seatId} className={`seat-column ${seat.tone}${seat.you ? " mine" : ""}`} data-testid={`seat-column-${seat.seatId}`}>
            <header>
              <div>
                <p className="eyebrow">{seat.roleLabel}</p>
                <h3>{seat.name}</h3>
              </div>
              <strong>{seat.statusLabel}</strong>
            </header>
            {props.onSeatRole && seat.seatRole ? (
              <label>
                Seat played by
                <select value={seat.seatRole} onChange={(event) => props.onSeatRole?.(seat.seatId, event.target.value)}>
                  <option value="empty">Empty (no player)</option>
                  <option value="agent">AI agent</option>
                  <option value="remote">Open for a friend</option>
                </select>
              </label>
            ) : null}
            {seat.note ? <p className="seat-column-note">{seat.note}</p> : null}
            {seat.empty || (seat.open && !seat.deckView) ? (
              <div className="seat-art placeholder">{seat.open ? "Open for a friend" : "Nobody plays this seat"}</div>
            ) : (
              <>
                {caps.canChooseDeck ? (
                  <label>
                    Load saved deck
                    <select value={seat.savedDeckId} onChange={(event) => event.target.value && props.onChooseDeck?.(seat.seatId, event.target.value)}>
                      <option value="">{library.length === 0 ? "No saved decks found" : seat.deckLabel && !seat.savedDeckId ? `${seat.deckLabel} (custom list)` : "Choose a deck..."}</option>
                      {library.map((deck) => (
                        <option key={deck.id} value={deck.id}>
                          {deck.label} — {deck.commander}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="seat-deck-name">{seat.deckLabel ?? "No deck yet"}</p>
                )}
                <div className="seat-art" aria-label={seat.commander ? `Commander art: ${seat.commander}` : "No commander chosen"}>
                  {seat.art ? <img src={seat.art} alt={seat.commander ?? ""} draggable={false} /> : <span>{seat.commander ?? "Choose a deck"}</span>}
                </div>
                <p className="seat-commander">
                  {seat.commander ?? ""} <KernelBadge ready={seat.kernelReady} />
                </p>
                <button type="button" className="seat-decklist-button" disabled={!seat.deckView} onClick={() => setOpenSeatId(seat.seatId)}>
                  Decklist
                </button>
              </>
            )}
            {props.role === "guest" && seat.open ? (
              <button type="button" disabled={props.busy} onClick={() => props.onTakeSeat?.(seat.seatId)}>
                {props.hasSeat ? "Move here" : "Take this seat"}
              </button>
            ) : null}
            {props.role === "guest" && seat.you ? (
              <button type="button" disabled={props.busy} onClick={() => props.onLeaveSeat?.()}>
                Leave seat
              </button>
            ) : null}
          </article>
        ))}
      </div>
      {openSeat?.deckView ? <DeckWindow title={`${openSeat.name}: ${openSeat.deckView.label}`} caps={deckWindowCapabilities(props.role, "view")} view={openSeat.deckView} onClose={() => setOpenSeatId(undefined)} /> : null}
    </>
  );
}
