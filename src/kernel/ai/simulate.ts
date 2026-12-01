// Lookahead for the kernel AI: "if I take this action, what does the position look like once the stack has resolved?" on a CLONE of the real state
// (resolve never touches its input). Pure and deterministic: no Math.random, no clock; the budget is a count of `resolve` calls (Work), not milliseconds,
// so the same state always gives the same choice. Sub-decisions the action opens (X, modes, targets, optional costs / life payments, yes-no, picks) are
// BRANCHED (a handful of sensible candidates each) when they belong to the acting seat, answered by a fast policy otherwise.
import { resolve } from "../engine/resolve";
import { defaultAnswer } from "../observer/actions";
import { effectiveViews } from "../engine/legal";
import { objectValue } from "./evaluate";
import { namedAnswer } from "./named";
import type { Action, Choice, DecisionKind, EngineContext, GameState, PendingView, PlayerId } from "../engine/types";

export interface Work { n: number; cap: number }
export interface ScriptEntry { kind: DecisionKind; choice: Choice }
export interface Leaf { state: GameState; script: ScriptEntry[]; settled: boolean }

const STEP_CAP = 60;
const isObj = (id: string): boolean => id.startsWith("#");

/**
 * Some player-targeting Auras are benefits, not curses. Their target choice happens before the
 * permanent exists on the battlefield, so the generic "prefer an opponent" policy cannot infer
 * that relationship from evaluation alone. Read the structured source ability from the live draft
 * instead of keying this exception to a card name.
 */
function playerTargetBenefitsController(p: PendingView, state: GameState, ctx: EngineContext): boolean {
  const draft = (p as PendingView & { ctx?: { t?: string; draft?: { sourceId?: string } } }).ctx?.draft;
  const source = draft?.sourceId ? state.objects[draft.sourceId] : undefined;
  const def = source ? ctx.cards(source.cardName) : undefined;
  return !!def?.kernel?.abilities.some((ability) => {
    if (ability.scripted?.handler === "additional_beginning_phase") return true;
    // These effects grant a delayed benefit to every target player. The ordinary position evaluator
    // cannot always value a card put on top of a hidden library, so keep the controller among the
    // legal targets instead of defaulting every seat to an opponent.
    return ability.steps?.some((step) => step.who === "target_player" && step.kind === "search_library");
  });
}

/** the options of a decision as things with an owner / value: objects by controller + value, players by life */
function ranked(p: PendingView, state: GameState, ctx: EngineContext, who: PlayerId, opp?: Record<PlayerId, number>): Array<{ id: string; own: boolean; value: number }> {
  return p.options.map((o) => {
    const id = o.id;
    // `opp` (threat.ts opponentWeights): what belongs to a dangerous opponent ranks higher as a target, what belongs to one who is behind ranks lower
    if (isObj(id)) { const ob = state.objects[id]; const own = !!ob && (ob.zone === "battlefield" ? ob.controller === who : ob.owner === who); return { id, own, value: objectValue(state, ctx, id) * (!own && ob ? (opp?.[ob.zone === "battlefield" ? ob.controller : ob.owner] ?? 1) : 1) }; }
    const pl = state.players.find((x) => x.id === id);
    return { id, own: id === who, value: pl ? (10 - pl.life / 10) * (id !== who ? (opp?.[id] ?? 1) : 1) : 0 };
  });
}

