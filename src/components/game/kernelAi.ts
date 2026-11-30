// A simple deterministic AI policy for seats of a kernel game: it picks ONE action out of the kernel's own legalActions list, so it can never try something
// illegal. The legacy brains (scoreLegalActions & co) speak the legacy action shapes and are not reused yet (plan phase 6); this is the slice heuristic:
//   decisions: defaultAnswer (opponent-first targets, "no" to pay-unless) | declare attackers: threat-based targets, attack-or-build restraint, spreading, grudges (kernel/ai/attack.ts)
//   declare blockers: block when the blocker survives or kills the attacker, or when the attack would be lethal | priority: land, then the most expensive
//   castable spell (never targets only its own side), then pass / advance.
import { resolve } from "@/kernel/engine/resolve";
import { defaultAnswer } from "@/kernel/observer/actions";
import { effectiveView, type LegalAction } from "@/kernel/engine/legal";
import { chooseDecision, planMain } from "@/kernel/ai/plan";
import { profileFromState, type DeckProfile } from "@/kernel/ai/profile";
import type { TableLedger } from "@/kernel/ai/table";
import { attackTargetScores, planAttack } from "@/kernel/ai/attack";
import { opponentWeights, threatTable } from "@/kernel/ai/threat";
import { freshLedger, observeTable } from "@/kernel/ai/table";
import { shouldCounter } from "@/kernel/ai/counter";
import { withPlannedPayment } from "@/kernel/ai/payment";
import type { ScriptEntry } from "@/kernel/ai/simulate";
import type { Action, Choice, EngineContext, GameState, PlayerId } from "@/kernel/engine/types";

const MAIN = ["precombat_main", "postcombat_main"];

export interface AiMemory {
  /** action ids that were refused this turn (never tried again) */
  banned: Set<string>;
  /** stack item ids this seat already answered with a response (at most one response per stack item: no response loops) */
  responded?: Set<string>;
  /** answers planned with the action just chosen (X, modes, targets, life payments), consumed by the decisions it opens */
  script?: ScriptEntry[];
  /** how often each action id was chosen this turn (an ability is not used more than twice a turn) */
  usage?: Record<string, number>;
  /** what this seat's own deck does (sacrifice outlets, recursion, payoffs, counters ...; kernel/ai/profile.ts), read once per game per seat (a memory may be shared by several AI seats): callers that reset the memory each turn carry it over (`freshMemory`) */
  profiles?: Record<PlayerId, DeckProfile>;
  /** what the players did to each other (attacks, damage, spells that targeted someone: kernel/ai/table.ts): attack pressure and grudges. One ledger per table (the controller shares one memory across AI seats); plain JSON, carried over every turn */
  table?: TableLedger;
}

/** a new per-turn memory that keeps the seat's deck profile */
export function freshMemory(prev?: AiMemory): AiMemory { return { banned: new Set(), ...(prev?.profiles ? { profiles: prev.profiles } : {}), ...(prev?.table ? { table: prev.table } : {}) }; }

function answerFor(a: LegalAction, state: GameState, ctx: EngineContext, seat: PlayerId, memory: AiMemory): Action | undefined {
  const p = a.pending;
  if (!p) return undefined;
  // 1. the answer planned together with the action that opened this decision (X, modes, targets, optional costs / life payments)
  const head = memory.script?.[0];
  if (head && head.kind === p.kind) { memory.script!.shift(); return { type: "answerDecision", player: seat, decisionId: p.id, choice: head.choice }; }
  memory.script = undefined;
  // 2. everything else the seat owns is decided by lookahead (targets, sacrifices, "may", "unless", picks); the commander replacement is always accepted
  if (/command zone/i.test(`${p.prompt?.title ?? ""} ${p.prompt?.instruction ?? ""}`) && p.kind === "choose_yes_no") return { type: "answerDecision", player: seat, decisionId: p.id, choice: { yes: true } };
  let choice: Choice | undefined;
  try { choice = chooseDecision(p, state, ctx, seat, undefined, opponentWeightsFor(state, ctx, seat, memory)); } catch { choice = undefined; }
  if (!choice) choice = defaultAnswer(p, state, seat);
  if (!choice && p.kind === "assign_mana" && p.mana) choice = { assign: { [p.mana.colors[0]]: p.mana.total } };
  if (!choice && p.kind === "assign_counters" && p.counters) {
    const first = Object.keys(p.counters.available)[0];
    choice = { assign: first ? { [first]: Math.min(p.counters.available[first], Math.max(p.counters.min, 0)) } : {} };
  }
  if (!choice) choice = p.cancellable ? { cancel: true } : { ids: [] };
  return { type: "answerDecision", player: seat, decisionId: p.id, choice };
}

