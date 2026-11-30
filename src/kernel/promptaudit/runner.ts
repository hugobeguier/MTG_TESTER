// Prompt audit: ONE unit of work, run inside a child process: either a full game (seat p1 = the scripted human, the others kernel AI, like the soak) or a scenario
// (a hand-built table where the human holds one card and plenty of mana, to make that card's prompts appear). Returns the book of prompts shown.
import fs from "node:fs";
import path from "node:path";
import { KernelGameController } from "@/components/game/kernelController";
import { KernelSession } from "@/kernel/integration/kernelSession";
import { buildReplayFile } from "@/kernel/integration/replayFile";
import { ctx, deckNames, mini } from "@/kernel/integration/testgame";
import { PromptBook } from "./book";
import { Recorder } from "./capture";
import { HumanPlayer } from "./humanPolicy";
import { displayOf, isCardName, oracleOf, packDeck, decksWith } from "./packs";
import type { PromptRecord } from "./model";
import { renderDecisionHtml } from "./render";

export interface GameUnit { kind: "game"; seed: number; decks: string[]; turns: number; dir: string }
export interface ScenarioUnit { kind: "scenario"; seed: number; card: string; variant: "hand" | "board"; turns: number; dir: string }
export type Unit = GameUnit | ScenarioUnit;

export interface UnitResult {
  unit: string;
  kind: Unit["kind"];
  seed: number;
  /** the human's deck (games) */
  deck?: string;
  decks?: string[];
  card?: string;
  variant?: string;
  reason: string;
  turns: number;
  actions: number;
  ms: number;
  records: PromptRecord[];
  issues: Array<{ card: string; message: string; seed: number; turn: number; unit: string }>;
  /** source cards the human was prompted for */
  prompted: string[];
  /** cards that were in the human's hand / battlefield / command zone at some point */
  seen: string[];
  /** cards the human cast / activated / played */
  used: string[];
  replay?: string;
}

const MAX_STEPS = 30000;
export const unitName = (u: Unit): string => (u.kind === "game" ? path.basename(u.dir) : `${u.card} (${u.variant})`);
/** keep the real markup of the first prompts of each (layout, kind): the gallery's "real dialog" samples */
const sampleCount = new Map<string, number>();
const keepSample = (s: { layout?: string; kind: string; surface: string }): boolean => { if (s.surface !== "decision") return false; const k = `${s.layout}/${s.kind}`; const n = sampleCount.get(k) ?? 0; if (n >= 2) return false; sampleCount.set(k, n + 1); return true; };

export const checkEnv = { oracleOf, isCardName };

// ------------------------------------------------------------------ scenario tables
interface Fillers { creature: string[]; artifact: string[]; enchantment: string[]; spell: string[] }
let fillersCache: Fillers | undefined;
/** plain permanents / spells (only static and keyword abilities, so they never prompt on their own) to make a believable table */
function fillers(): Fillers {
  if (fillersCache) return fillersCache;
  const out: Fillers = { creature: [], artifact: [], enchantment: [], spell: [] };
  const names = ["Gravecrawler", "Undead Augur", "Foundry Inspector", "Arcane Signet", "Sol Ring", "Mind Stone", "Wayfarer's Bauble", "Eternal Witness", "Rhystic Study"];
  for (const n of names) { const d = ctx.cards(n); if (d) { const t = d.types; if (t.includes("creature")) out.creature.push(n); else if (t.includes("artifact")) out.artifact.push(n); else if (t.includes("enchantment")) out.enchantment.push(n); } }
  const plain = (n: string): ReturnType<typeof ctx.cards> => { const d = ctx.cards(n); return d?.kernel?.abilities?.every((a) => a.kind === "keyword" || a.kind === "static") ? d : undefined; };
  const sweep = (...packNames: string[]): void => {
    for (const n of packNames) {
      const d = plain(n); if (!d) continue;
      const t = d.types;
      if (t.length === 1 && t[0] === "creature" && out.creature.length < 4) out.creature.push(n);
      else if (t.length === 1 && t[0] === "artifact" && out.artifact.length < 2) out.artifact.push(n);
      else if (t.length === 1 && t[0] === "enchantment" && out.enchantment.length < 2) out.enchantment.push(n);
    }
  };
  const all: string[] = [];
  for (const deck of [...new Set(["Aminatou", "Breena, the Demagogue", "Meren", "Saheeli"])]) for (const c of packDeck(deck)?.cards ?? []) all.push(c.name);
  sweep(...all);
  out.creature = out.creature.filter((n) => plain(n)).slice(0, 3);
  out.artifact = out.artifact.filter((n) => plain(n)).slice(0, 2);
  out.enchantment = out.enchantment.filter((n) => plain(n)).slice(0, 2);
  return (fillersCache = out);
}

