"use client";
// The four seat columns of the setup page ("PAGE 1: DECK BUILDING"): per seat the commander art of the chosen deck and a "Decklist" button that opens the
// read-only deck window of that seat's deck. For the host the art is also the button that opens the deck picker ("+ Choose deck" while the seat has none,
// plus a small "Change deck" button). The host's screen and a friend's screen render this same component from the same kind of model
// (setup/seatColumnModels.ts); only `role` differs: a friend gets the picker on THEIR OWN seat only (art comes from the host's lobby message), never on
// other seats, and can take / leave an open seat.
import { useEffect, useState } from "react";
import { deckWindowCapabilities, seatColumnCapabilities, type DeckWindowRole } from "@/lib/deckView";
import { DeckPicker } from "./DeckPicker";
import { loadRecent, pushRecent, saveRecent } from "./deckPickerModel";
import { DeckWindow, KernelBadge } from "./DeckWindow";
import type { SeatColumnModel } from "./seatColumnModels";

const hasDeck = (seat: SeatColumnModel) => Boolean(seat.art || seat.commander || seat.deckLabel);

export interface SeatColumnsProps {
  role: DeckWindowRole;
  seats: SeatColumnModel[];
  /** the host's saved decks for the dropdown */
  library?: { id: string; label: string; commander: string; art?: string }[];
  /** kernel badge on the picker tiles */
  kernelReady?: (deck: { label: string; commander: string }) => boolean;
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
  const capsOf = (seat: SeatColumnModel) => seatColumnCapabilities(props.role, Boolean(seat.you));
  const [pickerSeatId, setPickerSeatId] = useState<string | undefined>();
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setRecent(loadRecent()), []); // after mount, so server and first client render agree
  const openSeat = props.seats.find((seat) => seat.seatId === openSeatId);
  const pickerSeat = props.seats.find((seat) => seat.seatId === pickerSeatId);
  const library = props.library ?? [];

  return (
    <>
      <div className="seat-columns">
        {props.seats.map((seat) => {
          const caps = capsOf(seat);
          return (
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
                <p className="seat-deck-name">{seat.deckLabel ? (props.role === "host" && !seat.savedDeckId ? `${seat.deckLabel} (custom list)` : seat.deckLabel) : "No deck yet"}</p>
                {caps.canChooseDeck ? (
                  <button type="button" className={`seat-art seat-art-button${hasDeck(seat) ? "" : " choose"}`} aria-label={hasDeck(seat) ? `Change deck of ${seat.name} (commander: ${seat.commander ?? seat.deckLabel})` : `Choose a deck for ${seat.name}`} onClick={() => setPickerSeatId(seat.seatId)}>
                    {!hasDeck(seat) ? <span className="seat-art-choose">+ Choose deck</span> : seat.art ? <img src={seat.art} alt={seat.commander ?? ""} draggable={false} /> : <span>{seat.commander ?? seat.deckLabel}</span>}
                  </button>
                ) : (
                  <div className="seat-art" aria-label={seat.commander ? `Commander art: ${seat.commander}` : "No commander chosen"}>
                    {seat.art ? <img src={seat.art} alt={seat.commander ?? ""} draggable={false} /> : <span>{seat.commander ?? "No deck yet"}</span>}
                  </div>
                )}
                <p className="seat-commander">
                  {seat.commander ?? ""} <KernelBadge ready={seat.kernelReady} />
                </p>
                <div className="seat-buttons">
                  {caps.canChooseDeck && hasDeck(seat) ? (
                    <button type="button" className="seat-change-button" onClick={() => setPickerSeatId(seat.seatId)}>
                      Change deck
                    </button>
                  ) : null}
                  <button type="button" className="seat-decklist-button" disabled={!seat.deckView} onClick={() => setOpenSeatId(seat.seatId)}>
                    Decklist
                  </button>
                </div>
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
          );
        })}
      </div>
      {pickerSeat && capsOf(pickerSeat).canChooseDeck ? (
        <DeckPicker
          title={`${pickerSeat.name}: choose a deck`}
          seatId={pickerSeat.seatId}
          library={library}
          seats={props.seats}
          selectedId={pickerSeat.savedDeckId || undefined}
          recentIds={recent}
          kernelReady={props.kernelReady}
          loadArt={props.role === "host"}
          onPick={(deckId) => {
            const next = pushRecent(recent, deckId);
            setRecent(next);
            saveRecent(next);
            setPickerSeatId(undefined);
            props.onChooseDeck?.(pickerSeat.seatId, deckId);
          }}
          onClose={() => setPickerSeatId(undefined)}
        />
      ) : null}
      {openSeat?.deckView ? <DeckWindow title={`${openSeat.name}: ${openSeat.deckView.label}`} caps={deckWindowCapabilities(props.role, "view")} view={openSeat.deckView} onClose={() => setOpenSeatId(undefined)} /> : null}
    </>
  );
}
