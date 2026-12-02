import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createDeckFromCards } from "@/lib/deckParser";
import { loadCardCatalog, lookupCard } from "@/lib/cardCatalog";
import { agentModelName, OLLAMA_DECK_TIMEOUT_MS, requestCommanderDeck, warmUpOllamaModel } from "@/lib/ollama";
import { createDeckFromList } from "@/lib/deckParser";
import { repairCommanderDeckCards } from "@/lib/deckRepair";
import { fetchEdhrecSynergyData } from "@/lib/edhrec";
import { knowledgeFilesForPurpose, loadKnowledgePack } from "@/lib/knowledge";

const BuildDeckRequestSchema = z.object({
  agentName: z.string().min(1),
  commander: z.string().min(1),
  colors: z.array(z.enum(["W", "U", "B", "R", "G"])).default([]),
  deckList: z.string().optional()
});

export async function POST(request: NextRequest) {
  const input = BuildDeckRequestSchema.parse(await request.json());
  const catalog = loadCardCatalog();
  const lookup = { lookup: (name: string) => lookupCard(catalog, name) };

  if (input.deckList?.trim()) {
    const deck = createDeckFromList({
      owner: input.agentName,
      commander: input.commander,
      deckList: input.deckList,
      colors: input.colors,
      catalog: lookup
    });

    return NextResponse.json({
      source: "decklist",
      catalog: {
        source: catalog.source,
        cardCount: catalog.cards.length,
        loadedAt: catalog.loadedAt
      },
      message: deck.validation.legal ? "Deck list is legal and enriched with real card data." : deck.validation.errors[0] ?? "Deck needs fixes.",
      deck
    });
  }

  // The commander's real color identity, looked up from the local card catalog, is the ground
  // truth from here on — never the client's naive name-based color guess, and never whatever an
  // LLM echoes back for "commander"/"colors". A small local model has no reliable way to know e.g.
  // that The Ur-Dragon is WUBRG rather than "dragon = red", and trusting its answer (or failing to
  // look the card up because it mangled the name slightly) is what used to produce a five-color
  // commander whose deck was padded with 28 Basic Mountains.
  const commanderRecord = lookupCard(catalog, input.commander);
  const commander = commanderRecord?.name ?? input.commander;
  const colors = commanderRecord && commanderRecord.colorIdentity.length > 0 ? commanderRecord.colorIdentity : input.colors;
  const synergyData = await fetchEdhrecSynergyData(commander);

  const model = process.env.OLLAMA_MODEL ?? agentModelName(input.agentName);

  try {
    const knowledge = await loadKnowledgePack(knowledgeFilesForPurpose("deckbuilding"));
    // Each agent's own build request can be the first thing this session asks its (per-agent-named)
    // model to do — a cold model load on a local Ollama instance can easily eat into
    // OLLAMA_DECK_TIMEOUT_MS on its own, before the actual deck-drafting generation even starts.
    // Reported live as a deck build timing out ("Ollama is unavailable ... aborted due to timeout")
    // for one seat while others built fine, the same failure mode fixed for agent mulligans via
    // warmUpOllamaModel — absorb the cold-load cost here, against its own much more generous timeout,
    // before the real, tightly-timed generation request below.
    await warmUpOllamaModel(model, undefined, request.signal);
    const generated = await requestCommanderDeck({
      ...input,
      signal: request.signal,
      commander,
      colors,
      model,
      synergyCardNames: synergyData?.cards.slice(0, 40).map((card) => card.name),
      knowledge
    });
    const cards = repairCommanderDeckCards({
      commander,
      colors,
      cards: generated.cards,
      catalog: lookup,
      synergyCards: synergyData?.cards
    });
    const deck = createDeckFromCards({
      owner: input.agentName,
      commander,
      colors,
      cards,
      name: `${commander} Ollama Deck`,
      catalog: lookup
    });

    if (!deck.validation.legal) {
      return NextResponse.json({
        source: "ollama-invalid",
        message: deck.validation.errors[0] ?? "Ollama returned a deck that needs fixes.",
        notes: generated.notes,
        deck
      });
    }

    return NextResponse.json({
      source: "ollama",
      message: generated.notes ?? "Ollama built and validated this Bracket 3 deck.",
      catalog: {
        source: catalog.source,
        cardCount: catalog.cards.length,
        loadedAt: catalog.loadedAt
      },
      deck
    });
  } catch (error) {
    // The client pressed Cancel (or went away): stop here, there is nobody to build a fallback for.
    if (request.signal.aborted) return NextResponse.json({ source: "cancelled", message: "Deck build cancelled." }, { status: 499 });

    // No-AI fallback: the model was too slow, unreachable or answered with invalid JSON. Build the deck deterministically instead
    // (repair with an empty card list = commander + EDHREC synergy picks + curated staples + lands in the commander's colors).
    try {
      const cards = repairCommanderDeckCards({ commander, colors, cards: [], catalog: lookup, synergyCards: synergyData?.cards });
      const deck = createDeckFromCards({ owner: input.agentName, commander, colors, cards, name: `${commander} Deck`, catalog: lookup });
      return NextResponse.json({
        source: "fallback",
        message: `${fallbackReason(error)}, so the deck was built without AI from ${synergyData?.cards.length ? "EDHREC synergy cards and " : ""}staples. You can edit it before saving.`,
        catalog: { source: catalog.source, cardCount: catalog.cards.length, loadedAt: catalog.loadedAt },
        deck
      });
    } catch (fallbackError) {
      return NextResponse.json(
        {
          source: "error",
          message: `Ollama failed (${error instanceof Error ? error.message : "unknown error"}) and the no-AI fallback failed too (${fallbackError instanceof Error ? fallbackError.message : "unknown error"}). Paste a deck list or load a saved deck instead.`
        },
        { status: 502 }
      );
    }
  }
}

function fallbackReason(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  const text = error instanceof Error ? error.message : "";
  if (name === "TimeoutError" || /timeout|timed out/i.test(text)) return `Ollama was too slow (timed out after ${Math.round(OLLAMA_DECK_TIMEOUT_MS / 1000)} s)`;
  if (error instanceof SyntaxError || error instanceof z.ZodError) return "Ollama returned an invalid deck";
  return `Ollama was unavailable (${text || "no response"})`;
}