/** how much each opponent counts in this seat's lookahead (kernel/ai/threat.ts): removal / bounce / steal aims at the dangerous player, and a player who is behind is left alone; undefined = every opponent alike (one opponent left) */
function opponentWeightsFor(state: GameState, ctx: EngineContext, seat: PlayerId, memory: AiMemory): Record<PlayerId, number> | undefined {
  try { return opponentWeights(threatTable(state, ctx, seat, memory.profiles?.[seat])); } catch { return undefined; }
}

function view(state: GameState, ctx: EngineContext, id: string) {
  try { return effectiveView(state, id, ctx); } catch { return undefined; }
}

/** The defender with the highest score (ties in the score are already broken by its hash term). */
export function pickDefender(pool: string[], scores: Record<PlayerId, number>): string {
  return [...pool].sort((x, y) => (scores[y] ?? -Infinity) - (scores[x] ?? -Infinity))[0];
}

/** Whom to attack, with which creatures, or nobody (kernel/ai/attack.ts: threat-based targeting, attack-or-build restraint, spreading, grudges, personality) */
function attackDeclaration(a: LegalAction, state: GameState, ctx: EngineContext, seat: PlayerId, memory: AiMemory): Action {
  const profile = memory.profiles?.[seat];
  const plan = planAttack(a, state, ctx, seat, { ...(memory.table ? { ledger: memory.table } : {}), ...(profile ? { profile } : {}) });
  // a declaration the engine refuses (an attack tax the seat cannot pay: "creatures can't attack you unless their controller pays ...") would be asked again for ever: try it, and send fewer attackers until it goes
  // creatures that must attack ("attacks each combat if able", goad) always stay in: first the planned declaration plus every required creature, then fewer optional attackers, then the
  // engine's own minimal declaration, then nobody; the last step cannot be refused, so the seat never asks again for ever
  const must = new Set(a.mustAttack ?? []);
  // the engine's minimal declaration names, for each required creature, a defender whose attack tax is payable (a taxed first defender would be refused)
  const minimal = a.action?.type === "declareAttackers" ? a.action.attackers : [];
  const defenderOf = (id: string): string | undefined => minimal.find((x) => x.id === id)?.defender ?? a.attackers?.find((x) => x.id === id)?.defenders[0];
  const planned = [...plan.attackers];
  for (const id of must) if (!planned.some((x) => x.id === id)) { const d = defenderOf(id); if (d) planned.push({ id, defender: d }); }
  const tryOk = (attackers: Array<{ id: string; defender: string }>): Action | undefined => {
    const action: Action = { type: "declareAttackers", player: seat, attackers };
    let ok = false;
    try { ok = !resolve(state, action, ctx).error; } catch { ok = true; }
    return ok ? action : undefined;
  };
  const optional = planned.filter((x) => !must.has(x.id));
  const forced = planned.filter((x) => must.has(x.id));
  for (let n = optional.length; n >= 0; n--) {
    const hit = tryOk([...forced, ...optional.slice(0, n)]);
    if (hit) return hit;
  }
  // the planned defender of a required creature may be taxed beyond the seat's means: send it where the engine says it can go, keep the optional attackers
  const forcedMoved = forced.map((x) => ({ id: x.id, defender: defenderOf(x.id) ?? x.defender }));
  for (let n = optional.length; n >= 0; n--) {
    const hit = tryOk([...forcedMoved, ...optional.slice(0, n)]);
    if (hit) return hit;
  }
  if (a.action) return a.action;
  return { type: "declareAttackers", player: seat, attackers: [] };
}

