// Pure data (no node imports): the one place the app maps a printed alias to the oracle card name.
// Used by the legacy card catalog (deck validation) and by the kernel's draft lookup, so a deck that lists the alias
// validates, hands off to the kernel and shows the same card everywhere.

/** Secret Lair / Universes Beyond flavor names that decks list instead of the oracle name (the printed card is the oracle card). */
export const FLAVOR_NAMES: Record<string, string> = { "I Hate Mondays": "Beast Within" };
