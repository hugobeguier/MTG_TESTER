"use client";
// The deck window (pop-up) of the setup page. Opened by a seat's "Decklist" button (view of that seat's deck: no list of decks, no edit buttons) and by
// "Create or edit decks" (host only: the "List of Decks" on the left, Create New / Save / Delete on top). Right of the list: the commander, a card preview
// that follows the hovered / focused card, and every card of the deck grouped by type with counts and art.
// Presentational: data and handlers arrive as props (state lives in useDeckWindow / the seat's built deck), so it renders the same for host and friend.
import { useState, type ReactNode } from "react";
import { groupDeckByType, type DeckViewCard, type DeckViewModel, type DeckWindowCapabilities } from "@/lib/deckView";

export interface DeckWindowEntry {
  id: string;
  label: string;
  commander: string;
  /** playable on the kernel engine (public/kernel-packs/index.json) */
  kernelReady?: boolean;
}

export interface DeckWindowProps {
  title: string;
  caps: DeckWindowCapabilities;
  entries?: DeckWindowEntry[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  /** The deck shown on the right (undefined while nothing is selected or it is loading). */
  view?: DeckViewModel;
  loading?: boolean;
  error?: string;
  /** Replaces the card groups while a deck is being created / its list edited (see DeckDraftForm). */
  draftPane?: ReactNode;
  saveEnabled?: boolean;
  deleteEnabled?: boolean;
  busy?: boolean;
  message?: string;
  onCreate?: () => void;
  onSave?: () => void;
  onDelete?: () => void;
  /** "Edit list" on the selected deck (host edit mode). */
  onEditList?: () => void;
  onClose: () => void;
}

export function KernelBadge({ ready }: { ready?: boolean }) {
  return ready ? (
    <span className="kernel-badge" title="Playable on the kernel engine">
      kernel
    </span>
  ) : null;
}

export function DeckCardTile({ card, onHover }: { card: DeckViewCard; onHover: (card: DeckViewCard | undefined) => void }) {
  return (
    <button type="button" className="deck-window-card" aria-label={`${card.count} ${card.name}`} title={card.name} onMouseEnter={() => onHover(card)} onMouseLeave={() => onHover(undefined)} onFocus={() => onHover(card)} onBlur={() => onHover(undefined)}>
      {card.art ? <img src={card.art} alt="" loading="lazy" draggable={false} /> : <span className="deck-window-card-name">{card.name}</span>}
      {card.count > 1 ? <span className="deck-window-card-count">{card.count}</span> : null}
    </button>
  );
}

export function DeckWindow(props: DeckWindowProps) {
  const { caps, entries = [], view } = props;
  const [hovered, setHovered] = useState<DeckViewCard | undefined>();
  const preview = hovered ?? undefined;
  const groups = view ? groupDeckByType(view.cards) : [];
  const total = (view?.cards.reduce((sum, card) => sum + card.count, 0) ?? 0) + (view?.commanderCard ? 1 : 0);

  return (
    <div className="deck-window-backdrop" onClick={props.onClose}>
      <div
        className="deck-window"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") props.onClose();
        }}
      >
        <header className="deck-window-top">
          <div>
            <p className="eyebrow">{caps.canBrowse ? "Decks" : "Decklist"}</p>
            <h2>{props.title}</h2>
          </div>
          <div className="deck-window-actions">
            {caps.canCreate ? (
              <button type="button" disabled={props.busy} onClick={props.onCreate}>
                Create New
              </button>
            ) : null}
            {caps.canSave ? (
              <button type="button" disabled={props.busy || !props.saveEnabled} onClick={props.onSave}>
                Save
              </button>
            ) : null}
            {caps.canDelete ? (
              <button type="button" disabled={props.busy || !props.deleteEnabled} onClick={props.onDelete}>
                Delete
              </button>
            ) : null}
            <button type="button" autoFocus onClick={props.onClose}>
              Close
            </button>
          </div>
        </header>
        {props.message ? <p className="deck-window-message">{props.message}</p> : null}
        <div className={`deck-window-body${caps.canBrowse ? " with-list" : ""}`}>
          {caps.canBrowse ? (
            <nav className="deck-window-list" aria-label="List of decks">
              <h3>List of Decks</h3>
              {entries.length === 0 ? <p className="deck-window-empty">No saved decks yet. Use Create New.</p> : null}
              <ul>
                {entries.map((entry) => (
                  <li key={entry.id}>
                    <button type="button" className={entry.id === props.selectedId ? "selected" : ""} aria-pressed={entry.id === props.selectedId} onClick={() => props.onSelect?.(entry.id)}>
                      <strong>{entry.label}</strong>
                      <span>
                        {entry.commander} <KernelBadge ready={entry.kernelReady} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
          <section className="deck-window-main" aria-label="Deck contents">
            {props.draftPane ? (
              props.draftPane
            ) : props.loading ? (
              <p className="deck-window-empty">Loading the deck...</p>
            ) : props.error ? (
              <p className="setup-errors">{props.error}</p>
            ) : !view ? (
              <p className="deck-window-empty">{caps.canBrowse ? "Select a deck in the list, or press Create New." : "This seat has no deck yet."}</p>
            ) : (
              <>
                <div className="deck-window-side">
                  <h3>Commander</h3>
                  {view.commanderCard ? <DeckCardTile card={view.commanderCard} onHover={setHovered} /> : <p className="deck-window-empty">{view.commander}</p>}
                  <div className="deck-window-preview" aria-live="polite">
                    {preview?.art ? <img src={preview.art} alt={preview.name} draggable={false} /> : <p>{preview ? preview.name : "Card will show here when it's hovered"}</p>}
                  </div>
                  <p className="deck-window-total">
                    {view.label}: {total} cards
                  </p>
                  {caps.canSave && props.onEditList ? (
                    <button type="button" disabled={props.busy} onClick={props.onEditList}>
                      Edit list
                    </button>
                  ) : null}
                </div>
                <div className="deck-window-groups">
                  {groups.map((group) => (
                    <section key={group.name} aria-label={`${group.name} ${group.count}`}>
                      <h3>
                        {group.name} {group.count}:
                      </h3>
                      <div className="deck-window-grid">
                        {group.cards.map((card) => (
                          <DeckCardTile key={card.name} card={card} onHover={setHovered} />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