function blockDeclaration(a: LegalAction, state: GameState, ctx: EngineContext, seat: PlayerId): Action {
  const me = state.players.find((p) => p.id === seat);
  const attackers = (state.combat?.attackers ?? []).map((x) => ({ id: x.id, v: view(state, ctx, x.id), defender: (x as { defender?: string }).defender }));
  const incoming = attackers.filter((x) => x.defender === seat || x.defender === undefined).reduce((n, x) => n + Number(x.v?.power ?? 0), 0);
  const lethal = !!me && incoming >= me.life;
  const used = new Set<string>();
  const taken = new Set<string>();
  const blocks: Array<{ blocker: string; attacker: string }> = [];
  for (const b of a.blockers ?? []) {
    const bv = view(state, ctx, b.id);
    if (!bv) continue;
    const options = b.attackers.filter((id) => !taken.has(id)).map((id) => ({ id, v: view(state, ctx, id) })).filter((x) => x.v);
    const good = options.find((x) => Number(bv.toughness ?? 0) > Number(x.v!.power ?? 0) || Number(bv.power ?? 0) >= Number(x.v!.toughness ?? 0) && Number(x.v!.power ?? 0) <= Number(bv.power ?? 0) + 1);
    const pick = good ?? (lethal ? options[0] : undefined);
    if (!pick || used.has(b.id)) continue;
    used.add(b.id); taken.add(pick.id);
    blocks.push({ blocker: b.id, attacker: pick.id });
  }
  return legalBlockDeclaration(a, state, ctx, seat, blocks);
}

/**
 * The planned blocks, cut down to what the engine accepts: a block it refuses (menace: "must be blocked by two or more creatures", "can't be blocked except by ...", a
 * must-be-blocked requirement) would be asked again for ever. Each blocked attacker is tried with the plan so far; if one blocker is not enough (menace) a second free blocker
 * that may block it joins; otherwise that attacker stays unblocked. If the result is still refused, the engine's own minimal declaration, then no blocks (cannot be refused).
 */
export function legalBlockDeclaration(a: LegalAction, state: GameState, ctx: EngineContext, seat: PlayerId, planned: Array<{ blocker: string; attacker: string }>): Action {
  const mk = (blocks: Array<{ blocker: string; attacker: string }>): Action => ({ type: "declareBlockers", player: seat, blocks });
  const ok = (blocks: Array<{ blocker: string; attacker: string }>): boolean => { try { return !resolve(state, mk(blocks), ctx).error; } catch { return true; } };
  if (ok(planned)) return mk(planned);
  const accepted: Array<{ blocker: string; attacker: string }> = [];
  const busy = new Set<string>();
  for (const attacker of [...new Set(planned.map((p) => p.attacker))]) {
    const group = planned.filter((p) => p.attacker === attacker && !busy.has(p.blocker));
    if (!group.length) continue;
    const extras = [{ blocker: "", attacker }, ...(a.blockers ?? []).filter((b) => b.attackers.includes(attacker) && !busy.has(b.id) && !group.some((g) => g.blocker === b.id) && !planned.some((p) => p.blocker === b.id)).map((b) => ({ blocker: b.id, attacker }))];
    for (const extra of extras) {
      const add = extra.blocker ? [...group, extra] : group;
      if (ok([...accepted, ...add])) { accepted.push(...add); add.forEach((x) => busy.add(x.blocker)); break; }
    }
  }
  if (ok(accepted)) return mk(accepted);
  if (a.action && a.action.type === "declareBlockers") return a.action;
  return mk([]);
}

