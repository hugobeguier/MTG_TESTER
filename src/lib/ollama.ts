import { z } from "zod";
import type { AgentAction, DeckCard } from "./types";

// Local inference on a small model can legitimately take a while, especially right after an agent
// switch forces Ollama to swap models — these need to be generous enough not to false-trigger on
// slow-but-working requests, while still bounded so a genuinely stalled request can't freeze a
// turn forever (see requestAgentAction's callers in AppFlow.tsx: without a timeout, a hung fetch
// skips the finally block that clears the "decision in flight" guard, permanently locking that
// phase — no error is ever thrown, so nothing else can recover it).
export const OLLAMA_TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_MS ?? 40000);
// Drafting a 100-card JSON deck on a local 7B model (prompt processing of the synergy list + knowledge pack, then ~1000 output
// tokens at 10-30 tok/s) routinely takes 1-2 minutes; the old 60 s default timed out on healthy-but-slow machines.
export const OLLAMA_DECK_TIMEOUT_MS = Number(process.env.OLLAMA_DECK_TIMEOUT_MS ?? 240000);
const OLLAMA_PING_TIMEOUT_MS = Number(process.env.OLLAMA_PING_TIMEOUT_MS ?? 5000);
// Whole-card parsing (cardParser.ts) asks the model to enumerate every ability on a card and emit
// a full step array per ability, not just resolve one already-scoped clause — meaningfully more
// output tokens than a single primitive-plan call, so it gets its own, longer budget rather than
// reusing OLLAMA_TIMEOUT_MS and false-triggering on slow-but-working multi-ability cards.
// Keep the model resident between calls and give EVERY caller the same context window. A request whose num_ctx differs from the
// loaded runner's (the agent models set 8192; advisor/parser calls used Ollama's smaller default) makes Ollama restart the runner,
// reloading weights and discarding the cached prompt prefix. Same value everywhere = no reloads, no change to any answer.
export const OLLAMA_KEEP_ALIVE = -1;
export const OLLAMA_NUM_CTX = Number(process.env.OLLAMA_NUM_CTX ?? 8192);
export const OLLAMA_CARD_PARSE_TIMEOUT_MS = Number(process.env.OLLAMA_CARD_PARSE_TIMEOUT_MS ?? 90000);

// AbortSignal.timeout(ms) makes the fetch reject with a normal DOMException("TimeoutError") on
// expiry — that's a regular thrown error, so it flows straight into whatever catch/fallback logic
// already handles a failed Ollama request (HTTP error, network error, invalid JSON, ...) rather
// than needing new handling of its own.
export function ollamaFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs);
  // A caller-supplied signal (e.g. the deck builder's Cancel button) aborts the request too, in addition to the timeout.
  return fetch(url, { ...init, signal: init.signal ? AbortSignal.any([timeout, init.signal]) : timeout });
}

