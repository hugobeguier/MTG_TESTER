// Pure model behind the setup page's deck window and seat columns (components/setup/*): a deck as the player SEES it (commander + cards grouped by
// type with counts and art), plus the capability flags that decide what each viewer (host / friend, view / edit window) may do.
// No React and no I/O here so the same functions serve the host (from the built CommanderDeck) and a friend (from the lobby message).
import type { CardImageUris, CommanderDeck } from "@/lib/types";

/** One line of a deck as shown in the window: a card, how many copies, its type line and one art URL (null when the catalog has none). */
export interface DeckViewCard {
  name: string;
  count: number;
  typeLine?: string;
  art?: string;
}

export interface DeckViewModel {
  /** Deck name (file name for saved decks). */
  label: string;
  commander: string;
  /** The commander card (art, type line) when known. */
  commanderCard?: DeckViewCard;
  /** Every card EXCEPT the commander. */
  cards: DeckViewCard[];
}

export const DECK_GROUP_ORDER = ["Creatures", "Planeswalkers", "Artifacts", "Enchantments", "Instants", "Sorceries", "Battles", "Lands", "Other"] as const;
export type DeckGroupName = (typeof DECK_GROUP_ORDER)[number];

export interface DeckGroup {
  name: DeckGroupName;
  /** Total copies (the number printed in the heading, e.g. "Lands 32"). */
  count: number;
  cards: DeckViewCard[];
}

/** Which group a type line belongs to. A card with several types goes to the first that matches: Land, Creature, Planeswalker, Battle, Instant, Sorcery, Artifact, Enchantment. */
export function deckGroupOf(typeLine: string | undefined): DeckGroupName {
  const front = (typeLine ?? "").split("//")[0].toLowerCase();
  if (/\bland\b/.test(front)) return "Lands";
  if (/\bcreature\b/.test(front)) return "Creatures";
  if (/\bplaneswalker\b/.test(front)) return "Planeswalkers";
  if (/\bbattle\b/.test(front)) return "Battles";
  if (/\binstant\b/.test(front)) return "Instants";
  if (/\bsorcery\b/.test(front)) return "Sorceries";
  if (/\bartifact\b/.test(front)) return "Artifacts";
  if (/\benchantment\b/.test(front)) return "Enchantments";
  return "Other";
}

/** Groups cards by type (fixed heading order, empty groups dropped, cards sorted by name inside a group). Merges duplicate names. */
export function groupDeckByType(cards: DeckViewCard[]): DeckGroup[] {
  const buckets = new Map<DeckGroupName, Map<string, DeckViewCard>>();
  for (const card of cards) {
    const group = deckGroupOf(card.typeLine);
    const bucket = buckets.get(group) ?? new Map<string, DeckViewCard>();
    const existing = bucket.get(card.name);
    bucket.set(card.name, existing ? { ...existing, count: existing.count + card.count, art: existing.art ?? card.art } : { ...card });
    buckets.set(group, bucket);
  }
  return DECK_GROUP_ORDER.filter((name) => buckets.has(name)).map((name) => {
    const list = [...buckets.get(name)!.values()].sort((a, b) => a.name.localeCompare(b.name));
    return { name, count: list.reduce((sum, card) => sum + card.count, 0), cards: list };
  });
}

/** Total copies across a deck view, commander included. */
export const deckViewSize = (deck: Pick<DeckViewModel, "cards" | "commanderCard">): number => deck.cards.reduce((sum, card) => sum + card.count, 0) + (deck.commanderCard ? 1 : 0);

export function cardArt(source: { imageUris?: CardImageUris; faces?: { imageUris?: CardImageUris }[] } | undefined): string | undefined {
  return source?.imageUris?.normal ?? source?.imageUris?.large ?? source?.faces?.[0]?.imageUris?.normal ?? undefined;
}

/** The slice of a built deck this module reads (CommanderDeck satisfies it; the lobby builder passes the host's SeatConfig.deck). */
export type DeckSource = Pick<CommanderDeck, "commander" | "cards"> & Partial<Pick<CommanderDeck, "commanderCard" | "name">>;

/** A built (catalog-enriched) deck as a view model. The commander is taken out of the card list. */
export function deckViewFromDeck(deck: DeckSource, label?: string): DeckViewModel {
  const commanderEntry = deck.cards.find((card) => card.role === "commander");
  const commanderRecord = deck.commanderCard ?? commanderEntry?.card;
  const commanderName = commanderRecord?.name ?? commanderEntry?.name ?? deck.commander;
  return {
    label: label ?? deck.name ?? commanderName,
    commander: commanderName,
    commanderCard: { name: commanderName, count: 1, typeLine: commanderRecord?.typeLine, art: cardArt(commanderRecord) },
    cards: deck.cards.filter((card) => card.role !== "commander").map((card) => ({ name: card.name, count: card.count, typeLine: card.card?.typeLine, art: cardArt(card.card) }))
  };
}

// ---------- who may do what ----------

export type DeckWindowRole = "host" | "guest";
export type DeckWindowMode = "view" | "edit";

export interface DeckWindowCapabilities {
  /** the left-hand "List of Decks" is shown and decks can be selected in it */
  canBrowse: boolean;
  canCreate: boolean;
  canSave: boolean;
  canDelete: boolean;
}

/** The host may edit; a friend never changes, creates, saves or deletes decks. Viewing a seat's deck never needs edit rights. */
export function deckWindowCapabilities(role: DeckWindowRole, mode: DeckWindowMode): DeckWindowCapabilities {
  const edit = role === "host" && mode === "edit";
  return { canBrowse: edit, canCreate: edit, canSave: edit, canDelete: edit };
}

/** What a seat column lets the viewer do. The host picks the deck of any seat; a friend picks only the deck of the seat THEY hold (`ownSeat`), never another seat's,
 * and never touches the deck library (that is the deck window's caps). A friend can also take / leave a seat. */
export function seatColumnCapabilities(role: DeckWindowRole, ownSeat = false): { canChooseDeck: boolean; canOpenDeckWindow: true } {
  return { canChooseDeck: role === "host" || ownSeat, canOpenDeckWindow: true };
}

// ---------- seat <-> library decks ----------

/** The saved deck a seat currently holds (same deck list text), so the dropdown can show it. Undefined for a pasted / custom list. */
export function savedDeckIdOfSeat(config: { deckList: string }, library: { id: string; deckList: string }[]): string | undefined {
  const text = config.deckList.trim();
  return text ? library.find((deck) => deck.deckList.trim() === text)?.id : undefined;
}

/** Which decks are playable on the kernel engine, from public/kernel-packs/index.json. Matched by deck label or commander name, case-insensitive. */
export function kernelReadyMatcher(index: { packs?: { deck: string; ready: boolean }[] } | undefined): (deck: { label: string; commander: string }) => boolean {
  const ready = new Set((index?.packs ?? []).filter((pack) => pack.ready).map((pack) => pack.deck.trim().toLowerCase()));
  return (deck) => ready.has(deck.label.trim().toLowerCase()) || ready.has(deck.commander.trim().toLowerCase());
}