/** The one action `seat` takes now, or undefined when it has nothing legal (the caller stalls loudly). Pure: reads state, never mutates it. */
export function chooseAiAction(acts: LegalAction[], state: GameState, ctx: EngineContext, seat: PlayerId, memory: AiMemory = { banned: new Set() }): Action | undefined {
  if (!acts.length) return undefined;
  observeTable((memory.table ??= freshLedger()), state); // what the players did to each other (attack pressure, grudges)
  const first = acts[0];
  if (first.kind === "answerDecision") return answerFor(first, state, ctx, seat, memory);
  memory.script = undefined;
  if (first.kind === "declareAttackers") return attackDeclaration(first, state, ctx, seat, memory);
  if (first.kind === "declareBlockers") return blockDeclaration(first, state, ctx, seat);

  const counter = counterResponse(acts, state, ctx, seat, memory);
  if (counter) return counter;

  const mine = state.turn.active === seat;
  const emptyStack = state.stack.length === 0;
  if (mine && emptyStack && MAIN.includes(state.turn.phase)) {
    const land = acts.find((a) => a.kind === "playLand" && a.action && !memory.banned.has(a.id));
    if (land) return land.action;
    // lookahead: simulate each cast / activation (with its X, modes, targets, optional costs) and take the one that improves the position most; a no-op is never chosen
    const profile = ((memory.profiles ??= {})[seat] ??= profileFromState(state, ctx, seat));
    const plan = planMain(acts, state, ctx, seat, memory.banned, (memory.usage ??= {}), undefined, profile, opponentWeightsFor(state, ctx, seat, memory));
    if (plan) { memory.script = plan.script; memory.usage![plan.id] = (memory.usage![plan.id] ?? 0) + 1; return withPlannedPayment(plan.action, state, ctx, seat, plan.script); } // the payment is planned before the cast (kernel/ai/payment.ts)
  }
  if (mine && emptyStack) return { type: "advancePhase", player: seat };
  return acts.find((a) => a.kind === "passPriority")?.action ?? { type: "passPriority", player: seat };
}

/**
 * Responses (kept deliberately small and safe): when an OPPONENT's spell is the top of the stack and this seat holds a castable counterspell, cast it once
 * for that stack item (memory.responded caps it at one response per item, so a counter war cannot loop); anything else passes.
 */
function counterResponse(acts: LegalAction[], state: GameState, ctx: EngineContext, seat: PlayerId, memory: AiMemory): Action | undefined {
  const top = state.stack[state.stack.length - 1];
  if (!top || top.controller === seat || top.kind !== "spell" || !top.objectId) return undefined;
  const responded = (memory.responded ??= new Set());
  if (responded.has(top.id)) return undefined;
  let casterRel: number | undefined;
  try { const tt = threatTable(state, ctx, seat, memory.profiles?.[seat]); if (tt.ranking.length >= 2) casterRel = tt.byPlayer[top.controller]?.rel; } catch { casterRel = undefined; }
  const pick = acts.find((a) => {
    if (a.kind !== "castSpell" || !a.action || a.zone !== "hand" || !a.objectId || memory.banned.has(a.id)) return false;
    if (!a.targetOptions?.includes(top.objectId!)) return false;
    if (!view(state, ctx, a.objectId)?.abilities.some((x) => /\bcounter target (?:\w+ )*spell\b/i.test(x.text))) return false;
    return shouldCounter(state, ctx, seat, top, a.objectId, casterRel); // threat vs cost; soft counters only when the caster cannot pay (kernel/ai/counter.ts)
  });
  if (!pick) return undefined;
  responded.add(top.id);
  return pick.action && withPlannedPayment(pick.action, state, ctx, seat);
}

/**
 * The action chooseAiAction would take, when that is known WITHOUT the legal-action list (which costs a dry run of every candidate action: ~0.5-5 s on a big board, and
 * the AI asks for it at every priority pass of every phase). Only the windows where the policy can do nothing but pass / advance qualify: no open decision, no
 * declaration, not an own empty-stack main phase (planMain), and no opponent spell on top of the stack (a possible counterspell). Everything else returns undefined
 * and goes the normal way. Identical to the full path by construction (checked by kernelQuickAi.test.ts on whole games).
 */
export function quickAiAction(state: GameState, seat: PlayerId, memory: AiMemory = { banned: new Set() }): Action | undefined {
  if (state.gameOver || state.pending || state.combat?.expect || state.priority !== seat) return undefined;
  const me = state.players.find((p) => p.id === seat);
  if (!me || me.hasLost) return undefined;
  const mine = state.turn.active === seat;
  const emptyStack = state.stack.length === 0;
  if (mine && emptyStack && MAIN.includes(state.turn.phase)) return undefined;
  const top = state.stack[state.stack.length - 1];
  if (top && top.controller !== seat && top.kind === "spell" && top.objectId) return undefined;
  memory.script = undefined;
  return mine && emptyStack ? { type: "advancePhase", player: seat } : { type: "passPriority", player: seat };
}

export { attackTargetScores };