// Each agent seat plays under its own Ollama model, named after the agent (see agentModelName below).
export function agentModelName(agentName: string) {
  return `mtg-${agentName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

// A local Ollama instance typically keeps only one model resident, so switching from one agent's
// model to another's forces a fresh weight load — on a 7B-class quantized model, a cold load can
// easily run past OLLAMA_TIMEOUT_MS on its own, before any real generation even starts. Reported live
// as an agent's opening-hand mulligan ("Ollama unavailable; using deterministic fallback") when it
// happened to be the first seat to use a not-yet-loaded model that session, while other seats whose
// models were already warm decided normally.
//
// A request to /api/generate with an empty prompt asks Ollama to load the model into memory without
// generating anything, so callers can absorb this cold-load cost here — against this call's own much
// more generous timeout — right before a real, tightly-timed decision request for the same model,
// rather than have that real request pay for both the load and the generation. Best-effort: a failed
// or slow warm-up just means the next real request pays the cold-load cost itself, exactly as it does
// today without this, so errors are swallowed rather than surfaced.
const OLLAMA_WARMUP_TIMEOUT_MS = Number(process.env.OLLAMA_WARMUP_TIMEOUT_MS ?? 120000);

export async function warmUpOllamaModel(model: string, baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434", signal?: AbortSignal): Promise<void> {
  try {
    await ollamaFetch(
      `${baseUrl}/api/generate`,
      {
        method: "POST",
        signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model, prompt: "", stream: false, keep_alive: OLLAMA_KEEP_ALIVE, options: { num_ctx: OLLAMA_NUM_CTX } })
      },
      OLLAMA_WARMUP_TIMEOUT_MS
    );
  } catch {
    // Swallowed — see comment above.
  }
}

const AgentActionSchema = z.object({
  actionType: z.enum([
    "keep_hand",
    "mulligan",
    "play_land",
    "cast_spell",
    "cast_commander",
    "activate_ability",
    "attack",
    "block",
    "pass_priority",
    "end_turn"
  ]),
  legalActionId: z.string().optional(),
  targetIds: z.array(z.string()).default([]),
  cardId: z.string().optional(),
  manaPlan: z.string().optional(),
  // No .min(1): the JSON schema handed to Ollama for this field (see requestAgentAction's `format`
  // below) is a bare `{ type: "string" }` with no length constraint, so an empty "" is a valid
  // response by that contract. Requiring non-empty here meant an otherwise-correct decision (a real
  // actionType/legalActionId, just with an empty reason string) got discarded entirely and replaced
  // with a full "Ollama unavailable" fallback — reproduced live via Playwright (Myriad Landscape:
  // "Ollama is unavailable or returned an invalid decision: ... reason ... String must contain at
  // least 1 character(s)"). reason is display text only, never used to drive game logic.
  reason: z.string().default(""),
  deliberation: z.string().optional(),
  fallbackAction: z
    .string()
    .default("pass_priority")
    .transform((value): "pass_priority" | "end_turn" => (value === "end_turn" ? "end_turn" : "pass_priority"))
});

const OllamaDeckCardSchema = z.object({
  name: z.string().min(1),
  count: z.number().int().min(1).max(99),
  role: z.string().min(1)
});

const OllamaDeckSchema = z.object({
  commander: z.string().min(1),
  colors: z.array(z.enum(["W", "U", "B", "R", "G"])).default([]),
  cards: z.array(OllamaDeckCardSchema).min(1),
  notes: z.string().optional()
});

export async function checkOllama(baseUrl = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434") {
  try {
    const response = await ollamaFetch(`${baseUrl}/api/tags`, { cache: "no-store" }, OLLAMA_PING_TIMEOUT_MS);
    if (!response.ok) {
      return { ok: false, message: `Ollama responded with HTTP ${response.status}.` };
    }
    const body = await response.json();
    return {
      ok: true,
      message: "Ollama is reachable.",
      models: Array.isArray(body.models) ? body.models.map((model: { name: string }) => model.name) : []
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? `${error.message}. Install Ollama, run "ollama serve", then pull/create the MTG agent models.`
          : "Ollama is not reachable. Install Ollama, run \"ollama serve\", then pull/create the MTG agent models."
    };
  }
}

export async function requestAgentAction(input: {
  model?: string;
  system: string;
  prompt: string;
  baseUrl?: string;
  // Currently unused by the format schema below — kept as a documented parameter so callers stay
  // explicit about which purposes ask for deliberation (route.ts's system-prompt instruction is
  // what actually elicits it). "deliberation" is deliberately never added to the schema's own
  // `required` list, even when this is true: a required field forces Ollama's constrained-decoding
  // grammar to guarantee it, and a small local model asked to satisfy a new required field it isn't
  // confident about can stall generation altogether rather than just writing a short/empty value —
  // that's a strictly worse failure mode than an occasionally-missing deliberation, and it's what
  // produced a stuck-forever agent turn (same "Waiting for responses" symptom fixed earlier this
  // session for an unrelated scheduling race) the first time this was tried as a required field.
  requireDeliberation?: boolean;
}): Promise<AgentAction> {
  const baseUrl = input.baseUrl ?? process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
  const model = input.model ?? process.env.OLLAMA_MODEL ?? "qwen2.5:7b-instruct-q5_K_M";
  const response = await ollamaFetch(
    `${baseUrl}/api/chat`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        // Hard backstop on generated tokens (a normal decision is ~100; deliberation ~600).
        keep_alive: OLLAMA_KEEP_ALIVE,
        options: { num_ctx: OLLAMA_NUM_CTX, num_predict: input.requireDeliberation ? 1500 : 500 },
        format: {
          type: "object",
          properties: {
            actionType: {
              type: "string",
              enum: ["keep_hand", "mulligan", "play_land", "cast_spell", "cast_commander", "activate_ability", "attack", "block", "pass_priority", "end_turn"]
            },
            legalActionId: { type: "string" },
            targetIds: { type: "array", items: { type: "string" } },
            cardId: { type: "string" },
            // Length caps: the prompt asks for 1-2 sentences, but a free-text field with no grammar
            // limit sometimes runs away (measured: a mulligan "reason" of 450+ tokens taking 14s, and
            // repeated 40s timeouts that fell back to the heuristic anyway). Caps are generous for
            // a real answer and bound the worst case.
            manaPlan: { type: "string", maxLength: 300 },
            reason: { type: "string", maxLength: 600 },
            deliberation: { type: "string", maxLength: 3000 },
            fallbackAction: { type: "string", enum: ["pass_priority", "end_turn"] }
          },
          required: ["actionType", "legalActionId", "targetIds", "reason", "fallbackAction"]
        },
        messages: [
          { role: "system", content: input.system },
          { role: "user", content: input.prompt }
        ]
      })
    },
    OLLAMA_TIMEOUT_MS
  );

  if (!response.ok) {
    throw new Error(`Ollama action request failed with HTTP ${response.status}.`);
  }

  const body = await response.json();
  // Ollama silently drops the oldest prompt tokens once the prompt fills num_ctx, so an overfull decision prompt loses its beginning
  // (the system contract) without any error. prompt_eval_count is the number of prompt tokens it actually evaluated.
  if (typeof body.prompt_eval_count === "number" && body.prompt_eval_count >= OLLAMA_NUM_CTX - 64) {
    console.warn(`[ollama] ${model}: prompt used ${body.prompt_eval_count} of ${OLLAMA_NUM_CTX} context tokens — it was probably truncated. Raise OLLAMA_NUM_CTX (and the Modelfiles' num_ctx) or shorten the prompt.`);
  }
  if (process.env.OLLAMA_DEBUG_TIMINGS) {
    console.info(`[ollama] ${model}: prompt_tokens=${body.prompt_eval_count} load_ms=${Math.round((body.load_duration ?? 0) / 1e6)} total_ms=${Math.round((body.total_duration ?? 0) / 1e6)}`);
  }
  const content = body.message?.content;
  if (typeof content !== "string") {
    throw new Error("Ollama response did not include message.content.");
  }

  return AgentActionSchema.parse(JSON.parse(content));
}

