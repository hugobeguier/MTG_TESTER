// The deck window's "Build AI deck": the route falls back to a deterministic (no-AI) deck when Ollama times out / is unreachable /
// returns invalid JSON, and the draft form shows the building / fallback states.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import type { DeckDraftFormProps } from "./DeckDraftForm";
import { DeckDraftForm } from "./DeckDraftForm";

// A plain holder (not vi.fn): vitest fails a test when a vi.fn mock itself throws/rejects, even if the code under test handles it.
let ollamaBehavior: () => Promise<unknown> = async () => ({});
vi.mock("@/lib/ollama", async () => ({
  agentModelName: (name: string) => `mtg-${name.toLowerCase()}`,
  OLLAMA_DECK_TIMEOUT_MS: 240000,
  warmUpOllamaModel: async () => undefined,
  requestCommanderDeck: () => ollamaBehavior()
}));
vi.mock("@/lib/edhrec", () => ({ fetchEdhrecSynergyData: async () => null }));
vi.mock("@/lib/knowledge", () => ({ knowledgeFilesForPurpose: () => [], loadKnowledgePack: async () => "" }));

import { POST } from "../../../app/api/decks/build/route";

const post = (commander: string) =>
  POST(new NextRequest("http://localhost/api/decks/build", { method: "POST", body: JSON.stringify({ agentName: "Builder", commander }) }));
const failWith = (error: Error) => {
  ollamaBehavior = async () => {
    throw error;
  };
};

beforeEach(() => failWith(new Error("unset")));

describe("build route fallback", () => {
  it("builds a legal 100-card deck without AI when Ollama times out", async () => {
    for (const commander of ["Meren of Clan Nel Toth", "Atraxa, Praetors' Voice", "Krenko, Mob Boss", "Isshin, Two Heavens as One"]) {
      failWith(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
      const body = await (await post(commander)).json();
      expect(body.source, commander).toBe("fallback");
      expect(body.message).toContain("too slow (timed out after 240 s)");
      expect(body.deck.validation.errors, commander).toEqual([]);
      expect(body.deck.validation.legal, commander).toBe(true);
      expect(body.deck.validation.cardCount).toBe(100);
    }
  }, 120000);

  it("falls back on invalid JSON and when Ollama is unreachable", async () => {
    failWith(new SyntaxError("Unexpected token"));
    expect((await (await post("Meren of Clan Nel Toth")).json()).message).toContain("invalid deck");
    failWith(new TypeError("fetch failed"));
    const body = await (await post("Meren of Clan Nel Toth")).json();
    expect(body.source).toBe("fallback");
    expect(body.message).toContain("unavailable");
  });

  it("keeps source ollama when the model answers", async () => {
    ollamaBehavior = async () => ({ commander: "Meren of Clan Nel Toth", colors: ["B", "G"], cards: [{ name: "Sol Ring", count: 1, role: "ramp" }], notes: "ok" });
    const body = await (await post("Meren of Clan Nel Toth")).json();
    expect(body.source).toBe("ollama");
  });
});

describe("DeckDraftForm build states", () => {
  const props: DeckDraftFormProps = {
    draft: { name: "x", text: "Commander: Sol Ring\n" } as DeckDraftFormProps["draft"],
    query: "",
    hits: [],
    onName: () => {},
    onText: () => {},
    onCommander: () => {},
    onQuery: () => {},
    onAddCard: () => {},
    onValidate: () => {},
    onBuildAi: () => {},
    onCancel: () => {}
  };

  it("shows elapsed time and a cancel-build button while building", () => {
    const html = renderToStaticMarkup(<DeckDraftForm {...props} busy buildElapsedSeconds={42} onCancelBuild={() => {}} />);
    expect(html).toContain("this can take a few minutes");
    expect(html).toContain("42s elapsed");
    expect(html).toContain("Cancel build");
  });

  it("shows the fallback note as a note, not an error", () => {
    const html = renderToStaticMarkup(<DeckDraftForm {...props} buildNote="Ollama was too slow, so the deck was built without AI." />);
    expect(html).toContain("deck-draft-note");
    expect(html).toContain("built without AI");
    expect(html).not.toContain("Cancel build");
  });
});
