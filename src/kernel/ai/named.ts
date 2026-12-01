// Answers of the kernel AI to "choose a ..." decisions whose options are NOT objects or players: a creature type, a basic land type, a card type, a card name,
// a colour. Without this the AI took the first option (alphabetical: "Advisor" for Roaming Throne). Pure and deterministic (a function of the position and the
// card data, never of the clock or a random number), and cheap: it reads the seat's own zones once and never scans the ~250 option ids except to check one of them.
// Only information a player has is used: the seat's own battlefield / hand / graveyard / exile / command zone (never its library) and the public opponent zones.
import type { CardDef, Choice, EngineContext, GameState, GameObject, PendingView, PlayerId } from "../engine/types";

/** weights by zone: the commander is the card the seat will cast again and again, the battlefield is what it has now, the hand what it will play, the graveyard what it may bring back */
const W = { command: 3, battlefield: 2, hand: 1.5, graveyard: 0.5, exile: 0.5 } as const;
type Zn = keyof typeof W;
const LAND_FOR: Record<string, string> = { W: "Plains", U: "Island", B: "Swamp", R: "Mountain", G: "Forest" };
const COLOR_WORD: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G", w: "W", u: "U", b: "B", r: "R", g: "G" };
const HOSTILE = /-\d+\/-\d+|-\d+\/-\d|destroy all|each creature of the chosen type|creatures? of the chosen type (?:can't|get -|deal)|can't attack|damage to each creature of the chosen/i;

type Subject = { o: GameObject; def: CardDef | undefined; zone: Zn };
const changelings = new WeakMap<CardDef, boolean>();
const isChangeling = (d: CardDef): boolean => { let v = changelings.get(d); if (v === undefined) { v = JSON.stringify(d.kernel ?? {}).toLowerCase().includes("changeling"); changelings.set(d, v); } return v; };

/** the objects of one seat a player may look at, with their zone weight; `sourceId` (the card asking) is left out */
function zonesOf(state: GameState, ctx: EngineContext, pid: PlayerId, skip?: string, zones: Zn[] = ["command", "battlefield", "hand", "graveyard", "exile"]): Subject[] {
  const p = state.players.find((x) => x.id === pid);
  if (!p) return [];
  const out: Subject[] = [];
  const add = (id: string, zone: Zn) => { const o = state.objects[id]; if (o && id !== skip) out.push({ o, def: ctx.cards(o.cardName), zone }); };
  for (const zone of zones) {
    if (zone === "battlefield") { for (const id of state.battlefield) if (state.objects[id]?.controller === pid) add(id, zone); }
    else for (const id of (zone === "command" ? p.command : zone === "hand" ? p.hand : zone === "graveyard" ? p.graveyard : p.exile) ?? []) add(id, zone);
  }
  return out;
}

const subtypesOf = (s: Subject): string[] => (s.o.token as { subtypes?: string[] } | undefined)?.subtypes ?? s.def?.subtypes ?? [];
const typesOf = (s: Subject): string[] => (s.o.token as { types?: string[] } | undefined)?.types ?? s.def?.types ?? [];

function colorsOf(s: Subject): string[] {
  const out = new Set<string>();
  for (const c of s.def?.colors ?? []) { const k = COLOR_WORD[String(c).toLowerCase()]; if (k) out.add(k); }
  for (const m of (s.def?.manaCost ?? "").matchAll(/\{([^}]+)\}/g)) for (const part of m[1].split("/")) if (LAND_FOR[part]) out.add(part);
  return [...out];
}

/** pick the best key of a score table: highest score, then non-`avoid`, then alphabetical (stable and total); only keys with a positive score */
function best(scores: Map<string, number>, avoid?: ReadonlySet<string>): string | undefined {
  let top: string | undefined;
  const bad = (k: string): number => (avoid?.has(k) ? 1 : 0);
  for (const [k, v] of scores) {
    if (v <= 0) continue;
    const t = top === undefined ? undefined : scores.get(top)!;
    if (t === undefined || v > t + 1e-9 || (Math.abs(v - t) <= 1e-9 && (bad(k) < bad(top!) || (bad(k) === bad(top!) && k < top!)))) top = k;
  }
  return top;
}
/** class / role subtypes that rarely are what a tribal effect wants: on a tie in support the race (Elf, Dragon ...) wins ("Human" most of all) */
const ROLES: ReadonlySet<string> = new Set(["Human", "Advisor", "Archer", "Artificer", "Assassin", "Berserker", "Cleric", "Druid", "Elder", "Knight", "Monk", "Mystic", "Noble", "Peasant", "Pilot", "Rogue", "Scout", "Shaman", "Soldier", "Warlock", "Warrior", "Wizard"]);

function sourceOf(p: PendingView, state: GameState): { id?: string; card?: string } {
  const c = (p as PendingView & { ctx?: { exec?: { env?: { source?: string } }; draft?: { sourceId?: string } } }).ctx;
  const id = c?.exec?.env?.source ?? c?.draft?.sourceId;
  return { ...(id ? { id } : {}), ...(p.prompt?.source?.card ? { card: p.prompt.source.card } : id && state.objects[id] ? { card: state.objects[id].cardName } : {}) };
}

function hostileSource(ctx: EngineContext, card?: string): boolean {
  const def = card ? ctx.cards(card) : undefined;
  if (!def) return false;
  const text = (def.kernel?.abilities ?? []).map((a) => (a as { text?: string }).text ?? "").join(" ");
  return HOSTILE.test(text);
}