export async function requestCommanderDeck(input: {
  agentName: string;
  commander: string;
  colors: string[];
  model?: string;
  baseUrl?: string;
  /** EDHREC's live top synergy picks for this exact commander, highest-synergy-first, if available. */
  synergyCardNames?: string[];
  /** Deckbuilding knowledge pack (system contract + commander rules + bracket policy + deckbuilding
   *  heuristics docs, loaded via knowledgeFilesForPurpose("deckbuilding")), prepended to the system
   *  message ahead of the hard, validation-critical requirements below. Optional so callers/tests that
   *  don't have a knowledge pack loaded (or the doc files) still get a fully-specified prompt. */
  knowledge?: string;
  /** Aborts the request (the deck window's Cancel button, via the build route's request signal). */
  signal?: AbortSignal;
}): Promise<{ commander: string; colors: string[]; cards: DeckCard[]; notes?: string }> {
  const baseUrl = input.baseUrl ?? process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
  const model = input.model ?? process.env.OLLAMA_MODEL ?? "qwen2.5:7b-instruct-q5_K_M";
  const response = await ollamaFetch(`${baseUrl}/api/chat`, {
    method: "POST",
    signal: input.signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      keep_alive: OLLAMA_KEEP_ALIVE,
      options: { num_ctx: OLLAMA_NUM_CTX },
      format: {
        type: "object",
        properties: {
          commander: { type: "string" },
          colors: { type: "array", items: { type: "string", enum: ["W", "U", "B", "R", "G"] } },
          cards: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                count: { type: "number" },
                role: { type: "string" }
              },
              required: ["name", "count", "role"]
            }
          },
          notes: { type: "string" }
        },
        required: ["commander", "colors", "cards"]
      },
      messages: [
        {
          role: "system",
          content: [
            input.knowledge,
            // These stay explicit in the code-level prompt (rather than only in the docs) because
            // they're validation-critical: repairCommanderDeckCards/bracketPolicy enforce them
            // downstream regardless of what the knowledge pack says, so the model should never be
            // able to drift from them even if the docs are edited independently.
            "You build Magic: The Gathering Commander decks. Return JSON only. Build a Bracket 3 deck: exactly 100 cards including the commander, singleton except basic lands, no more than 3 Game Changer cards, balanced ramp/draw/removal/lands/synergy. Do not include mass land destruction/denial (e.g. Armageddon-style effects), fast/cheap two-card infinite combos that come together before the late game, or cards that chain/loop extra turns together (Nexus of Fate) — a single extra-turn spell on its own is fine. Use real Magic card names."
          ]
            .filter(Boolean)
            .join("\n\n---\n\n")
        },
        {
          role: "user",
          content: [
            `Agent: ${input.agentName}`,
            `Commander: ${input.commander}`,
            `Color identity: ${input.colors.join("") || "infer from commander"} (authoritative — the commander's real color identity, do not override it)`,
            input.synergyCardNames && input.synergyCardNames.length > 0
              ? `Cards EDHREC ranks as high-synergy with this exact commander (prefer these where they fit): ${input.synergyCardNames.join(", ")}`
              : undefined,
            "Return cards as an array of { name, count, role }.",
            "Use 35-38 lands, 10-14 ramp, 10-14 card draw, 8-12 interaction, 2-4 board wipes, protection, synergy, and win conditions.",
            "The commander must be one card in the 100."
          ]
            .filter((line): line is string => Boolean(line))
            .join("\n")
        }
      ]
    })
  }, OLLAMA_DECK_TIMEOUT_MS);

  if (!response.ok) {
    throw new Error(`Ollama deck request failed with HTTP ${response.status}.`);
  }

  const body = await response.json();
  const content = body.message?.content;
  if (typeof content !== "string") {
    throw new Error("Ollama response did not include message.content.");
  }

  const parsed = OllamaDeckSchema.parse(JSON.parse(content));
  return {
    commander: parsed.commander,
    colors: parsed.colors,
    cards: parsed.cards,
    notes: parsed.notes
  };
}

// A plain conversational reply (no JSON schema): used by the debug chat where the human asks an agent why it made a decision.
export async function chatWithAgent(input: { model?: string; system: string; messages: Array<{ role: "user" | "assistant"; content: string }>; baseUrl?: string }): Promise<string> {
  const baseUrl = input.baseUrl ?? process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
  const model = input.model ?? process.env.OLLAMA_MODEL ?? "qwen2.5:7b-instruct-q5_K_M";
  const response = await ollamaFetch(
    `${baseUrl}/api/chat`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, stream: false, keep_alive: OLLAMA_KEEP_ALIVE, options: { num_ctx: OLLAMA_NUM_CTX }, messages: [{ role: "system", content: input.system }, ...input.messages] })
    },
    OLLAMA_TIMEOUT_MS
  );
  if (!response.ok) throw new Error(`Ollama chat request failed with HTTP ${response.status}.`);
  const body = await response.json();
  const content = body.message?.content;
  if (typeof content !== "string") throw new Error("Ollama response did not include message.content.");
  return content.trim();
}