const BASICS = ["Plains", "Island", "Swamp", "Mountain", "Forest"];

/** a mana-rich table: the human (p1) with `card` in hand (or on the battlefield), 15 lands of every colour, two creatures; the opponent (p2) with creatures, an artifact, an enchantment and a graveyard as targets */
export function scenarioSession(card: string, variant: "hand" | "board", seed: number): KernelSession {
  const t = mini(["p1", "p2"], { phase: "precombat_main" });
  const fill = fillers();
  const def = ctx.cards(card);
  const pool = (decksWith(card).map((d) => packDeck(d)).find(Boolean)?.cards ?? []).map((c) => c.name).filter((n) => n !== card && !!ctx.cards(n) && !(ctx.cards(n)?.types.includes("land")));
  const rot = (xs: string[], k: number): string[] => xs.length ? xs.map((_, i) => xs[(i + k) % xs.length]) : xs;
  for (const b of BASICS) for (let i = 0; i < 3; i++) t.give("p1", b, "battlefield");
  for (const n of fill.creature.slice(0, 2)) t.give("p1", n, "battlefield");
  // libraries: some real cards of the deck (search / look-at-top find something), then basics
  for (const n of rot(pool, seed).slice(0, 8)) t.give("p1", n, "library");
  for (let i = 0; i < 14; i++) { t.give("p1", BASICS[i % 5], "library"); t.give("p2", i % 2 ? "Swamp" : "Island", "library"); }
  for (const n of rot(pool, seed + 3).slice(0, 3)) t.give("p1", n, "graveyard");
  for (const n of fill.creature.slice(0, 2)) t.give("p2", n, "battlefield");
  for (const n of fill.artifact.slice(0, 1)) t.give("p2", n, "battlefield");
  for (const n of fill.enchantment.slice(0, 1)) t.give("p2", n, "battlefield");
  t.give("p2", "Island", "battlefield"); t.give("p2", "Swamp", "battlefield");
  if (fill.creature[0]) t.give("p2", fill.creature[fill.creature.length - 1], "graveyard");
  for (const n of rot(pool, seed + 5).slice(0, 2)) t.give("p2", n, "hand");
  const permanent = !!def && def.types.some((x) => ["creature", "artifact", "enchantment", "planeswalker", "land", "battle"].includes(x));
  t.give("p1", card, variant === "board" && permanent ? "battlefield" : "hand", variant === "board" ? { fresh: false } : undefined);
  // real players have names, not seat ids: name them, so a raw "p2" showing up in a prompt is a leak and not an artefact of the mini table
  t.state = { ...t.state, players: t.state.players.map((p) => ({ ...p, name: p.id === "p1" ? "Alex" : "Sam" })), turn: { ...t.state.turn, active: "p1", number: 1 }, priority: "p1", passes: [] };
  return KernelSession.fromState(t.state, { ctx, display: displayOf, seats: { p1: { kind: "human" }, p2: { kind: "agent" } }, gameId: `audit-${card}-${variant}` });
}

