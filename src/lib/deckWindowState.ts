// State machine of the setup page's deck window (components/setup/DeckWindow*.tsx): which saved deck is selected in the "List of Decks" and whether the
// right-hand side shows that deck's cards (browsing) or a draft being written (creating a new deck / editing the list of the selected one).
// Pure: the React hook only wires this reducer to fetch calls.
import { commanderFromDeckList } from "@/lib/deckText";

export const NEW_DECK_TEMPLATE = "Commander: \n1 Sol Ring\n1 Arcane Signet\n";

export interface DeckDraft {
  /** The saved deck being edited (its file id); undefined for a brand new deck. */
  originalId?: string;
  name: string;
  /** Free text of the deck list ("Commander: X" line, then "1 Card" lines). */
  text: string;
  dirty: boolean;
}

export interface DeckWindowState {
  selectedId?: string;
  /** undefined = browsing the selected deck's cards. */
  draft?: DeckDraft;
}

export type DeckWindowAction =
  | { type: "select"; id: string | undefined }
  | { type: "create" }
  | { type: "edit"; id: string; name: string; text: string }
  | { type: "change"; patch: Partial<Pick<DeckDraft, "name" | "text">> }
  | { type: "saved"; id: string }
  | { type: "deleted" }
  | { type: "cancel" };

export const initialDeckWindowState = (selectedId?: string): DeckWindowState => ({ selectedId });

export function deckWindowReducer(state: DeckWindowState, action: DeckWindowAction): DeckWindowState {
  switch (action.type) {
    case "select":
      // Selecting another deck while a draft is open drops the draft: the caller asks the user to confirm first (see draftNeedsConfirm).
      return { selectedId: action.id };
    case "create":
      return { selectedId: undefined, draft: { name: "", text: NEW_DECK_TEMPLATE, dirty: false } };
    case "edit":
      return { selectedId: action.id, draft: { originalId: action.id, name: action.name, text: action.text, dirty: false } };
    case "change":
      return state.draft ? { ...state, draft: { ...state.draft, ...action.patch, dirty: true } } : state;
    case "saved":
      return { selectedId: action.id };
    case "deleted":
      return { selectedId: undefined };
    case "cancel":
      return { selectedId: state.selectedId };
  }
}

/** True when leaving the current draft would lose typed changes. */
export const draftNeedsConfirm = (state: DeckWindowState): boolean => Boolean(state.draft?.dirty);

/** Save is possible with a name and a non-empty list; an existing deck must have been changed. */
export function canSaveDraft(draft: DeckDraft | undefined): boolean {
  if (!draft) return false;
  const body = draft.text.replace(/^\s*commander\s*:.*$/gim, "").trim();
  return draft.name.trim().length > 0 && body.length > 0 && (draft.originalId === undefined || draft.dirty);
}

/** The commander named in the draft text ("" when the Commander line is empty). */
export const draftCommander = (draft: Pick<DeckDraft, "text">): string => commanderFromDeckList(draft.text);

/** Writes the commander into the list's "Commander:" line (adds the line on top when there is none). */
export function setCommanderLine(text: string, commander: string): string {
  const line = `Commander: ${commander}`;
  return /^\s*commander\s*:.*$/im.test(text) ? text.replace(/^\s*commander\s*:.*$/im, line) : `${line}\n${text}`;
}

/** Delete applies to a saved deck that is selected (or being edited), never to a draft that was never saved. */
export const canDeleteSelection = (state: DeckWindowState): boolean => state.selectedId !== undefined;
