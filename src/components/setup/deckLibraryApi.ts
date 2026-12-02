// The setup page's calls to the deck API routes (app/api/decks/*): list, build/validate, save, delete. Kept in one place so the deck window, the draft
// form and the seat columns all use the same requests the old setup panel and /decks editor made.
import { deckViewFromDeck, type DeckViewModel } from "@/lib/deckView";
import type { CommanderDeck } from "@/lib/types";
import { formatDeckList, inferColors } from "@/components/DeckSetup";

export interface LibraryDeck {
  id: string;
  label: string;
  commander: string;
  deckList: string;
}

export interface DraftValidation {
  legal: boolean;
  errors: string[];
  warnings: string[];
  cardCount: number;
  commander: string;
}

/** Fired after a save / delete so useDeckLibrary (owner of the seat dropdown list) refetches. */
export const DECK_LIBRARY_CHANGED_EVENT = "mtg-deck-library-changed";
export function announceLibraryChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(DECK_LIBRARY_CHANGED_EVENT));
}

export async function fetchLibrary(): Promise<LibraryDeck[]> {
  const response = await fetch("/api/decks/library");
  return response.ok ? ((await response.json()) as LibraryDeck[]) : [];
}

interface BuildResult {
  source: string;
  message: string;
  deck?: CommanderDeck;
}

async function postBuild(body: unknown, signal?: AbortSignal): Promise<BuildResult> {
  const response = await fetch("/api/decks/build", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  const result = (await response.json().catch(() => ({}))) as Partial<BuildResult>;
  return { source: result.source ?? "error", message: result.message ?? `HTTP ${response.status}`, deck: result.deck };
}

/** A saved deck as the window shows it: the pasted-list build (catalog-enriched, no AI involved) turned into a view model. */
export async function fetchDeckView(deck: LibraryDeck): Promise<DeckViewModel> {
  const result = await postBuild({ agentName: "Deck window", commander: deck.commander || "Unknown", deckList: deck.deckList });
  if (!result.deck) throw new Error(result.message);
  return deckViewFromDeck(result.deck, deck.label);
}

const validationOf = (deck: CommanderDeck): DraftValidation => ({ ...deck.validation, commander: deck.commander });

/** Validate a pasted list (the old "Validate Deck" button). */
export async function validateDraft(commander: string, deckList: string): Promise<{ validation?: DraftValidation; message: string }> {
  const result = await postBuild({ agentName: "Deck editor", commander: commander || "Unknown", deckList });
  return { validation: result.deck ? validationOf(result.deck) : undefined, message: result.deck?.validation.legal ? "Deck is legal." : result.message };
}

/** Ask the AI to build a deck for a commander (the old "Build AI Deck" button). Returns the list text so the draft can show and edit it. */
export interface AiDraftResult {
  deckList?: string;
  validation?: DraftValidation;
  message: string;
  /** Set when the deck did not come from the AI (the server's no-AI fallback): shown as a note, not an error. */
  note?: string;
  source: string;
}

export async function buildAiDraft(builderName: string, commander: string, signal?: AbortSignal): Promise<AiDraftResult> {
  const result = await postBuild({ agentName: builderName, commander, colors: inferColors(commander) }, signal);
  if (!result.deck) return { source: result.source, message: result.message };
  const legal = result.deck.validation.legal;
  const errorText = result.deck.validation.errors[0] ?? result.message;
  const base = { source: result.source, deckList: formatDeckList(result.deck), validation: validationOf(result.deck) };
  if (result.source === "fallback") return { ...base, note: result.message, message: legal ? "Built without AI. The deck is legal." : errorText };
  if (result.source === "ollama-invalid") return { ...base, message: `The AI's deck needed fixes (${errorText}). It is in the list below so you can edit it.` };
  return { ...base, message: legal ? "The AI built a legal deck." : errorText };
}

export async function saveDeck(input: { id?: string; name: string; deckList: string }): Promise<{ id?: string; error?: string }> {
  const response = await fetch("/api/decks/library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  const result = (await response.json().catch(() => ({}))) as { id?: string; error?: string };
  if (response.ok && result.id) announceLibraryChanged();
  return response.ok && result.id ? { id: result.id } : { error: result.error ?? "Save failed." };
}

export async function deleteDeck(id: string): Promise<void> {
  await fetch(`/api/decks/library?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  announceLibraryChanged();
}

export async function searchCards(query: string): Promise<{ name: string; typeLine: string; manaCost?: string }[]> {
  const response = await fetch(`/api/cards/search?q=${encodeURIComponent(query)}`);
  return response.ok ? ((await response.json()) as { name: string; typeLine: string; manaCost?: string }[]) : [];
}

/** Add one copy of a card to a deck list text (increments an existing "N Name" line). */
export function addCardToList(text: string, cardName: string): string {
  const lines = text.replace(/\s+$/, "").split("\n");
  const escaped = cardName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matcher = new RegExp(`^(\\d+)\\s+${escaped}\\s*$`, "i");
  const existing = lines.findIndex((line) => matcher.test(line.trim()));
  if (existing >= 0) lines[existing] = lines[existing].replace(/^\s*(\d+)/, (_, count: string) => String(Number(count) + 1));
  else lines.push(`1 ${cardName}`);
  return `${lines.join("\n")}\n`;
}