// ------------------------------------------------------------------ the loop
/** `write: false` keeps everything in memory (tests) */
export function playUnit(u: Unit, beat?: (turn: number, steps: number) => void, write = true): UnitResult {
  const t0 = performance.now();
  const unit = unitName(u);
  let ks: KernelSession;
  let deck: string | undefined;
  if (u.kind === "game") {
    const players = u.decks.map((d, i) => { const { cards, commander } = deckNames(d); return { id: `p${i + 1}`, name: d, deck: cards, ...(commander ? { commander } : {}), kind: (i === 0 ? "human" : "agent") as "human" | "agent" }; });
    ks = KernelSession.fromDecks({ ctx, decks: players, seed: u.seed, startPhase: "precombat_main", gameId: `audit-${u.seed}`, deckNames: u.decks, display: displayOf });
    deck = u.decks[0];
  } else ks = scenarioSession(u.card, u.variant, u.seed);

  const book = new PromptBook(checkEnv);
  const rec = new Recorder(book, { unit, seed: u.seed, render: renderDecisionHtml, isCardName, keepHtml: keepSample });
  const c = new KernelGameController(ks, { human: "p1", pace: () => 0 });
  const human = new HumanPlayer(c, rec, { seed: u.seed, ...(u.kind === "scenario" ? { focus: u.card, turnBudget: 14 } : {}) });
  const seen = new Set<string>();
  const markSeen = (): void => { const p = ks.state.players.find((x) => x.id === "p1")!; for (const id of [...p.hand, ...p.command, ...ks.state.battlefield.filter((x) => ks.state.objects[x]?.owner === "p1")]) { const o = ks.state.objects[id]; if (o && !o.token) seen.add(o.cardName); } };

  let reason = "", total = 0, extraAfterPrompt = -1, lastTurn = 0, stallTries = 0;
  const cap = u.kind === "scenario" ? 3000 : MAX_STEPS;
  while (!ks.gameOver && total++ < cap) {
    const s = ks.state;
    if (beat && total % 25 === 1) beat(s.turn.number, total);
    if (s.turn.number > u.turns) { reason = "turn cap"; break; }
    if (ks.degraded) { reason = "degraded"; rec.issues.push({ card: "(engine)", message: `engine threw: ${ks.degraded.slice(0, 200)}`, seed: u.seed, turn: s.turn.number, unit }); break; }
    lastTurn = s.turn.number;
    if (c.needsStep()) { stallTries = 0; if (!c.step()) { const why = rec.observeNotes(c); reason = "driver refused"; rec.issues.push({ card: "(engine)", message: `the driver could not move for ${s.turn.active === c.ks.actor ? "the active" : "a non-active"} seat ${c.ks.actor ?? "?"}: ${why ?? "no message"}`, seed: u.seed, turn: s.turn.number, unit }); break; } continue; }
    markSeen();
    const r = human.act();
    rec.observeNotes(c);
    if (r === "waiting") { if (++stallTries > 3) { reason = "stalled (nobody to act)"; rec.issues.push({ card: "(engine)", message: "nobody is asked to act but the game is not over", seed: u.seed, turn: s.turn.number, unit }); break; } continue; }
    stallTries = 0;
    if (r === "stuck") {
      const d = c.table().decision;
      rec.issues.push({ card: d?.source?.card ?? "(none)", message: `the human could not get past this screen (${d ? `${d.kind}: ${d.title}` : c.paying() ? "payment" : c.declaration() ? "declaration" : "priority window"}): the position did not change after repeated answers`, seed: u.seed, turn: s.turn.number, unit });
      reason = "human stuck";
      break;
    }
    // scenario: stop a little after the focus card's prompt has been seen
    if (u.kind === "scenario" && rec.promptedCards.has(u.card)) { if (extraAfterPrompt < 0) extraAfterPrompt = total + 60; else if (total >= extraAfterPrompt) { reason = "prompted"; break; } }
  }
  if (!reason) reason = ks.gameOver ? `game over (${ks.gameOver.reason})` : total >= cap ? "step cap" : "stopped";
  markSeen();
  rec.observe(c);

  const result: UnitResult = {
    unit, kind: u.kind, seed: u.seed, ...(deck ? { deck } : {}), ...(u.kind === "game" ? { decks: u.decks } : { card: u.card, variant: u.variant }),
    reason, turns: lastTurn, actions: ks.recording().steps.length, ms: performance.now() - t0,
    records: book.list(), issues: rec.issues, prompted: [...rec.promptedCards], seen: [...seen], used: [...human.used]
  };
  if (!write) return result;
  fs.mkdirSync(u.dir, { recursive: true });
  try { fs.writeFileSync(path.join(u.dir, "replay.json"), JSON.stringify(buildReplayFile(ks, { viewer: "p1", meta: { gameId: ks.gameId, decks: u.kind === "game" ? u.decks : [], draftHashes: {}, human: "p1" } }))); result.replay = "replay.json"; } catch (e) { fs.writeFileSync(path.join(u.dir, "replay-error.txt"), String(e)); }
  fs.writeFileSync(path.join(u.dir, "prompts.json"), JSON.stringify(result), "utf8");
  const { records: _r, ...summary } = result;
  fs.writeFileSync(path.join(u.dir, "summary.json"), JSON.stringify({ ...summary, distinctPrompts: result.records.length, findings: result.records.reduce((n, r) => n + r.findings.length, 0) }, null, 1), "utf8");
  return result;
}