/** Fast deterministic answer (no lookahead): targets go to the other side's best, picks give up the least valuable, "may" yes, "unless" no. */
export function policyAnswer(p: PendingView, state: GameState, ctx: EngineContext, who: PlayerId, opp?: Record<PlayerId, number>): Choice {
  // "choose a creature type / land type / card type / card name / colour": a sensible pick from the seat's own cards instead of the first option alphabetically (named.ts)
  if (p.kind === "choose_option" || p.kind === "choose_color") { const named = namedAnswer(p, state, ctx, who); if (named) return named; }
  switch (p.kind) {
    case "choose_yes_no": return { yes: true };
    case "pay_unless": return { yes: false };
    case "choose_targets": case "cast_target_player": {
      const benefit = playerTargetBenefitsController(p, state, ctx) && p.options.some((option) => option.id === who);
      const r = ranked(p, state, ctx, who, opp).sort((a, b) => (benefit ? Number(b.own) - Number(a.own) : Number(a.own) - Number(b.own)) || b.value - a.value);
      const n = Math.max(p.min, Math.min(1, p.max));
      return { ids: r.slice(0, n).map((x) => x.id) };
    }
    case "choose_cards": {
      // Devour is optional and can take any number. Agents turn expendable creature tokens into
      // counters, but do not blindly eat real cards; humans receive this same decision as a picker.
      if (/^devour\b/i.test(p.prompt?.title ?? "")) {
        return { ids: p.options.map((option) => option.id).filter((id) => !!state.objects[id]?.token) };
      }
      const r = ranked(p, state, ctx, who).sort((a, b) => a.value - b.value);
      return { ids: r.slice(0, Math.max(p.min, 0)).map((x) => x.id) };
    }
    default: {
      const c = defaultAnswer(p, state, who);
      if (c) return c;
      if (p.kind === "assign_mana" && p.mana) return { assign: { [p.mana.colors[0]]: p.mana.total } };
      if (p.kind === "assign_counters" && p.counters) {
        const first = Object.keys(p.counters.available)[0];
        return { assign: first ? { [first]: Math.min(p.counters.available[first], Math.max(p.counters.min, 0)) } : {} };
      }
      return p.cancellable ? { cancel: true } : { ids: [] };
    }
  }
}

function thin<T>(xs: T[], k: number): T[] {
  if (xs.length <= k) return xs;
  if (k <= 1) return xs.slice(0, 1);
  const out: T[] = [];
  for (let i = 0; i < k; i++) out.push(xs[Math.round((i * (xs.length - 1)) / (k - 1))]);
  return [...new Set(out)];
}

function subsets(ids: string[], min: number, max: number, cap: number): string[][] {
  const out: string[][] = [];
  const rec = (start: number, cur: string[]) => {
    if (out.length >= cap) return;
    if (cur.length >= min && cur.length <= max && (cur.length > 0 || min === 0)) out.push([...cur]);
    if (cur.length >= max) return;
    for (let i = start; i < ids.length; i++) { cur.push(ids[i]); rec(i + 1, cur); cur.pop(); }
  };
  rec(0, []);
  return out;
}

