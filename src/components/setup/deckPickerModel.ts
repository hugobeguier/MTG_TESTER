// Pure logic of the deck picker (setup page): filter by search, order with recently used first, which other seats use a deck, the "Random" pick, and the
// small recently-used list kept in localStorage. No React here so the tests (and the picker) share it.

export interface PickerDeck {
  id: string;
  label: string;
  commander: string;
  /** art URL already known (a friend gets it from the host's lobby message) */
  art?: string;
}

const norm = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").trim();

/** Decks whose name or commander contains every word of the query (empty query keeps all). */
export function filterDecks<T extends PickerDeck>(decks: T[], query: string): T[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return decks;
  return decks.filter((deck) => {
    const hay = `${norm(deck.label)} ${norm(deck.commander)}`;
    return words.every((word) => hay.includes(word));
  });
}

/** Recently used decks first (most recent first), then the rest in their given order. Unknown recent ids are ignored. */
export function orderDecks<T extends PickerDeck>(decks: T[], recentIds: string[]): T[] {
  const byId = new Map(decks.map((deck) => [deck.id, deck]));
  const recent: T[] = [];
  for (const id of recentIds) {
    const deck = byId.get(id);
    if (deck && !recent.includes(deck)) recent.push(deck);
  }
  return [...recent, ...decks.filter((deck) => !recent.includes(deck))];
}

/** deck id -> names of the OTHER seats that currently use it. */
export function usedByMap(seats: { seatId: string; name: string; savedDeckId: string }[], currentSeatId: string): Record<string, string[]> {
  const used: Record<string, string[]> = {};
  for (const seat of seats) {
    if (seat.seatId === currentSeatId || !seat.savedDeckId) continue;
    (used[seat.savedDeckId] ??= []).push(seat.name);
  }
  return used;
}

/** A random deck: prefers one that is neither this seat's current deck nor used by another seat; falls back to any deck; undefined for an empty library. */
export function pickRandomDeck<T extends PickerDeck>(decks: T[], options: { currentId?: string; usedIds?: Iterable<string> } = {}, rng: () => number = Math.random): T | undefined {
  if (decks.length === 0) return undefined;
  const used = new Set(options.usedIds ?? []);
  const tiers = [decks.filter((deck) => deck.id !== options.currentId && !used.has(deck.id)), decks.filter((deck) => deck.id !== options.currentId), decks];
  const pool = tiers.find((tier) => tier.length > 0) ?? decks;
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
}

const RECENT_KEY = "mtg-deck-picker-recent";
export const RECENT_LIMIT = 8;

/** Put an id at the front of the recent list (no duplicates, capped). */
export function pushRecent(recent: string[], id: string, limit = RECENT_LIMIT): string[] {
  return [id, ...recent.filter((item) => item !== id)].slice(0, limit);
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;
const defaultStorage = (): StorageLike | undefined => {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
};

export function loadRecent(storage: StorageLike | undefined = defaultStorage()): string[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

export function saveRecent(recent: string[], storage: StorageLike | undefined = defaultStorage()): void {
  try {
    storage?.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, RECENT_LIMIT)));
  } catch {
    // private window / blocked storage: the order just is not remembered
  }
}
