"use client";
// The commander-art deck picker of a host seat: a modal (same backdrop as the deck window) with a search box, a "Random" button and a grid of tiles, one per
// saved deck (commander art, deck name, kernel badge). Clicking a tile calls onPick(deckId) - the seat column wires that to the same assignment path the old
// "Load saved deck" dropdown used. Decks other seats already use are labelled but stay selectable; recently used decks come first.
import { useMemo, useState, type KeyboardEvent } from "react";
import { KernelBadge } from "./DeckWindow";
import { filterDecks, orderDecks, pickRandomDeck, usedByMap, type PickerDeck } from "./deckPickerModel";
import { useCommanderArt } from "./useCommanderArt";

export interface DeckPickerProps {
  /** "Veyra: choose a deck" */
  title: string;
  seatId: string;
  library: PickerDeck[];
  /** every seat's current saved deck, to label decks other seats use */
  seats: { seatId: string; name: string; savedDeckId: string }[];
  selectedId?: string;
  recentIds?: string[];
  kernelReady?: (deck: { label: string; commander: string }) => boolean;
  /** art lookups can be turned off (tests / SSR) */
  loadArt?: boolean;
  onPick: (deckId: string) => void;
  onClose: () => void;
}

export function DeckPicker(props: DeckPickerProps) {
  const [query, setQuery] = useState("");
  const usedBy = useMemo(() => usedByMap(props.seats, props.seatId), [props.seats, props.seatId]);
  const ordered = useMemo(() => orderDecks(props.library, props.recentIds ?? []), [props.library, props.recentIds]);
  const shown = filterDecks(ordered, query);
  const art = useCommanderArt(shown.map((deck) => deck.commander), props.loadArt !== false);
  const recentSet = new Set((props.recentIds ?? []).filter((id) => props.library.some((deck) => deck.id === id)));

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") return props.onClose();
    if (event.key !== "Tab") return;
    // focus trap: Tab / Shift+Tab cycle inside the dialog
    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), input"));
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function random() {
    const deck = pickRandomDeck(props.library, { currentId: props.selectedId, usedIds: Object.keys(usedBy) });
    if (deck) props.onPick(deck.id);
  }

  return (
    <div className="deck-window-backdrop" onClick={props.onClose}>
      <div className="deck-window deck-picker" role="dialog" aria-modal="true" aria-label={props.title} onClick={(event) => event.stopPropagation()} onKeyDown={onKeyDown}>
        <header className="deck-window-top">
          <div>
            <p className="eyebrow">Saved decks</p>
            <h2>{props.title}</h2>
          </div>
          <div className="deck-window-actions">
            <input type="search" className="deck-picker-search" aria-label="Search decks" placeholder="Search by deck or commander" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} />
            <button type="button" disabled={props.library.length === 0} onClick={random}>
              Random
            </button>
            <button type="button" onClick={props.onClose}>
              Close
            </button>
          </div>
        </header>
        {props.library.length === 0 ? <p className="deck-window-empty">No saved decks found. Use Create or edit decks.</p> : null}
        {props.library.length > 0 && shown.length === 0 ? <p className="deck-window-empty">No deck matches &quot;{query}&quot;.</p> : null}
        <ul className="deck-picker-grid">
          {shown.map((deck) => {
            const others = usedBy[deck.id];
            const selected = deck.id === props.selectedId;
            const image = deck.art ?? art[deck.commander];
            return (
              <li key={deck.id}>
                <button type="button" className={`deck-picker-tile${selected ? " selected" : ""}`} aria-pressed={selected} title={`${deck.label} - ${deck.commander}`} onClick={() => props.onPick(deck.id)}>
                  <span className="deck-picker-art">{image ? <img src={image} alt="" loading="lazy" draggable={false} /> : <span>{deck.commander || deck.label}</span>}</span>
                  <strong>{deck.label}</strong>
                  <span className="deck-picker-meta">
                    <KernelBadge ready={props.kernelReady?.(deck)} />
                    {recentSet.has(deck.id) ? <span className="deck-picker-tag">recent</span> : null}
                    {selected ? <span className="deck-picker-tag current">current</span> : null}
                  </span>
                  {others ? <span className="deck-picker-used">Used by {others.join(", ")}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