/** Candidate answers of the acting seat for a decision, the policy answer first. Empty = not worth branching (use the policy). */
export function candidates(p: PendingView, state: GameState, ctx: EngineContext, who: PlayerId, weights?: Record<PlayerId, number>): Choice[] {
  if (p.numeric) {
    const lo = Math.max(p.min, 0), hi = Math.min(p.max < 0 ? 40 : p.max, 60);
    if (hi < lo) return [];
    const set = new Set<number>([hi, Math.floor((lo + hi) / 2), 1, 2, 3]);
    const views = effectiveViews(state, ctx, state.battlefield);
    for (const v of Object.values(views)) if (v.types.includes("creature") && v.toughness !== undefined) { set.add(Math.max(1, v.toughness)); set.add(Math.max(1, v.toughness) + 1); }
    for (const pl of state.players) if (pl.id !== who && !pl.hasLost && pl.life <= hi) set.add(Math.max(1, pl.life));
    let xs = [...set].filter((x) => x >= lo && x <= hi).sort((a, b) => a - b);
    if (xs.length > 1 && xs[0] === 0) xs = xs.slice(1); // 0 is almost always a no-op: only when nothing else is possible
    if (!xs.length) xs = [lo];
    return thin(xs, 8).map((number) => ({ number }));
  }
  const pol = policyAnswer(p, state, ctx, who, weights);
  // a named pick (creature type ...) is ONE sensible answer, not a branch over ~250 options
  if ((p.kind === "choose_option" || p.kind === "choose_color") && namedAnswer(p, state, ctx, who)) return [pol];
  const out: Choice[] = [pol];
  const add = (c: Choice) => { if (!out.some((x) => JSON.stringify(x) === JSON.stringify(c))) out.push(c); };
  const maxN = p.max < 0 ? p.options.length : p.max;
  switch (p.kind) {
    case "choose_yes_no": case "pay_unless": add({ yes: !pol.yes }); return out;
    case "choose_targets": case "cast_target_player": {
      const r = ranked(p, state, ctx, who, weights);
      const k = Math.max(p.min, Math.min(1, maxN));
      const opp = r.filter((x) => !x.own && isObj(x.id)).sort((a, b) => b.value - a.value);
      const mine = r.filter((x) => x.own && isObj(x.id)).sort((a, b) => b.value - a.value);
      const pls = r.filter((x) => !isObj(x.id)).sort((a, b) => Number(a.own) - Number(b.own) || b.value - a.value);
      if (pls.length === r.length && maxN > 1) {
        const opponents = pls.filter((x) => !x.own).map((x) => x.id);
        const self = pls.filter((x) => x.own).map((x) => x.id);
        if (opponents.length >= p.min) add({ ids: opponents.slice(0, maxN) });
        if (self.length && p.min > 0) add({ ids: [...self, ...opponents].slice(0, Math.max(p.min, 1)) });
        for (const ids of subsets(pls.map((x) => x.id), p.min, Math.min(maxN, pls.length), 16)) add({ ids });
        return out.slice(0, 16);
      }
      if (k <= 1) {
        for (const x of [...opp.slice(0, 2), ...pls.slice(0, 2), ...mine.slice(0, 2), ...opp.slice(2, 3), ...mine.slice(2, 3), ...pls.slice(2)]) add({ ids: [x.id] });
        if (p.min === 0) add({ ids: [] });
      } else {
        add({ ids: [...opp, ...pls, ...mine].slice(0, Math.min(maxN, r.length)).map((x) => x.id) });
        add({ ids: [...opp, ...pls, ...mine].slice(0, k).map((x) => x.id) });
        add({ ids: [...mine, ...pls, ...opp].slice(0, k).map((x) => x.id) });
        if (p.min === 0) add({ ids: [] });
      }
      return out.slice(0, 7);
    }
    case "choose_modes": {
      const ids = p.options.map((o) => o.id);
      for (const s of subsets(ids, p.min, maxN, 24)) add({ ids: s });
      return out.slice(0, 16);
    }
    case "choose_cards": case "choose_option": case "choose_cast_option": {
      if (p.repeatable) return [];
      const r = ranked(p, state, ctx, who, weights).sort((a, b) => a.value - b.value);
      const lo = Math.max(p.min, 0), hi = Math.min(maxN, r.length);
      const sizes = [...new Set([lo, hi])].filter((n) => n >= 0 && n <= r.length);
      if (hi === 1 && lo <= 1 && r.length <= 8) { for (const x of r) add({ ids: [x.id] }); if (lo === 0) add({ ids: [] }); return out; }
      for (const n of sizes) { add({ ids: r.slice(0, n).map((x) => x.id) }); add({ ids: r.slice(r.length - n).map((x) => x.id) }); }
      return out.slice(0, 5);
    }
    default: return [];
  }
}

/**
 * What one simulated engine step costs in the planner's work budget (`Work.cap` counts steps). A step's real cost grows with the table (every resolve clones the state and
 * re-reads every permanent; a stack item that stands for a batch of N identical triggers does N rounds), so on a huge board the same step budget would run for minutes
 * (seed 2006: ~1250 Scute Swarm tokens, 331 s for one decision). Up to 120 objects a step costs 1 (ordinary games plan exactly as before); beyond that the weight grows with the square of the excess (a step is ~O(size) and more steps are needed to see anything on a bigger table): 14 at 450 objects, 157 at 1250.
 * Deterministic (a function of the position, never of the clock), so replays and self-play stay reproducible.
 */
export function workWeight(s: GameState): number {
  let size = s.battlefield.length;
  for (const it of s.stack) size += Math.max(0, (it.count ?? 1) - 1);
  return size <= 120 ? 1 : 1 + Math.floor(((size - 120) ** 2) / 8000);
}

/**
 * True when resolving the stack from here is too expensive to simulate: a batch of N identical triggers runs N rounds, each of which reads every permanent
 * (N x battlefield engine work: one 800-trigger Scute Swarm batch on a 1250-permanent board is ~20 s). The planner stops there and treats the line as unsettled,
 * which it already ignores (never preferred), instead of playing it out.
 */
