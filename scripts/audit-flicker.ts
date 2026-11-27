import { readDeck } from "../src/kernel/integration/nodePack";
import { loadDraftLookup } from "../src/kernel/observer/draftLookup";
import { cardUnsupported } from "../src/kernel/engine/support";

const deck = readDeck("FLICKER Aminatou, The Fateshifter")!;
const lookup = loadDraftLookup();
const counts = new Map(deck.cards.map(card => [card.name, card.count]));
if (deck.commander && !counts.has(deck.commander)) counts.set(deck.commander, 1);
console.log("Copies", [...counts.values()].reduce((a, b) => a + b, 0));
for (const [name, count] of counts) {
  const def = lookup.lookup(name);
  const needs = !def || lookup.noDraft.has(name) ? ["missing draft"] : cardUnsupported(def).all;
  console.log([count, name, needs.join(", ") || "supported definition"].join("\t"));
}
