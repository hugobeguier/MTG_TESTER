"use client";
// The deck window's creation / list-editing pane (host only): deck name, commander, card search, the pasted deck list, "Validate" and "Build AI deck".
// Validation errors and warnings are shown ONLY here (the seat columns no longer show them). Saving is the window's Save button.
import type { DeckDraft } from "@/lib/deckWindowState";
import { draftCommander } from "@/lib/deckWindowState";
import type { DraftValidation } from "./deckLibraryApi";

export interface DeckDraftFormProps {
  draft: DeckDraft;
  busy?: boolean;
  validation?: DraftValidation;
  query: string;
  hits: { name: string; typeLine: string; manaCost?: string }[];
  onName: (name: string) => void;
  onText: (text: string) => void;
  onCommander: (commander: string) => void;
  onQuery: (query: string) => void;
  onAddCard: (name: string) => void;
  onValidate: () => void;
  onBuildAi: () => void;
  onCancel: () => void;
  /** Set while "Build AI deck" is running (seconds since it started). */
  buildElapsedSeconds?: number;
  /** Informational note about the built deck, e.g. the no-AI fallback explanation (not an error). */
  buildNote?: string;
  onCancelBuild?: () => void;
}

export function buildingText(elapsedSeconds: number): string {
  return `Building with the AI... this can take a few minutes. ${elapsedSeconds}s elapsed.`;
}

export function DeckDraftForm(props: DeckDraftFormProps) {
  const { draft, validation } = props;
  return (
    <div className="deck-draft-form">
      <h3>{draft.originalId ? `Editing ${draft.originalId}` : "New deck"}</h3>
      <label>
        Deck name {draft.originalId ? <em>(change it and Save to rename the file)</em> : <em>(saved to decks/custom/)</em>}
        <input value={draft.name} onChange={(event) => props.onName(event.target.value)} placeholder="My Deck" />
      </label>
      <label>
        Commander
        <input value={draftCommander(draft)} onChange={(event) => props.onCommander(event.target.value)} placeholder="Meren of Clan Nel Toth" />
      </label>
      <label className="deck-draft-search">
        Add a card
        <input value={props.query} onChange={(event) => props.onQuery(event.target.value)} placeholder="Search card name..." />
        {props.hits.length > 0 ? (
          <ul>
            {props.hits.map((hit) => (
              <li key={hit.name}>
                <button type="button" onClick={() => props.onAddCard(hit.name)}>
                  <strong>{hit.name}</strong> <span>{[hit.manaCost, hit.typeLine].filter(Boolean).join(" ")}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </label>
      <label>
        Deck list <em>(first line &quot;Commander: Name&quot;, then &quot;1 Card Name&quot; per line)</em>
        <textarea className="decklist-input deck-draft-text" value={draft.text} onChange={(event) => props.onText(event.target.value)} spellCheck={false} />
      </label>
      <div className="deck-window-actions">
        <button type="button" disabled={props.busy} onClick={props.onValidate}>
          Validate
        </button>
        <button type="button" disabled={props.busy} onClick={props.onBuildAi}>
          {props.buildElapsedSeconds !== undefined ? "Building..." : "Build AI deck"}
        </button>
        {props.buildElapsedSeconds !== undefined ? (
          <button type="button" onClick={props.onCancelBuild}>
            Cancel build
          </button>
        ) : null}
        <button type="button" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
      {props.buildElapsedSeconds !== undefined ? (
        <p className="deck-draft-building" role="status">
          {buildingText(props.buildElapsedSeconds)}
        </p>
      ) : null}
      {props.buildNote ? (
        <p className="deck-draft-note" role="note">
          {props.buildNote}
        </p>
      ) : null}
      {validation ? (
        <div className={`deck-draft-validation ${validation.legal ? "ok" : "bad"}`} aria-label="Deck validation">
          <p>
            {validation.commander}: {validation.cardCount} cards, {validation.legal ? "legal" : "needs fixes"}
          </p>
          {validation.errors.length > 0 ? (
            <ul className="setup-errors" aria-label="Deck validation errors">
              {validation.errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          ) : null}
          {validation.warnings.length > 0 ? (
            <ul className="deck-draft-warnings" aria-label="Deck validation warnings">
              {validation.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