export function tooHeavyToResolve(s: GameState): boolean {
  let rounds = 1;
  for (const it of s.stack) rounds = Math.max(rounds, it.count ?? 1);
  return rounds > 1 && s.battlefield.length * rounds > 25000;
}

function step(s: GameState, a: Action, ctx: EngineContext, work: Work): GameState | undefined {
  work.n += workWeight(s);
  try { const r = resolve(s, a, ctx); return r.error ? undefined : r.state; } catch { return undefined; }
}

/**
 * Apply `action` on a clone and follow it through: sub-decisions (branched for `seat`, policy for others), then pass priority until the stack is empty.
 * Returns the end states (leaves) with the answers that led to each. `forced` replays a recorded script instead of branching (same kind order).
 */
export function explore(state: GameState, action: Action, ctx: EngineContext, seat: PlayerId, work: Work, opts: { maxLeaves?: number; branch?: boolean; forced?: ScriptEntry[]; opp?: Record<PlayerId, number> } = {}): Leaf[] {
  const leaves: Leaf[] = [];
  const branch = opts.branch !== false;
  const first = step(state, action, ctx, work);
  if (!first) return leaves;
  const walk = (s0: GameState, script0: ScriptEntry[], cap: number, forced: ScriptEntry[]): void => {
    let s = s0, script = script0, steps = 0;
    const fq = [...forced];
    for (;;) {
      if (steps++ > STEP_CAP || work.n >= work.cap) { leaves.push({ state: s, script, settled: false }); return; }
      const p = s.pending;
      if (p) {
        const owner = p.player;
        const view: PendingView = { ...p };
        if (fq.length && fq[0].kind === p.kind && owner === seat) {
          const c = fq.shift()!.choice;
          const r = step(s, { type: "answerDecision", player: owner, decisionId: p.id, choice: c }, ctx, work);
          if (!r) { leaves.push({ state: s, script, settled: false }); return; }
          s = r; script = [...script, { kind: p.kind, choice: c }]; continue;
        }
        const cands = owner === seat && branch && cap > 1 && !fq.length ? candidates(view, s, ctx, seat, opts.opp) : [];
        if (cands.length > 1) {
          const use = thin(cands, Math.min(cands.length, cap));
          const per = Math.max(1, Math.floor(cap / use.length));
          for (const c of use) {
            const r = step(s, { type: "answerDecision", player: owner, decisionId: p.id, choice: c }, ctx, work);
            if (r) walk(r, [...script, { kind: p.kind, choice: c }], per, []);
          }
          return;
        }
        const c = cands[0] ?? policyAnswer(view, s, ctx, owner, owner === seat ? opts.opp : undefined);
        let r = step(s, { type: "answerDecision", player: owner, decisionId: p.id, choice: c }, ctx, work);
        if (!r) r = step(s, { type: "answerDecision", player: owner, decisionId: p.id, choice: p.cancellable ? { cancel: true } : { ids: [] } }, ctx, work);
        if (!r) { leaves.push({ state: s, script, settled: false }); return; }
        if (owner === seat && cands[0]) script = [...script, { kind: p.kind, choice: c }];
        s = r;
        continue;
      }
      if (s.gameOver || s.combat?.expect || s.stack.length === 0) { leaves.push({ state: s, script, settled: true }); return; }
      if (!s.priority || tooHeavyToResolve(s)) { leaves.push({ state: s, script, settled: false }); return; }
      const r = step(s, { type: "passPriority", player: s.priority, fastForward: true }, ctx, work);
      if (!r) { leaves.push({ state: s, script, settled: false }); return; }
      s = r;
    }
  };
  walk(first, [], opts.maxLeaves ?? 8, opts.forced ?? []);
  return leaves;
}

/** The same position with every library in the opposite order: a cheap deterministic way to see whether an outcome depends on hidden information. */
export function withReversedLibraries(state: GameState): GameState {
  const s = structuredClone(state);
  for (const p of s.players) p.library.reverse();
  return s;
}
