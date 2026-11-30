// Prompt audit (Node only): the shipped kernel packs (public/kernel-packs/*.json) as the app sees them: which decks are ready, each card's printed display data (art, oracle text), the deck lists.
import fs from "node:fs";
import path from "node:path";
import type { DisplayCard, PackDeck } from "../integration/cardPack";

interface PackFile { deck?: string; decks?: Array<string | PackDeck>; display?: Record<string, DisplayCard>; cards?: Record<string, unknown> }
const dir = (): string => path.resolve("public", "kernel-packs");

let loaded: { decks: Map<string, PackDeck>; display: Map<string, DisplayCard>; order: string[] } | undefined;
function load(): NonNullable<typeof loaded> {
  if (loaded) return loaded;
  let idx: Array<{ slug: string; ready?: boolean }> = [];
  try { idx = (JSON.parse(fs.readFileSync(path.join(dir(), "index.json"), "utf8")) as { packs: typeof idx }).packs; } catch { /* no index */ }
  const notReady = new Set(idx.filter((p) => p.ready === false).map((p) => p.slug));
  const decks = new Map<string, PackDeck>(), display = new Map<string, DisplayCard>(), order: string[] = [];
  for (const f of fs.readdirSync(dir()).filter((x) => x.endsWith(".json") && x !== "index.json").sort()) {
    if (notReady.has(f.replace(/\.json$/, ""))) continue;
    try {
      const p = JSON.parse(fs.readFileSync(path.join(dir(), f), "utf8")) as PackFile;
      const d0 = p.decks?.[0];
      const deck: PackDeck | undefined = typeof d0 === "object" ? d0 : undefined;
      const name = p.deck ?? deck?.name;
      if (name) { order.push(name); if (deck) decks.set(name, deck); }
      for (const [n, c] of Object.entries(p.display ?? {})) if (!display.has(n)) display.set(n, c);
    } catch (e) { process.stderr.write(`packs: cannot read ${f} (${String(e).slice(0, 80)})\n`); }
  }
  return (loaded = { decks, display, order });
}

/** deck names of the ready kernel packs (the soak's --pool all) */
export const readyDecks = (): string[] => load().order;
export const packDeck = (name: string): PackDeck | undefined => load().decks.get(name);
/** printed display data by card name: the pack's, i.e. what the real table shows (art, text) */
export const displayOf = (name: string): DisplayCard | undefined => load().display.get(name);
export const oracleOf = (name: string): string | undefined => load().display.get(name)?.oracleText;
export const imageOf = (name: string): string | undefined => { const u = load().display.get(name)?.imageUris; return u?.small ?? u?.normal; };
/** a card name, a face of a double-faced card ("Heliod, the Radiant Dawn" of "Heliod, the Radiant Dawn // Heliod, the Warped Eclipse") or a token-free alias in the display data */
let names: Set<string> | undefined;
export const isCardName = (s: string): boolean => {
  if (!names) { names = new Set(); for (const n of load().display.keys()) { names.add(n); for (const part of n.split(" // ")) names.add(part); } }
  return names.has(s);
};
/** every deck (ready pack) that lists this card */
export function decksWith(card: string): string[] { return [...load().decks.entries()].filter(([, d]) => d.cards.some((c) => c.name === card) || d.commander === card).map(([n]) => n); }