/** the creature subtype the seat has the most use for (see the module comment); exported for tests */
export function bestCreatureType(state: GameState, ctx: EngineContext, who: PlayerId, p: PendingView): string | undefined {
  const { id: sourceId, card } = sourceOf(p, state);
  const options = new Set(p.options.map((o) => o.id));
  const pick = (scores: Map<string, number>): string | undefined => { for (const k of [...scores.keys()]) if (!options.has(k)) scores.delete(k); return best(scores, ROLES); };
  const tally = (subjects: Subject[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const s of subjects) {
      if (!typesOf(s).includes("creature") && !typesOf(s).includes("kindred")) continue;
      for (const t of subtypesOf(s)) m.set(t, (m.get(t) ?? 0) + W[s.zone]);
    }
    return m;
  };
  if (hostileSource(ctx, card)) {
    // a type that hurts creatures of that type: the one most common among the opponents' creatures (public: battlefield), never one of ours first
    const theirs = new Map<string, number>();
    for (const pl of state.players) if (pl.id !== who && !pl.hasLost) for (const [k, v] of tally(zonesOf(state, ctx, pl.id, sourceId, ["command", "battlefield"]))) theirs.set(k, (theirs.get(k) ?? 0) + v);
    const mine = tally(zonesOf(state, ctx, who, sourceId, ["command", "battlefield"]));
    for (const [k, v] of mine) if (theirs.has(k)) theirs.set(k, theirs.get(k)! - v * 1.5);
    const t = pick(theirs);
    if (t) return t;
  }
  const own = pick(tally(zonesOf(state, ctx, who, sourceId)));
  if (own) return own;
  // nothing of its own (only changelings, or an empty seat): the most common type among all creatures in play, then the commonest default
  const all = new Map<string, number>();
  for (const id of state.battlefield) { const o = state.objects[id]; if (!o || id === sourceId) continue; const s: Subject = { o, def: ctx.cards(o.cardName), zone: "battlefield" }; if (typesOf(s).includes("creature")) for (const t of subtypesOf(s)) all.set(t, (all.get(t) ?? 0) + 1); }
  return pick(all) ?? (options.has("Human") ? "Human" : undefined);
}

/** colours of the seat's own cards, weighted by zone (commander identity counts in full) */
function colorScores(state: GameState, ctx: EngineContext, who: PlayerId, skip?: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of zonesOf(state, ctx, who, skip, ["command", "battlefield", "hand"])) for (const c of colorsOf(s)) m.set(c, (m.get(c) ?? 0) + W[s.zone]);
  return m;
}

function bestCardName(state: GameState, ctx: EngineContext, who: PlayerId, p: PendingView, skip?: string): string | undefined {
  // a name the opponents are known to play: their commander counts most, then their battlefield, graveyard and exile (all public)
  const scores = new Map<string, number>();
  for (const pl of state.players) if (pl.id !== who && !pl.hasLost) for (const s of zonesOf(state, ctx, pl.id, skip)) { const n = s.o.cardName; if (n && !s.o.token) scores.set(n, (scores.get(n) ?? 0) + W[s.zone] + (typesOf(s).includes("land") && s.def?.supertypes?.includes("basic") ? -100 : 0)); }
  const ranked = [...scores].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  for (const [n] of ranked) if (p.options.some((o) => o.id === n)) return n;
  return undefined;
}

/**
 * The seat's answer to a "choose a creature type / basic land type / card type / card name / colour" decision, or undefined when the decision is something else
 * (an object, a player, a mode ...) or nothing in the position helps (the caller then keeps its ordinary default). `p` may be a Pending (its context names the source card).
 */
export function namedAnswer(p: PendingView, state: GameState, ctx: EngineContext, who: PlayerId): Choice | undefined {
  if ((p.kind !== "choose_option" && p.kind !== "choose_color") || p.options.length < 2 || p.min !== 1 || p.max !== 1) return undefined;
  const ids = p.options.map((o) => o.id);
  if (ids.some((i) => i.startsWith("#") || state.players.some((x) => x.id === i))) return undefined;
  const ask = `${p.prompt?.title ?? ""} ${p.prompt?.instruction ?? ""}`;
  const src = sourceOf(p, state);
  const has = (...xs: string[]) => xs.every((x) => ids.includes(x));
  const one = (id?: string): Choice | undefined => (id && ids.includes(id) ? { ids: [id] } : undefined);
  if (p.kind === "choose_color") {
    // a colour of mana to add / a colour to name: the colour the seat's cards need most (options are single colour letters)
    if (!ids.every((i) => LAND_FOR[i.toUpperCase()])) return undefined;
    const scores = colorScores(state, ctx, who, src.id);
    for (const k of [...scores.keys()]) if (!ids.some((i) => i.toUpperCase() === k)) scores.delete(k);
    const c = best(scores);
    return c ? { ids: [ids.find((i) => i.toUpperCase() === c)!] } : undefined;
  }
  if (/creature type/i.test(ask) && has("Elf", "Human")) return one(bestCreatureType(state, ctx, who, p));
  if (/basic land type/i.test(ask) && ids.length === 5 && has("Plains", "Island", "Swamp", "Mountain", "Forest")) {
    const c = best(colorScores(state, ctx, who, src.id));
    return one(c ? LAND_FOR[c] : undefined);
  }
  if (/card type/i.test(ask) && has("Creature", "Sorcery")) return one("Creature");
  if (/card name|name a card/i.test(ask) && ids.length > 100) return one(bestCardName(state, ctx, who, p, src.id));
  return undefined;
}
