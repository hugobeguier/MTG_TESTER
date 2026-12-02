// resolve(state, action, ctx) -> { state, events, pending?, error? }: the engine entry point.
// Pure and deterministic: the input state is cloned, never mutated; on any error the ORIGINAL state is returned.

import { protectedFrom } from "./protection";
import { legalActions } from "./legal";
import { phaseInFor } from "./phasing";
import type { Ability, Cost, ObjectFilter, Prompt, TargetSpec } from "../schema";
import { withCardDb } from "./carddb";
import { matchSimple, SIMPLE_EVENTS } from "./triggers6";
import { fixArticles, promptForMay, promptForOptionalAbility, promptForModes, promptForTarget, promptForX } from "../prompts";
import {
  abilitiesOf, alive, faceNames, printedAbilities, rawPrintedAbilities, apnap, chars, defOf, drawCards, emit, label, LoopDetected, makeLki, moveObject, NeedAsk, nextPlayer, obj, opponentsOf,
  parseManaCost, player, randInt, Reject, tick, tryObj, Unsupported, isSummoningSick, continuing, type Run
  , untapObject, morphCostOf, newObject, targetHooks, BESTOW_TARGET
} from "./core";
import { emitUnresolved, reportAbilityNotPerformed, reportCast } from "./unresolved";
import { autoTapFor, costString, isManualPayer, manaHooks, addMana, withTapBonus, manaAbilityActivatable, manaAbilityUsable, payManaAbilityCosts, payFromPool, phyrexianOptions, poolCovers, poolShortfall, productionOfAbility, settleCost, totalPotentialMana } from "./mana";
import { conditionFacts, evalPredicate, evalQuantity, matchesFilter, objectsMatching, resolveObjs, type QCtx } from "./query";
import { collapseQueue, sourceIdentity } from "./batchTriggers";
import { addCounters, changeLife, decide, discardCard, runExec, sacrificeObject, startExec, type AskSpec } from "./steps";
import { costCandidates, costCount, costNoun, costOptions, needsChoice, payChoiceCost, type ChoiceCost } from "./costs";
import { callTheSpiritDragonsSteps } from "./step10";
import { paySpec, type PaymentPlan } from "./payspec";
import { hostTargetCostReduction } from "./hosttargetcost";
import { umbraArmor } from "./umbra";
import { auraHostRestrictionBroken } from "./aurahost";
import { hostOf, invalidateIndex, landDrops, spellColoredReduction, spellCostDelta, targetCostExtras } from "./layers";
import { anyFirstStrike, applyDamage, blockersToDeclare, checkAssignment, declareAttackers, declareBlockers, gatherDamage, legalAttackers, newCombat } from "./combat";
import { abilityUnsupported, cardUnsupported, SUPPORTED_TRIGGER_EVENTS } from "./support";
import { unattachIllegal } from "./attach";
import { affinityReduction, hasImprovise, improviseCandidates, peekNextSpellGrants, takeNextSpellGrants } from "./castgrants";
import { askCommandZone, overCommanderLimit } from "./commander";
import { applyLegendRule } from "./legendrule";
import { checkCounterAnswer, counterCandidates, counterCount, counterSpec } from "./counters7";
import { addUnits, effectivePool, emptyPools, flushRiders, poolSize as manaPoolSize, type SpendCtx } from "./manapool";
import { clearRegenShields, regenerates } from "./regen";
import { ofOpponent, opponentIds, slotUsesX, targetBounds, totalMax } from "./targets7";
import { addDurable, expiryFor, consumePermission, expireDurable, hasFlag, permissionIdOf, permissionOptions, permissionsFor, delayeds } from "./durable";
import { isTopCard, mayPlayLandsFromGraveyard, refreshTopLookers, topPerms } from "./topcast";
import { abilityGrantsActive, cantCastCard, flashGrantCovers, playerCantCast, playerHas, withCharsEpoch } from "./layers";
import { castableFaces, isAdventureSpell, playableFaces } from "./faces";
import { leaveGame } from "./leave";
import { isSandboxAction, runSandbox } from "./sandbox";
import { MUTATE_TARGET, grantedMutate } from "./mutate";
import { addedSteps, baseChoices, isFreeOption, castTags, grantedBestow, grantedFree, grantedMorph, grantedTop, mandatoryExtras, optionalExtras, optionLabel, selectedOptions, spellExtraCosts, spellManaString } from "./castopts";
import type {
  Action, CardDef, CastInfo, Choice, DecisionOption, Draft, EngineContext, Exec, GameEvent, GameObject, GameState, Lki, ObjId, Part, PayInfo, Pending, PendingView, PlayerId,
  QueuedTrigger, ResolveResult, StackItem, TriggerContext
} from "./types";
import { isObjId } from "./types";
import type { Phase, Step, TriggerSpec } from "../schema";

const STEP_ORDER: Phase[] = [
  "untap", "upkeep", "draw", "precombat_main", "beginning_of_combat", "declare_attackers", "declare_blockers", "first_strike_damage", "combat_damage", "end_of_combat",
  "postcombat_main", "end_step", "cleanup"
];
const MAIN: Phase[] = ["precombat_main", "postcombat_main"];

export function viewOf(p: Pending | null): PendingView | undefined {
  if (!p) return undefined;
  const { ctx: _ctx, ...view } = p;
  return view;
}

export function resolve(state: GameState, action: Action, ctx: EngineContext): ResolveResult {
  if (state.pending?.ctx.t === "replay" && action.type === "answerDecision") return answerReplay(state, action, ctx);
  return runAction(state, action, ctx, [], 0);
}

/**
 * Runs one action. `answers` are the recorded answers to replacement-ordering questions of earlier attempts: when the
 * pipeline needs one more, NeedOrder aborts the run and the decision keeps (state, action, answers) so that answering
 * re-runs the very same action with one more answer (see replacements.ts).
 */
function runAction(state: GameState, action: Action, ctx: EngineContext, answers: Choice[], delivered: number): ResolveResult {
  const r: Run = { s: structuredClone(state), events: [], defs: withCardDb(ctx.cards, ctx.db), db: ctx.db, scanned: 0, answers, answerIdx: 0 };
  r.s.decisionSeq += answers.length; // decision ids stay unique across the questions of one replayed action
  try {
    dispatch(r, action);
    healAfterLoss(r);
    refreshTopLookers(r);
    return { state: r.s, events: r.events.slice(delivered), pending: viewOf(r.s.pending) };
  } catch (e) {
    if (e instanceof NeedAsk) {
      // the events emitted before the question are delivered NOW (the replay re-emits the same prefix; `delivered` skips it then)
      const s = structuredClone(state);
      s.decisionSeq += answers.length + 1;
      s.priority = null;
      s.pending = { ...e.spec, id: `d${s.decisionSeq}`, cancellable: false, ctx: { t: "replay", base: structuredClone(state), action, answers, delivered: r.events.length } };
      return { state: s, events: r.events.slice(delivered), pending: viewOf(s.pending) };
    }
    if (e instanceof Reject) return { state, events: [], error: e.toError() };
    if (e instanceof Unsupported && state.config.onUnsupported === "continue") {
      // last resort of continue mode (the per-step / per-ability handling missed it): the action is not performed, the state is untouched, the event says why
      const q: Run = { s: structuredClone(state), events: [], defs: r.defs, db: r.db, scanned: 0 };
      const sid = (action as { cardId?: string; sourceId?: string }).cardId ?? (action as { sourceId?: string }).sourceId;
      emitUnresolved(q, { source: sid && tryObj(q, sid) ? sid : undefined, needs: e.all, effect: "not_performed", clause: `${action.type}: ${e.message}` });
      return { state, events: q.events, pending: viewOf(state.pending) };
    }
    if (e instanceof Unsupported) return { state, events: [], error: { code: "unsupported", message: e.message, capability: e.all } };
    if (e instanceof LoopDetected) {
      const s = structuredClone(state);
      s.pending = null; s.priority = null;
      s.gameOver = { draw: true, reason: "Mandatory infinite loop: the game is a draw (CR 104.4b)" };
      s.loopWatch = undefined;
      return { state: s, events: [{ type: "loop_detected", seq: 0, message: `Mandatory infinite loop: the game is a draw (CR 104.4b). ${e.message}` }, { type: "game_over", seq: 1, draw: true, reason: s.gameOver.reason }], error: { code: "loop_detected", message: e.message } };
    }
    throw e;
  }
}

function answerReplay(state: GameState, a: Extract<Action, { type: "answerDecision" }>, ctx: EngineContext): ResolveResult {
  const pend = state.pending!;
  const fail = (code: "not_your_decision" | "wrong_decision" | "invalid_choice", message: string): ResolveResult => ({ state, events: [], error: { code, message } });
  if (pend.player !== a.player) return fail("not_your_decision", `the pending decision belongs to ${pend.player}`);
  if (pend.id !== a.decisionId) return fail("wrong_decision", `pending decision is ${pend.id}, not ${a.decisionId}`);
  if (a.choice.cancel) return fail("invalid_choice", "this decision cannot be cancelled");
  try {
    const d = decide({ kind: pend.kind, player: pend.player, prompt: pend.prompt, options: pend.options, min: pend.min, max: pend.max, repeatable: pend.repeatable, numeric: pend.numeric }, a.choice);
    if ("ask" in d) return fail("invalid_choice", "answer required");
  } catch (e) { if (e instanceof Reject) return fail(e.code as "invalid_choice", e.message); throw e; }
  const c = pend.ctx as Extract<Pending["ctx"], { t: "replay" }>;
  const res = runAction(c.base, c.action, ctx, [...c.answers, { ids: a.choice.ids, number: a.choice.number, yes: a.choice.yes }], c.delivered);
  if (res.error && res.error.code !== "loop_detected") return { state, events: [], error: res.error }; // keep the question open
  return res;
}

function dispatch(r: Run, a: Action): void {
  if (r.s.gameOver) throw new Reject("game_over", "the game is over");
  const p = r.s.players.find((x) => x.id === a.player);
  if (!p) throw new Reject("unknown_object", `unknown player ${a.player}`);
  if (p.hasLost) throw new Reject("game_over", `${a.player} has lost the game`);
  const shortcut = a.type === "resolveRounds" || a.type === "setLoopMarker"; // the loop shortcut is passing, not acting: it neither resets the loop watch nor the markers
  if (a.type !== "passPriority" && !shortcut && !(a.type === "answerDecision" && vacuousOrder(r.s.pending))) r.s.loopWatch = undefined; // somebody did something: a loop must run on passes alone
  if (!shortcut && a.type !== "passPriority" && a.type !== "answerDecision" && a.type !== "setBatchMarker" && a.type !== "sandboxMode") r.s.loopMarkers = undefined; // a real action withdraws every interrupt marker
  if (a.type === "answerDecision") return answer(r, a);
  if (a.type === "setLoopMarker") return setLoopMarker(r, a);
  if (a.type === "sandboxMode") return runSandbox(r, a, { castSpell, finish }); // the host's switch works even while a decision is open
  if (a.type !== "activateAbility" && a.type !== "untapForMana" && a.type !== "setBatchMarker") clearManaTaps(r); // anything but a mana tap (or its take-back) closes every take-back window
  // paying by hand (CR 601.2g-h, 117.3): while a `pay_mana` question is open (or a declaration waits for its tax) the player activates mana abilities / takes taps back
  if ((a.type === "activateAbility" || a.type === "untapForMana") && (r.s.pending ? r.s.pending.kind === "pay_mana" && r.s.pending.player === a.player : !!r.s.combat?.expect)) return payTap(r, a);
  if (r.s.pending) throw new Reject("decision_pending", `decision ${r.s.pending.id} for ${r.s.pending.player} must be answered first`);
  if (a.type === "declareAttackers") return doDeclareAttackers(r, a);
  if (a.type === "declareBlockers") return doDeclareBlockers(r, a);
  if (r.s.combat?.expect) {
    const ex = r.s.combat.expect;
    // advancePhase is "everyone passes": for the declaring player it means declaring nothing
    if (a.type === "advancePhase" && ex.kind === "attackers" && ex.player === a.player) return doDeclareAttackers(r, { type: "declareAttackers", player: a.player, attackers: [] });
    throw new Reject("declaration_pending", ex.kind === "attackers" ? `${ex.player} must declare attackers (declareAttackers, an empty list = no attack)` : `blockers must be declared by ${ex.players.join(", ")} (declareBlockers)`);
  }
  if (isSandboxAction(a)) return runSandbox(r, a, { castSpell, finish });
  if (r.s.priority !== a.player) throw new Reject("not_your_priority", `${a.player} does not have priority (${r.s.priority ?? "nobody"} does)`);
  switch (a.type) {
    case "castSpell": return castSpell(r, a);
    case "activateAbility": return activateAbility(r, a);
    case "untapForMana": return untapForMana(r, a);
    case "playLand": return playLand(r, a);
    case "passPriority": return passPriority(r, a.player, !!a.fastForward);
    case "setBatchMarker": return setBatchMarker(r, a);
    case "resolveRounds": return resolveRounds(r, a);
    case "advancePhase": return advancePhase(r, a.player);
    case "turnFaceUp": return turnFaceUp(r, a);
    case "unlockDoor": return unlockDoor(r, a);
    case "castPrepared": return castPrepared(r, a);
    default: throw new Reject("invalid_choice", `unknown action ${(a as { type: string }).type}`);
  }
}

// ================================================================ combat flow (rules in combat.ts)

/** Triggers, state-based actions, then priority: what every step does after its turn-based actions. */
function openPriority(r: Run, step: Phase): void {
  emit(r, { type: "begin_step", step, player: r.s.turn.active });
  if (step === "precombat_main") for (const id of [...r.s.battlefield]) { const o = r.s.objects[id]; if (o && o.controller === r.s.turn.active && chars(r, id).subtypes.some((s) => s.toLowerCase() === "saga")) addCounters(r, [id], "lore", 1); } // saga lore counters after the draw step
  if (step === "end_step" && r.s.monarch && r.s.monarch === r.s.turn.active) drawCards(r, r.s.monarch, 1); // the monarch draws at the beginning of their end step
  finish(r, undefined);
  if (!r.s.pending && !r.s.gameOver && !r.s.combat?.expect) { r.s.priority = r.s.turn.active; r.s.passes = []; }
}

function doDeclareAttackers(r: Run, a: Extract<Action, { type: "declareAttackers" }>): void {
  if (r.s.turn.phase !== "declare_attackers") throw new Reject("not_declaring", "attackers are declared in the declare attackers step");
  const n = declareAttackers(r, a);
  r.s.passes = [];
  if (n === 0) { enterStep(r, "end_of_combat"); return; } // 508.8: no attackers, no blockers and no damage
  openPriority(r, "declare_attackers");
}

function doDeclareBlockers(r: Run, a: Extract<Action, { type: "declareBlockers" }>): void {
  if (r.s.turn.phase !== "declare_blockers") throw new Reject("not_declaring", "blockers are declared in the declare blockers step");
  if (declareBlockers(r, a)) openPriority(r, "declare_blockers");
}

function runDamage(r: Run, which: "first" | "regular", assigned: Record<string, Record<string, number>>): void {
  const res = gatherDamage(r, which, assigned);
  if ("ask" in res) {
    setPending(r, res.ask.spec, { t: "combat_damage", which, assigned, attacker: res.ask.attacker });
    r.s.pending!.amounts = { total: res.ask.total, lethal: res.ask.lethal, trample: res.ask.trample };
    return;
  }
  applyDamage(r, which, res.items);
  openPriority(r, which === "first" ? "first_strike_damage" : "combat_damage");
}

// ================================================================ pending helpers

/**
 * Every decision that comes from a stack item / casting draft names the card (and ability) that asks, unless the card JSON's prompt already did:
 * the table shows the card header, art and "Card - kind" eyebrow from `prompt.source`. Face-down objects stay anonymous.
 */
function withAskingSource(r: Run, spec: AskSpec, ctx: Pending["ctx"]): AskSpec {
  const p = spec.prompt;
  if (!p) return spec;
  const c = ctx as { exec?: Exec; draft?: Draft };
  const id = c.exec?.env.source ?? c.draft?.sourceId;
  const ability = c.exec?.env.item.abilityId ?? c.draft?.abilityId;
  const o = id ? r.s.objects[id] : undefined;
  const card = p.source?.card ?? (o && !o.faceDown ? o.token?.name ?? o.cardName : undefined);
  if (!card) return spec;
  let title = fixArticles(p.title), instruction = fixArticles(p.instruction);
  // a title that merely repeats the instruction ("Choose target creature" twice) says neither which card asks nor what the choice is for
  const core = instruction.trim().replace(/[.:]+$/, "");
  if (title.trim().replace(/[.:]+$/, "") === core && !title.startsWith(`${card}:`)) { title = `${card}: ${core.charAt(0).toLowerCase()}${core.slice(1)}`; instruction = `${core} for ${card}.`; }
  return { ...spec, prompt: { ...p, title, instruction, source: { ...p.source, card, ...(ability && !p.source?.ability ? { ability } : {}) } } };
}

/** Options of one decision that carry the same label (two "Foundry Inspector" cards in different graveyards) get the owner and zone appended: "Foundry Inspector (Aminatou's graveyard)". */
export function disambiguateOptions(r: Run, spec: AskSpec): AskSpec {
  const counts = new Map<string, number>();
  for (const o of spec.options) counts.set(o.label, (counts.get(o.label) ?? 0) + 1);
  if (![...counts.values()].some((n) => n > 1)) return spec;
  const where = (id: string): string | undefined => {
    const o = r.s.objects[id];
    if (!o) return undefined;
    const who = label(r, o.zone === "battlefield" ? o.controller : o.owner);
    return o.zone === "battlefield" ? `${who} controls` : o.zone === "stack" ? `on the stack, ${who}` : `${who}'s ${o.zone}`;
  };
  const options = spec.options.map((o) => { const w = (counts.get(o.label) ?? 0) > 1 ? where(o.id) : undefined; return w ? { ...o, label: `${o.label} (${w})` } : o; });
  // still identical after adding owner and zone: leave the labels alone
  return options.some((o, i) => o !== spec.options[i]) ? { ...spec, options } : spec;
}

function setPending(r: Run, spec: AskSpec, ctx: Pending["ctx"], cancellable = false): void {
  spec = withAskingSource(r, disambiguateOptions(r, spec), ctx);
  r.s.priority = null;
  r.s.pending = { ...spec, id: `d${++r.s.decisionSeq}`, ctx, cancellable };
}

// ================================================================ targeting

function targetCtx(draft: Draft): QCtx { return { controller: draft.player, source: draft.sourceId, x: draft.x, cast: draft.cast, ...(draft.trigger?.eventObj ? { eventObj: draft.trigger.eventObj } : {}), ...(draft.trigger?.eventPlayer ? { eventPlayer: draft.trigger.eventPlayer } : {}) }; } // a trigger's targets can depend on its event (Scrap Trawler: "with lesser mana value" than the artifact that died)

function untargetable(r: Run, id: ObjId, by: PlayerId, source?: ObjId): boolean {
  const c = chars(r, id);
  return protectedFrom(r, id, source) || c.keywords.includes("shroud") || (c.keywords.includes("hexproof") && obj(r, id).controller !== by);
}

targetHooks.candidates = (r, spec, q, self) => targetCandidates(r, spec as TargetSpec, q as QCtx, self);
export function targetCandidates(r: Run, spec: TargetSpec, q: QCtx, selfSpell?: ObjId): string[] {
  const out: string[] = [];
  const f: ObjectFilter = spec.filter ?? {};
  if (spec.what === "ability") { // abilities on the stack; types:["spell"] adds spells ("target spell or ability"), targetsYouOrYourCreatures keeps those aimed at the chooser or a creature they control
    const withSpells = (f.types ?? []).includes("spell");
    const aimed = (i: StackItem) => i.parts.some((p) => Object.values(p.targets).some((ids) => ids.some((t) => t === q.controller || (tryObj(r, t)?.zone === "battlefield" && tryObj(r, t)!.controller === q.controller && chars(r, t).types.includes("creature")))));
    return r.s.stack.filter(i => (i.kind !== "spell" || withSpells) && (f.controller === "you" ? i.controller === q.controller : f.controller !== "opponent" || i.controller !== q.controller) && (!f.targetsYouOrYourCreatures || aimed(i))).map(i => (i.kind === "spell" ? i.objectId ?? i.id : i.id));
  }
  if (spec.what === "player" || spec.what === "any") for (const p of alive(r)) { if (f.controller === "opponent" && p.id === q.controller) continue; /* "target opponent" */ if (f.controller === "you" && p.id !== q.controller) continue; if (!hasFlag(r, p.id, "protection_everything") && (p.id === q.controller || !playerHas(r, p.id, "hexproof"))) out.push(p.id); }
  if (spec.what === "object" || spec.what === "any") {
    const zone = f.zone ?? ((f.types ?? []).includes("spell") ? "stack" : "battlefield");
    let ids = objectsMatching(r, { ...f, zone }, q);
    if (spec.what === "any") ids = ids.filter((id) => ["creature", "planeswalker"].some((t) => chars(r, id).types.includes(t)));
    out.unshift(...ids.filter((id) => id !== selfSpell && (zone !== "battlefield" || !untargetable(r, id, q.controller, q.source))));
  }
  return out;
}

function chosenAnswerSpec(r: Run, name: string, spec: TargetSpec, cands: string[], player: PlayerId, q: QCtx): AskSpec {
  const b = targetBounds(r, spec, q, cands.length);
  return {
    kind: "choose_targets", player, prompt: spec.prompt ?? promptForTarget(name, spec),
    options: cands.map((id) => ({ id, label: label(r, id) })), min: Math.min(b.min, cands.length), max: Math.min(b.max, cands.length)
  };
}

/** Constraints on the chosen targets as a whole ("each with a different mana value"). */
function checkTargetRules(r: Run, d: Draft): void {
  for (const part of d.parts ?? []) for (const st of part.steps) {
    if (st.kind === "reanimate" && st.differentManaValues && typeof st.target === "string") {
      const mvs = (part.targets[st.target] ?? []).map((id) => chars(r, id).mv);
      if (new Set(mvs).size !== mvs.length) throw new Reject("illegal_target", "the targets must have different mana values");
    }
  }
}

function featuresOk(r: Run, specs: TargetSpec[], draft: Draft): boolean {
  const q = targetCtx(draft);
  return specs.every((s) => s.perOpponent || targetBounds(r, s, q, 1).min === 0 || targetCandidates(r, s, q, draft.objectId).length >= targetBounds(r, s, q, 1).min);
}

// ================================================================ draft (cast / activate / trigger placement)

/** Mode memory of "choose one that hasn't been chosen this turn": ability key -> turn and mode ids (GameState.modeMemory). */
function modesSpent(r: Run, d: Draft): string[] {
  const m = abilityOfDraft(r, d)?.modes;
  if (!m?.repeatRestriction) return [];
  const e = r.s.modeMemory?.[`${d.sourceId}:${d.abilityId}`];
  return e && e.turn === r.s.turn.number ? e.ids : [];
}
function rememberModes(r: Run, d: Draft): void {
  if (!abilityOfDraft(r, d)?.modes?.repeatRestriction || !d.modeIds) return;
  const key = `${d.sourceId}:${d.abilityId}`;
  const mem = (r.s.modeMemory ??= {});
  mem[key] = { turn: r.s.turn.number, ids: [...modesSpent(r, d), ...d.modeIds] };
}

function abilityOfDraft(r: Run, d: Draft): Ability | undefined {
  const src = tryObj(r, d.sourceId);
  if (!src) return undefined;
  return abilitiesOf(r, src).find((a) => a.id === d.abilityId);
}

function cardName(r: Run, d: Draft): string { return label(r, d.sourceId); }

function costX(r: Run, d: Draft, a: Ability | undefined): boolean {
  if (d.kind === "spell") return parseManaCost(spellManaString(r, d)).x > 0 || spellExtraCosts(r, d).some((c) => JSON.stringify(c).includes('"ref":"X"'));
  return (a?.costs ?? []).some((c) => ("mana" in c && /\{X\}/.test(c.mana)) || JSON.stringify(c).includes('"ref":"X"'));
}

/** Runs the choice stages in order. Returns the ask spec when a decision is needed, else commits the item. */
function advanceDraft(r: Run, d: Draft, answerIn?: Choice): { ask: AskSpec; stage: "face" | "option" | "extras" | "gift" | "modes" | "targets" | "x" | "color" | "costs" | "phyrexian" | "counters" | "improvise" | "pay" } | "committed" {
  let answerLeft = answerIn;
  const name = cardName(r, d);
  const a = abilityOfDraft(r, d);

  // ---- face stage (modal double-faced / split cards): which face is cast; everything after reads that face
  if (d.kind === "spell" && !d.faceDone) {
    const card = obj(r, d.sourceId);
    const faces = castableFaces(defOf(r, card)!, card);
    const spec: AskSpec = { kind: "choose_cast_option", player: d.player, prompt: { title: `${name}: which face?`, instruction: "Choose the face to cast." }, options: faces.map((f) => ({ id: f, label: f })), min: 1, max: 1 };
    const dec = decide(spec, answerLeft);
    if ("ask" in dec) return { ask: dec.ask, stage: "face" };
    answerLeft = undefined;
    card.face = dec.ids[0];
    d.faceDone = true;
    d.abilityId = printedAbilities(r, card).find((x) => x.kind === "spell_effect")?.id ?? "";
    if (!d.sandbox && !d.ignoreTiming) checkSpellTiming(r, card, d.player, d.origin!.zone);
    return advanceDraft(r, d, answerLeft);
  }

  // ---- cast option stage (spells): HOW to cast it (normal / flashback / escape / alternative cost / from another zone), then the optional extras (kicker, gift, optional additional costs)
  if (d.kind === "spell" && !d.castChosen) {
    const card = obj(r, d.sourceId);
    const origin = d.sandbox ? "hand" : d.origin!.zone; // a debug cast offers the kicker / additional costs a hand cast would
    if (!d.castBaseDone) {
      const bases = baseChoices(r, card, d.player, origin, d.permSnap);
      if (!bases.length) throw new Reject("not_castable", `${name} cannot be cast from ${origin} right now`);
      let pick = bases[0];
      if (bases.length > 1) {
        const spec: AskSpec = {
          kind: "choose_cast_option", player: d.player, prompt: { title: `${name}: how do you want to cast it?`, instruction: "Choose how to cast this spell." },
          options: bases.map((b) => ({ id: b ? b.id : "normal", label: optionLabel(b, r, card) })), min: 1, max: 1
        };
        const dec = decide(spec, answerLeft);
        if ("ask" in dec) return { ask: dec.ask, stage: "option" };
        answerLeft = undefined;
        pick = bases.find((b) => (b ? b.id : "normal") === dec.ids[0])!;
      }
      d.castBase = pick ? pick.id : ""; d.castBaseDone = true;
    }
    if (!d.castExtrasDone) {
      const opts = optionalExtras(r, card, d.player, origin);
      if (opts.length) {
        const spec: AskSpec = {
          kind: "choose_cast_option", player: d.player, prompt: { title: `${name}: optional costs`, instruction: "Choose any optional costs to pay (kicker, gift, additional costs), or none." },
          options: opts.map((c) => ({ id: c.id, label: optionLabel(c, r, card) })), min: 0, max: opts.length
        };
        const dec = decide(spec, answerLeft);
        if ("ask" in dec) return { ask: dec.ask, stage: "extras" };
        answerLeft = undefined;
        d.castExtras = dec.ids;
      } else d.castExtras = [];
      d.castExtrasDone = true;
    }
    const gifts = (d.castExtras ?? []).filter((id) => optionalExtras(r, card, d.player, origin).find((c) => c.id === id)?.kind === "gift");
    if (gifts.length && !d.giftTo) {
      const opps = opponentsOf(r, d.player);
      if (opps.length === 1) d.giftTo = opps[0].id;
      else if (opps.length > 1) {
        const spec: AskSpec = { kind: "choose_option", player: d.player, prompt: { title: `${name}: promise a gift`, instruction: "Choose the opponent who receives the gift." }, options: opps.map((p) => ({ id: p.id, label: label(r, p.id) })), min: 1, max: 1 };
        const dec = decide(spec, answerLeft);
        if ("ask" in dec) return { ask: dec.ask, stage: "gift" };
        answerLeft = undefined;
        d.giftTo = dec.ids[0];
      }
    }
    d.castChosen = [...(d.castBase ? [d.castBase] : []), ...mandatoryExtras(r, card, d.player, origin).map((c) => c.id), ...(d.castExtras ?? [])];
  }

  // ---- modes
  if (a?.modes && !d.modeIds) {
    const m = a.modes;
    // "choose one that hasn't been chosen this turn" (Parapet Thrasher): the modes this source already chose this turn are not offered
    const spent = modesSpent(r, d);
    const feasible = m.options.filter((o) => !spent.includes(o.id) && featuresOk(r, o.targets ?? [], d));
    const repeatable = m.repeatable === true || m.distinct === false;
    if (feasible.length < m.choose.min && !(repeatable && feasible.length > 0)) throw new Reject("illegal_target", "no legal combination of modes (not enough legal targets)");
    const spec: AskSpec = {
      kind: "choose_modes", player: d.player, prompt: m.prompt ?? promptForModes(name, m),
      options: feasible.map((o) => ({ id: o.id, label: o.text })), min: m.choose.min, max: repeatable ? m.choose.max : Math.min(m.choose.max, feasible.length), repeatable
    };
    const dec = decide(spec, answerLeft);
    if ("ask" in dec) return { ask: dec.ask, stage: "modes" };
    answerLeft = undefined;
    d.modeIds = dec.ids;
    rememberModes(r, d);
  }
  if (!d.parts) {
    d.parts = a?.modes
      ? d.modeIds!.map((id) => { const o = a.modes!.options.find((x) => x.id === id)!; return { modeId: id, specs: o.targets ?? [], steps: o.steps, targets: {} } as Part; })
      : [{ specs: a?.targets ?? [], steps: a?.steps ?? [], targets: {} }];
    // a spell whose text the draft split into several spell_effect abilities (Rishkar's Expertise, Shamanic Revelation): every one of them happens, in order, as a part of its own
    if (d.kind === "spell" && a && !a.modes) {
      const o = obj(r, d.sourceId);
      for (const x of printedAbilities(r, o)) if (x.kind === "spell_effect" && x !== a && !x.modes && x.steps?.length && x.keyword?.name !== "enchant") d.parts.push({ specs: x.targets ?? [], steps: x.steps, targets: {} });
    }
  }

  if (d.kind === "spell" && d.castBase === "mutate") d.parts = [{ specs: [MUTATE_TARGET], steps: [], targets: {} }]; // mutate: "target non-Human creature you own" (mutate.ts)
  if (d.kind === "spell" && d.castBase === "bestow") d.parts = [{ specs: [BESTOW_TARGET], steps: [], targets: {} }]; // bestow: the spell is an Aura with "enchant creature"
  if (d.kind === "spell" && d.castBase) {
    const overload = selectedOptions(r, d).find(option => option.kind === "overload");
    if (overload?.effects?.replaceSteps) d.parts = [{ specs: [], steps: overload.effects.replaceSteps, targets: {} }];
  }

  // ---- X (asked BEFORE the targets when a target slot depends on it: "up to X targets", "mana value X or less")
  const xStage = (): { ask: AskSpec; stage: "x" } | undefined => {
    if (d.xChosen || !costX(r, d, a)) return undefined;
    if (a?.xFixed !== undefined) { d.x = evalQuantity(r, a.xFixed, targetCtx(d)); d.xChosen = true; return undefined; } // "X is the mana value of that card" (Prototype Portal): not chosen
    const base = d.kind === "spell" ? parseManaCost(spellManaString(r, d)) : parseManaCost((a!.costs ?? []).filter((c) => "mana" in c).map((c) => (c as { mana: string }).mana).join(""));
    const fixed = base.mv;
    let max = d.sandbox ? 20 : base.x > 0 ? Math.max(0, Math.floor((totalPotentialMana(r, d.player) - fixed) / Math.max(1, base.x))) : Infinity;
    // X that appears in a NON-mana cost (pay X life, sacrifice X creatures) is capped by what can pay it
    for (const c of d.kind === "spell" ? spellExtraCosts(r, d) : []) {
      if (!JSON.stringify(c).includes('"ref":"X"')) continue;
      if ("life" in c) max = Math.min(max, player(r, d.player).life);
      else if (needsChoice(c)) max = Math.min(max, costCandidates(r, c, { player: d.player, source: d.sourceId, x: 0 }).length);
    }
    for (const c of d.kind === "activated" ? a?.costs ?? [] : []) {
      if (!JSON.stringify(c).includes('"ref":"X"') || !needsChoice(c)) continue;
      max = Math.min(max, costCandidates(r, c as ChoiceCost, { player: d.player, source: d.sourceId, x: 0 }).length);
    }
    for (const c of d.kind === "activated" ? a?.costs ?? [] : []) if ("counters" in c && c.counters.remove && typeof c.counters.from === "object" && JSON.stringify(c.counters.count ?? 0).includes('"ref":"X"')) max = Math.min(max, counterCandidates(r, c.counters.kind, c.counters.from, { controller: d.player, source: d.sourceId, x: 0 }).reduce((n, x) => n + x.n, 0));
    for (const c of d.kind === "activated" ? a?.costs ?? [] : []) if ("loyalty" in c && JSON.stringify(c.loyalty).includes('"ref":"X"')) max = Math.min(max, obj(r, d.sourceId).counters.loyalty ?? 0); // "-X": at most the loyalty it has
    if (!Number.isFinite(max)) max = 0;
    const xz = a?.scripted?.handler === "x_cant_be_zero" ? a : d.kind === "spell" ? printedAbilities(r, obj(r, d.sourceId)).find((x) => x.scripted?.handler === "x_cant_be_zero") : undefined; // a spell: "Kicker {X}. X can't be 0." is its own ability
    const min = xz ? Number((xz.scripted!.params as { min?: number } | undefined)?.min ?? 1) : 0;
    const spec: AskSpec = { kind: "choose_x", player: d.player, prompt: a?.xPrompt ?? promptForX(name), options: [], min, max, numeric: true };
    const dec = decide(spec, answerLeft);
    if ("ask" in dec) return { ask: dec.ask, stage: "x" };
    answerLeft = undefined;
    d.x = dec.number; d.xChosen = true;
    return undefined;
  };
  if (d.parts.some((p) => p.specs.some(slotUsesX))) { const asked = xStage(); if (asked) return asked; }

  // ---- targets
  for (const part of d.parts) {
    for (const spec of part.specs) {
      // a conditional slot ("if this spell was kicked") exists only while its predicate holds when the spell is cast / the ability is put on the stack; the options chosen so far are known (castTags)
      if (spec.onlyIf && !evalPredicate(r, spec.onlyIf, { ...targetCtx(d), cast: d.cast ? { ...d.cast, paid: castTags(d, r) } : d.cast })) { part.targets[spec.id] = []; continue; }
      if (spec.id in part.targets) continue;
      // a reflexive step ("When you do, return target ...") chooses its own target while it resolves, not now
      if (part.steps.some((st) => st.reflexive && st.target === spec.id)) { part.targets[spec.id] = []; continue; }
      const q = targetCtx(d);
      let cands = targetCandidates(r, spec, q, d.objectId);
      // "each mode must target a different player" (Shadrix Silverquill): what an earlier mode targets is not offered again
      if (a?.modes?.distinctTargets) { const taken = d.parts.flatMap((x) => Object.values(x.targets).flat()); cands = cands.filter((c) => !taken.includes(c)); }
      if (spec.perOpponent) {
        // "for each opponent, up to one target ...": one question per opponent (in turn order), each limited to that opponent's candidates
        const acc = ((d.perOpp ??= {})[spec.id] ??= { done: [], picked: [] });
        for (const opp of opponentIds(r, d.player)) {
          if (acc.done.includes(opp)) continue;
          const mine = ofOpponent(r, cands, opp);
          const b = targetBounds(r, spec, q, mine.length);
          if (b.min > 0 && mine.length < b.min) throw new Reject("illegal_target", `no legal targets for ${spec.id} (${label(r, opp)})`);
          if (mine.length === 0) { acc.done.push(opp); continue; }
          const ask = chosenAnswerSpec(r, name, spec, mine, d.player, q);
          const dec = decide(ask, answerLeft);
          if ("ask" in dec) return { ask: dec.ask, stage: "targets" };
          answerLeft = undefined;
          acc.picked.push(...dec.ids); acc.done.push(opp);
        }
        part.targets[spec.id] = acc.picked;
        continue;
      }
      const b = targetBounds(r, spec, q, cands.length);
      if (b.min > 0 && cands.length < b.min) throw new Reject("illegal_target", `no legal targets for ${spec.id}`);
      if (cands.length === 0 || b.max === 0) { part.targets[spec.id] = []; continue; }
      const ask = chosenAnswerSpec(r, name, spec, cands, d.player, q);
      const dec = decide(ask, answerLeft);
      if ("ask" in dec) return { ask: dec.ask, stage: "targets" };
      answerLeft = undefined;
      part.targets[spec.id] = dec.ids;
    }
  }

  checkTargetRules(r, d);
  { const asked = xStage(); if (asked) return asked; }

  // ---- costs that need a choice (sacrifice another permanent, discard, exile from graveyard, tap other permanents...): asked before anything is paid
  const choiceCosts = d.kind === "activated" ? a?.costs : d.kind === "spell" ? spellExtraCosts(r, d) : undefined;
  if (choiceCosts) {
    for (const [i, c] of choiceCosts.entries()) {
      if (!needsChoice(c) || (d.costChoices && i in d.costChoices)) continue;
      const cx = { player: d.player, source: d.sourceId, x: d.x };
      const cands = costCandidates(r, c, cx);
      const n = costCount(r, c, cx);
      if (cands.length < n) throw new Reject("cannot_pay", `not enough objects to ${costNoun(c)} (need ${n}, have ${cands.length})`);
      if (cands.length === n) { (d.costChoices ??= {})[i] = [...cands]; continue; } // no choice to make
      const spec: AskSpec = {
        kind: "choose_cards", player: d.player,
        prompt: (c as { prompt?: Prompt }).prompt ?? { title: `${name}: pay a cost`, instruction: `Choose ${n} to ${costNoun(c)}.` },
        options: costOptions(r, cands), min: n, max: n
      };
      const dec = decide(spec, answerLeft);
      if ("ask" in dec) return { ask: dec.ask, stage: "costs" };
      answerLeft = undefined;
      (d.costChoices ??= {})[i] = dec.ids;
    }
  }

  // ---- improvise: tap artifacts to pay for generic mana (asked late, before the payment)
  if (d.kind === "spell" && !d.improviseDone && !d.sandbox) {
    d.improviseDone = true;
    const gcost = parseManaCost(spellManaString(r, d));
    const gen = gcost.generic + gcost.x * (d.x ?? 0); // an artifact pays for {1} of the whole generic cost, X included (CR 702.126a)
    const cands = hasImprovise(r, d.sourceId, d.grants) ? improviseCandidates(r, d.player) : [];
    if (cands.length && gen > 0) {
      const spec: AskSpec = { kind: "choose_cards", player: d.player, prompt: { title: `${name}: improvise`, instruction: `Choose any artifacts to tap; each pays for {1} (at most ${gen}).` }, options: cands.map((id) => ({ id, label: label(r, id) })), min: 0, max: Math.min(gen, cands.length) };
      const given = answerLeft ?? (d.improvisePreset ? { ids: d.improvisePreset } : undefined);
      const dec = decide(spec, given);
      if ("ask" in dec) { d.improviseDone = false; return { ask: dec.ask, stage: "improvise" }; }
      answerLeft = undefined;
      d.improvised = dec.ids;
    }
  }

  // ---- counters removed "from among" several permanents (Hopeful Initiate, Retribution of the Ancients): which counters, asked before anything is paid
  if (d.kind === "activated") for (const [i, c] of (a?.costs ?? []).entries()) {
    if (!("counters" in c) || !c.counters.remove || typeof c.counters.from !== "object" || (d.counterChoices && i in d.counterChoices)) continue;
    const cx = { controller: d.player, source: d.sourceId, x: d.x ?? 0 };
    const n = counterCount(r, c.counters, cx);
    const cands = counterCandidates(r, c.counters.kind, c.counters.from, cx);
    const total = cands.reduce((s, x) => s + x.n, 0);
    if (total < n) throw new Reject("cannot_pay", `not enough ${c.counters.kind} counters (need ${n}, have ${total})`);
    if (n === 0) { (d.counterChoices ??= {})[i] = {}; continue; }
    if (total === n || cands.length === 1) { (d.counterChoices ??= {})[i] = cands.length === 1 ? { [cands[0].id]: n } : Object.fromEntries(cands.map((x) => [x.id, x.n])); continue; } // nothing to decide
    const spec = counterSpec(r, d.player, (c as { prompt?: Prompt }).prompt ?? { title: `${name}: remove counters`, instruction: `Choose ${n} ${c.counters.kind} counter${n === 1 ? "" : "s"} to remove from among your permanents.` }, Object.fromEntries(cands.map((x) => [x.id, x.n])), n, n, (id) => label(r, id));
    if (!answerLeft) return { ask: spec, stage: "counters" };
    (d.counterChoices ??= {})[i] = checkCounterAnswer(spec, answerLeft);
    answerLeft = undefined;
  }

  // ---- Phyrexian mana: each symbol is a REAL choice (pay the color, or 2 life), asked before anything is paid
  const phySyms = phyrexianCosts(r, d, a);
  if (phySyms.some((c) => c.phyrexian?.length)) {
    const flat = phySyms.flatMap((c) => (c.phyrexian ?? []).map((_, i) => ({ cost: c, i })));
    d.phy ??= [];
    while (d.phy.length < flat.length) {
      const k = d.phy.length, { cost, i } = flat[k];
      const opts = phyrexianOptions(r, d.player, cost, d.phy, i);
      const sym = cost.phyrexian![i];
      if (!opts.mana && !opts.life) throw new Reject("cannot_pay", `cannot pay the Phyrexian mana symbol {${sym.join("/")}/P}`);
      const preset = d.phyPreset?.[k];
      let pick: "mana" | "life";
      if (opts.mana && opts.life) {
        const spec: AskSpec = { kind: "choose_option", player: d.player, prompt: { title: `${name}: Phyrexian mana`, instruction: `Pay {${sym.join("/")}/P} with the mana or with 2 life.` }, options: [{ id: "mana", label: `Pay {${sym.join("/")}}` }, { id: "life", label: "Pay 2 life" }], min: 1, max: 1 };
        const given = answerLeft ?? (preset ? { ids: [preset] } : undefined);
        const dec = decide(spec, given);
        if ("ask" in dec) return { ask: dec.ask, stage: "phyrexian" };
        answerLeft = undefined;
        pick = dec.ids[0] as "mana" | "life";
      } else {
        if (preset && preset !== (opts.mana ? "mana" : "life")) throw new Reject("invalid_choice", `${preset} is not a legal way to pay the Phyrexian symbol`);
        pick = opts.mana ? "mana" : "life";
      }
      d.phy.push(pick);
    }
  }

  // ---- paying by hand: the pool is all that pays; a short pool is a question (the player taps sources, or cancels), never an automatic tap
  if (paysByHand(r, d)) {
    const plan = paymentPlan(r, d, a);
    if (plan && !poolCovers(r, d.player, plan.need, plan.x, plan.ctx)) {
      // never ask for a payment that no amount of tapping could make: say so at once (nothing has happened yet)
      if (plan.need.mv + plan.need.x * plan.x > totalPotentialMana(r, d.player)) throw new Reject("cannot_pay", `cannot pay ${costString(plan.need, plan.x)}: your pool and untapped mana sources can make at most ${totalPotentialMana(r, d.player)} mana`);
      return { ask: paySpec(r, d.player, plan), stage: "pay" };
    }
  }

  commitDraft(r, d, a);
  return "committed";
}

/** The mana costs (parsed) a draft will pay, in payment order: a spell's total cost, or the mana costs of the activated ability. */
function phyrexianCosts(r: Run, d: Draft, a: Ability | undefined): ReturnType<typeof parseManaCost>[] {
  if (d.kind === "spell") return [parseManaCost(spellManaString(r, d))];
  return (a?.costs ?? []).filter((c): c is { mana: string } & Cost => "mana" in c).map((c) => parseManaCost((c as { mana: string }).mana));
}

function payMana(r: Run, pid: PlayerId, rawCost: ReturnType<typeof parseManaCost>, x: number, d: Draft, exclude: ObjId[] = [], ctx?: SpendCtx): void {
  const nPhy = rawCost.phyrexian?.length ?? 0;
  const used = d.phyUsed ?? 0;
  const phy = d.phy?.slice(used, used + nPhy);
  d.phyUsed = used + nPhy;
  const byHand = paysByHand(r, d);
  const { cost, life } = settleCost(r, pid, rawCost, phy, byHand ? [] : d.payWith);
  if (life > 0 && player(r, pid).life < life) throw new Reject("cannot_pay", "not enough life to pay the Phyrexian mana");
  if (payFromPool(r, pid, cost, x, ctx)) { if (life > 0) changeLife(r, undefined, pid, -life); return; }
  const allowTap = !byHand && (d.payWith !== undefined || d.autoPay !== false);
  if (!(allowTap && autoTapFor(r, pid, cost, x, d.payWith, exclude, ctx) && payFromPool(r, pid, cost, x, ctx))) throw new Reject("cannot_pay", "cannot pay the mana cost with the available mana");
  if (life > 0) changeLife(r, undefined, pid, -life);
}

/** "This ability costs {1} less for each ..." (Channel): the generic reduction of an activated ability. */
function abilityReduction(r: Run, d: Draft, a: Ability | undefined): number {
  const cr = a?.costReduction;
  if (a?.keyword?.name?.toLowerCase() === "equip" && !cr) return hostTargetCostReduction(r, d.player, "equip", (d.parts ?? []).flatMap((pp) => Object.values(pp.targets).flat()).filter(isObjId)); // Strong Back
  if (!cr) return 0;
  const q: QCtx = { controller: d.player, source: d.sourceId, x: d.x };
  if (cr.condition && !evalPredicate(r, cr.condition, q)) return 0;
  const per = cr.per ? objectsMatching(r, cr.per, q).length : 1;
  return Math.max(0, evalQuantity(r, cr.amount, q) * per);
}

function payAbilityCosts(r: Run, d: Draft, costs: Cost[], a?: Ability): { sacrificed: ObjId[]; lki: Record<ObjId, Lki>; spend?: SpendCtx } {
  const src = obj(r, d.sourceId);
  const paid = { sacrificed: [] as ObjId[], lki: {} as Record<ObjId, Lki> };
  let reduction = abilityReduction(r, d, a);
  for (const [ci, c] of costs.entries()) {
    if ("discard" in c && c.discard === "self") {
      // cycling / channel: discard this card from your hand as a cost
      if (src.zone !== "hand") throw new Reject("cannot_pay", `${label(r, src.id)} is no longer in your hand`);
      discardCard(r, d.player, src.id);
      if (/cycling$/.test(a?.keyword?.name.toLowerCase() ?? "")) { emit(r, { type: "cycle", id: src.id, player: d.player, x: d.x ?? 0 }); r.s.turnLog.push({ type: "cycle", id: src.id, player: d.player, ts: r.s.clock }); }
      continue;
    }
    if ("loyalty" in c) {
      const n = evalQuantity(r, c.loyalty, { controller: d.player, source: d.sourceId, x: d.x });
      const cur = src.counters.loyalty ?? 0;
      if (src.zone !== "battlefield") throw new Reject("cannot_pay", "the planeswalker is no longer on the battlefield");
      if (n < 0 && cur < -n) throw new Reject("cannot_pay", `${label(r, src.id)} has only ${cur} loyalty`);
      if (n !== 0) { src.counters.loyalty = cur + n; if (src.counters.loyalty === 0) src.counters.loyalty = 0; emit(r, { type: n > 0 ? "counter_added" : "counter_removed", id: src.id, kind: "loyalty", amount: Math.abs(n) }); }
      continue;
    }
    if (needsChoice(c)) {
      const ids = d.costChoices?.[ci] ?? [];
      Object.assign(paid.lki, payChoiceCost(r, c as ChoiceCost, ids, { player: d.player, source: d.sourceId, x: d.x }));
      if ("sacrifice" in c || ("tapOther" in c && a?.keyword?.name === "station")) paid.sacrificed.push(...ids);
      continue;
    }
    if ("exileFrom" in c && (c as unknown as { what: unknown }).what === "self") {
      if (src.zone !== "battlefield") throw new Reject("cannot_pay", "the source is no longer on the battlefield");
      moveObject(r, src.id, "exile"); emit(r, { type: "exiled", id: src.id });
      continue;
    }
    if ("sacrifice" in c && c.sacrifice === "self") paid.sacrificed.push(src.id);
    if ("unsupported" in c) throw new Unsupported("cost:unsupported");
    if ("mana" in c) {
      const pc = parseManaCost(c.mana);
      if (reduction > 0) { const g = Math.max(0, pc.generic - reduction); reduction -= pc.generic - g; pc.mv -= pc.generic - g; pc.generic = g; }
      const sp: SpendCtx = { abilitySource: d.sourceId, spent: [] };
      payMana(r, d.player, pc, d.x ?? 0, d, costs.some((k) => "tap" in k || ("sacrifice" in k && k.sacrifice === "self")) ? [d.sourceId] : [], sp);
      (paid as { spend?: SpendCtx }).spend = sp; // riders of mana spent on this ability (Sunken Palace) fire once it is on the stack
    } else if ("tap" in c) {
      if (src.zone !== "battlefield" || src.tapped) throw new Reject("cannot_pay", `${label(r, src.id)} is already tapped`);
      if (isSummoningSick(r, src)) throw new Reject("cannot_pay", `${label(r, src.id)} is summoning sick`);
      src.tapped = true; emit(r, { type: "tap", id: src.id, player: d.player });
    } else if ("sacrifice" in c) {
      if (src.zone !== "battlefield") throw new Reject("cannot_pay", "the source is no longer on the battlefield");
      r.s.turnLog.push({ type: "sacrifice", id: src.id, player: d.player, ts: r.s.clock });
      emit(r, { type: "sacrificed", id: src.id, player: d.player });
      moveObject(r, src.id, "graveyard");
      if (r.s.lki[src.id]) paid.lki[src.id] = r.s.lki[src.id];
    } else if ("life" in c) {
      const n = evalQuantity(r, c.life, { controller: d.player, source: d.sourceId, x: d.x });
      if (player(r, d.player).life < n) throw new Reject("cannot_pay", "not enough life");
      changeLife(r, undefined, d.player, -n);
    } else if ("counters" in c && typeof c.counters.from === "object" && c.counters.remove) {
      for (const [oid, k] of Object.entries(d.counterChoices?.[ci] ?? {})) {
        const o = tryObj(r, oid);
        if (!o || (o.counters[c.counters.kind] ?? 0) < k) throw new Reject("cannot_pay", `${label(r, oid)} no longer has the counters`);
        addCounters(r, [oid], c.counters.kind, -k);
      }
    } else if ("counters" in c) {
      const n = counterCount(r, c.counters, { controller: d.player, source: d.sourceId, x: d.x ?? 0 });
      const cur = src.counters[c.counters.kind] ?? 0;
      if (c.counters.remove && cur < n) throw new Reject("cannot_pay", `not enough ${c.counters.kind} counters`);
      src.counters[c.counters.kind] = cur + (c.counters.remove ? -n : n);
      if (src.counters[c.counters.kind] === 0) delete src.counters[c.counters.kind];
      emit(r, { type: c.counters.remove ? "counter_removed" : "counter_added", id: src.id, kind: c.counters.kind, amount: n });
    } else throw new Unsupported(`cost:${Object.keys(c)[0]}`);
  }
  return paid;
}

/** The mana cost of a spell as it is cast, before improvise: base cost (the chosen way), commander tax, targeting taxes, cost increases / reductions. Pure. */
function computeSpellCost(r: Run, d: Draft, src: GameObject): { cost: ReturnType<typeof parseManaCost>; tax: number; tx: ReturnType<typeof targetCostExtras>; delta: number; base: ReturnType<typeof parseManaCost> } {
  const pid = d.player;
  if (d.sandbox) return { cost: parseManaCost(""), tax: 0, tx: targetCostExtras(r, pid, []), delta: 0, base: parseManaCost("") }; // debug cast: every cost is waived
  const tax = d.origin?.zone === "command" ? 2 * (player(r, pid).commanderCasts[src.id] ?? 0) : 0;
  const base = parseManaCost(spellManaString(r, d));
  const cost = parseManaCost(spellManaString(r, d));
  cost.generic += tax; cost.mv += tax;
  const tx = targetCostExtras(r, pid, (d.parts ?? []).flatMap((pp) => Object.values(pp.targets).flat()).filter(isObjId));
  const delta = spellCostDelta(r, pid, src.id) + tx.generic - hostTargetCostReduction(r, pid, "aura_spell", (d.parts ?? []).flatMap((pp) => Object.values(pp.targets).flat()).filter(isObjId), src.id);
  if (delta) { const g = Math.max(0, cost.generic + delta); cost.mv += g - cost.generic; cost.generic = g; }
  for (const col of spellColoredReduction(r, pid, src.id)) if ((cost.colored[col] ?? 0) > 0) { cost.colored[col]--; cost.mv--; } // Morophon: only colored mana is reduced
  { const aff = affinityReduction(r, pid, d.grants); if (aff) { const g = Math.max(0, cost.generic - aff); cost.mv -= cost.generic - g; cost.generic = g; } }
  return { cost, tax, tx, delta, base };
}

/** `count` artifacts tapped for improvise pay for that much of the generic part (the X part is folded into the generic mana still to pay). */
function foldImprovise(cost: ReturnType<typeof parseManaCost>, count: number, x: number): void {
  const total = cost.generic + cost.x * x;
  const n = Math.min(count, total);
  cost.mv -= Math.min(n, cost.generic);
  cost.generic = total - n; cost.x = 0;
}

/** Does this draft pay by hand (the pool only; a short pool opens a `pay_mana` decision)? An explicit `payWith` / `autoPay: true` is the suggestion and still taps. */
const paysByHand = (r: Run, d: Draft): boolean => isManualPayer(r, d.player) && d.autoPay !== true && d.payWith === undefined;


/**
 * What the draft is about to pay in mana, as ONE cost (pool-only settling of hybrid / Phyrexian symbols): the shown total with its parts.
 * Pure: nothing is spent, `d` is not changed. undefined = nothing to pay.
 */
function paymentPlan(r: Run, d: Draft, a: Ability | undefined): PaymentPlan | undefined {
  if (d.sandbox) return undefined; // debug cast: nothing is paid
  const pid = d.player;
  const raws: Array<{ raw: ReturnType<typeof parseManaCost>; label: string }> = [];
  const parts: PayInfo["parts"] = [];
  let life = 0;
  let ctx: SpendCtx;
  const x = d.x ?? 0;
  const name = cardName(r, d);
  let what: string;
  if (d.kind === "spell") {
    const src = obj(r, d.sourceId);
    const { cost, tax, tx, delta, base } = computeSpellCost(r, d, src);
    const adj = cost.mv - base.mv - tax; // cost increases (+) and reductions (-), whatever their source
    const before = cost.generic + cost.x * x;
    if (d.improvised?.length) foldImprovise(cost, d.improvised.length, x);
    const waived = selectedOptions(r, d).find((c) => isFreeOption(c)); // CR 118.9c: only the mana cost is waived; taxes, increases and additional costs are still owed
    if (waived) parts.push({ label: `Mana cost waived${/:(.+)$/.test(waived.id) ? ` by ${label(r, /:(.+)$/.exec(waived.id)![1])}` : ""}`, cost: "{0}" });
    else parts.push({ label: "Mana cost", cost: costString(base, x) });
    if (tax) parts.push({ label: "Commander tax", cost: `{${tax}}` });
    if (adj !== 0 || delta !== 0) parts.push({ label: adj >= 0 ? "Cost increases" : "Cost reductions", cost: `${adj >= 0 ? "+" : "-"}{${Math.abs(adj || delta)}}` });
    if (d.improvised?.length) parts.push({ label: "Improvise", cost: `-{${Math.min(d.improvised.length, before)}}` });
    raws.push({ raw: cost, label: "spell" });
    for (const c of spellExtraCosts(r, d)) if ("mana" in c) { const pc = parseManaCost((c as { mana: string }).mana); raws.push({ raw: pc, label: "extra" }); parts.push({ label: "Additional cost", cost: costString(pc, x) }); }
    life += tx.life;
    ctx = { spell: d.objectId, spent: [] };
    what = `Cast ${name}`;
  } else {
    if (!a) return undefined;
    let reduction = abilityReduction(r, d, a);
    for (const c of a.costs ?? []) if ("mana" in c) {
      const pc = parseManaCost(c.mana);
      if (reduction > 0) { const g = Math.max(0, pc.generic - reduction); reduction -= pc.generic - g; pc.mv -= pc.generic - g; pc.generic = g; }
      raws.push({ raw: pc, label: "ability" });
      parts.push({ label: "Ability cost", cost: costString(pc, x) });
    }
    ctx = { abilitySource: d.sourceId, spent: [] };
    what = `Activate ${name}`;
  }
  if (!raws.length) return undefined;
  const need = parseManaCost("");
  let used = d.phyUsed ?? 0;
  for (const { raw } of raws) {
    const nPhy = raw.phyrexian?.length ?? 0;
    const phy = d.phy?.slice(used, used + nPhy);
    used += nPhy;
    const s = settleCost(r, pid, raw, phy, []);
    life += s.life;
    need.generic += s.cost.generic; need.mv += s.cost.mv; need.x += s.cost.x;
    for (const [k, n] of Object.entries(s.cost.colored)) need.colored[k] = (need.colored[k] ?? 0) + n;
  }
  return { need, x, life, parts, ctx, what };
}

function commitDraft(r: Run, d: Draft, a: Ability | undefined): void {
  const pid = d.player;
  // a delayed trigger outlives its source ("sacrifice it at end of combat" from a decayed token that already died): the object is only read by spells / activations
  const src = d.kind === "triggered" ? (tryObj(r, d.sourceId) as GameObject) : obj(r, d.sourceId);
  let spellCard: GameObject | undefined;
  let paidCosts: ReturnType<typeof payAbilityCosts> | undefined;
  let spend: SpendCtx | undefined;
  let paidInfo: Record<string, unknown> | undefined;

  if (d.kind === "spell") {
    spellCard = src;
    if (hasCondFlash(r, src) && !r.ignoreTiming && !d.ignoreTiming && !d.sandbox) {
      const c0 = chars(r, src.id), spellAb = printedAbilities(r, src).find((x) => x.kind === "spell_effect");
      const natural = c0.types.includes("instant") || c0.keywords.includes("flash") || flashGrantCovers(r, pid, src.id) || spellAb?.timing?.speed === "instant";
      const main = r.s.turn.active === pid && MAIN.includes(r.s.turn.phase) && r.s.stack.length === 0;
      const hitsCommander = (d.parts ?? []).some((pp) => Object.values(pp.targets).flat().some((t) => isObjId(t) && !!tryObj(r, t)?.isCommander));
      if (!natural && !main && !hitsCommander) throw new Reject("wrong_timing", `${c0.name} can only be cast at instant speed if it targets a commander`);
    }
    const { cost, tx, tax: cmdTax } = computeSpellCost(r, d, src);
    paidInfo = { mana: costString(cost, d.x ?? 0), ...(cmdTax > 0 ? { commanderTax: cmdTax } : {}), ...(tx.life > 0 ? { life: tx.life } : {}) }; // stack log: what was paid (the total after reductions / tax)
    if (tx.life > 0 && player(r, pid).life < tx.life) throw new Reject("cannot_pay", "not enough life to pay the additional cost of targeting that permanent");
    // improvise: each tapped artifact pays for {1} of the generic part
    if (d.improvised?.length) {
      for (const id of d.improvised) { const ao = tryObj(r, id); if (!ao || ao.tapped || ao.zone !== "battlefield") throw new Reject("cannot_pay", `${label(r, id)} cannot be tapped for improvise`); }
      const n = Math.min(d.improvised.length, cost.generic + cost.x * (d.x ?? 0));
      for (const id of d.improvised.slice(0, n)) { obj(r, id).tapped = true; emit(r, { type: "tap", id, player: pid, improvise: true }); }
      foldImprovise(cost, d.improvised.length, d.x ?? 0);
    }
    src.castX = d.x;
    if (d.grants?.length) takeNextSpellGrants(r, pid); // the grants are used up when the spell is really cast (cancelling keeps them)
    spend = { spell: d.objectId, spent: [] };
    payMana(r, pid, cost, d.x ?? 0, d, [], spend);
    if (d.cast) d.cast.spent = [...spend.spent];
    paidCosts = payAbilityCosts(r, d, spellExtraCosts(r, d));
    if (tx.life > 0) changeLife(r, undefined, pid, -tx.life);
    if (d.origin?.zone === "command" && !d.sandbox) player(r, pid).commanderCasts[src.id] = (player(r, pid).commanderCasts[src.id] ?? 0) + 1;
    const chosen = selectedOptions(r, d);
    if (chosen.some((c) => c.afterResolution === "exile")) src.exileInstead = true;
    for (const c of chosen) if (c.id.startsWith("freecast1:")) r.s.activations[`t:${c.id.slice(10)}:freecast`] = 1; // One with the Multiverse: once per turn
    for (const c of chosen) { if (c.id.startsWith("lifecast1:")) { const demon = tryObj(r, c.id.slice(10)); if (demon) r.s.activations[`t:${demon.id}:lifecast`] = demon.timestamp; } if (c.id.startsWith("grave1:")) r.s.activations[`t:${c.id.slice(7)}:grave1`] = 1; } // Demon of Fate's Design: once per battlefield incarnation per turn; Rivaz of the Claw: once per turn
    if (d.preparedFrom) { const pf = tryObj(r, d.preparedFrom); if (pf) { pf.prepared = undefined; invalidateIndex(r); } } // casting the copy ends the prepared state
    if (d.cast) { d.cast.paid = castTags(d, r); if (d.giftTo && chosen.some((c) => c.kind === "gift")) d.cast.giftTo = d.giftTo; src.cast = structuredClone(d.cast); }
    for (const id of d.castChosen ?? []) { const pid2 = permissionIdOf(id); if (pid2) consumePermission(r, pid2); } // a permission is used up when you cast with it
    const extraSteps = addedSteps(r, d);
    if (extraSteps.length && d.parts?.length) {
      const who = d.giftTo;
      const rewritten = extraSteps.map((st) => ({ ...st, ...(st.who === "opponent" ? { who: "that_player" as const } : {}) }));
      d.parts[0].steps = [...(who ? [{ kind: "__iter", player: who } as unknown as Step] : []), ...rewritten, ...d.parts[0].steps];
    }
  } else if (d.kind === "activated" && a) {
    paidCosts = payAbilityCosts(r, d, a.costs ?? [], a);
  }

  const key = `${d.sourceId}:${d.abilityId}`;
  if (d.kind === "activated" && a?.costs?.some((c) => "loyalty" in c)) {
    const loyaltyKey = `t:${src.id}:${src.timestamp}:loyalty`;
    r.s.activations[loyaltyKey] = (r.s.activations[loyaltyKey] ?? 0) + 1;
  } else if (d.kind === "activated" && a?.timing?.limit) {
    const lim = a.timing.limit;
    const k = (lim.per === "game" ? "g:" : "t:") + key;
    if ((r.s.activations[k] ?? 0) >= lim.count) throw new Reject("cannot_activate", `${label(r, d.sourceId)} can only be activated ${lim.count} time(s) per ${lim.per}`);
    r.s.activations[k] = (r.s.activations[k] ?? 0) + 1;
  }

  // "X is the greatest power among creatures you control as you cast this spell": quantities locked on cast are evaluated now and frozen into the steps
  for (const part of d.parts ?? []) {
    if (part.steps.some((st) => st.amountLockedOn === "cast" && st.amount !== undefined)) {
      const q = targetCtx(d);
      part.steps = part.steps.map((st) => (st.amountLockedOn === "cast" && st.amount !== undefined ? { ...st, amount: evalQuantity(r, st.amount as never, q) } : st));
    }
  }
  let itemParts = d.parts ?? [];
  // `Ability.optional` means the controller may decline the entire resolving ability. It cannot be
  // modeled by making only its first step optional: Estrid's Invocation would skip exile but still
  // execute the following return-from-exile step, resetting its permanent copy characteristics.
  // Keep the original parts (and their target maps) for logging, but move all their executable
  // steps behind one yes/no gate.
  if (a?.optional && itemParts.some((part) => part.steps.length > 0)) {
    const sequence = itemParts.flatMap((part, index) => [{ kind: "__part" as never, index } as Step, ...part.steps]);
    const gate = { kind: "__may_sequence" as never, steps: sequence, asker: d.player, prompt: a.prompt && !/^Do you want to use this ability\??$/.test(a.prompt.instruction) ? a.prompt : promptForOptionalAbility(label(r, d.sourceId), a.text) } as Step;
    itemParts = itemParts.map((part, index) => ({ ...part, steps: index === 0 ? [gate] : [] }));
  }
  const item: StackItem = {
    id: `s${r.s.nextId++}`, kind: d.kind, sourceId: d.sourceId, objectId: d.objectId, controller: pid, abilityId: d.abilityId,
    parts: itemParts, x: d.x ?? 0, cast: d.cast, trigger: d.trigger,
    ...(d.count && d.count > 1 ? { count: d.count, sources: d.sources } : {}),
    ...(paidCosts?.sacrificed.length ? { sacrificed: paidCosts.sacrificed, costLki: paidCosts.lki } : {})
  };
  r.s.stack.push(item);
  if (d.kind === "spell" && d.castBase === "bestow") { src.bestowed = true; invalidateIndex(r); }
  if (spend) flushRiders(r, pid, spend);
  else if (paidCosts?.spend?.riders?.length) flushRiders(r, pid, { ...paidCosts.spend, itemId: item.id }); // "when you spend this mana to ... activate an ability, copy that ability"
  r.s.passes = [];
  for (const part of item.parts) for (const ids of Object.values(part.targets)) for (const tid of ids) if (isObjId(tid)) emit(r, { type: "becomes_target", id: tid, by: item.objectId ?? item.id, player: pid });
  commitCrime(r, item, pid);
  // stack log (additive fields): which stack item this is, where it went, what it needs and what it cost
  const stackInfo = {
    item: item.id, depth: r.s.stack.length, x: item.x, ...(item.count ? { count: item.count } : {}),
    ...(item.parts.some((p) => p.modeId) ? { modes: item.parts.map((p) => p.modeId).filter((m): m is string => !!m) } : {}),
    ...(a?.text ? { text: a.text.replace(/\s+/g, " ").slice(0, 600) } : {})
  };
  if (d.kind === "triggered") {
    const qt = r.s.triggerQueue.find((t) => t.id === d.triggerId);
    r.s.triggerQueue = r.s.triggerQueue.filter((t) => t.id !== d.triggerId);
    const tc = d.trigger;
    emit(r, {
      type: "trigger_on_stack", source: d.sourceId, ability: d.abilityId, controller: pid, ...stackInfo,
      targets: item.parts.map((p) => p.targets),
      ...(tc?.eventObj ? { cause: tc.eventObj } : {}), ...(tc?.eventPlayer ? { causePlayer: tc.eventPlayer } : {}),
      ...(a?.trigger?.event ? { causeEvent: a.trigger.event } : {}),
      ...(a?.kind !== "triggered" ? { delayed: true, label: qt?.label } : {}),
      ...(qt?.ordered ? { ordered: true } : {})
    });
  } else if (d.kind === "spell") {
    const c = chars(r, src.id);
    emit(r, { type: "cast", id: src.id, player: pid, name: c.name, from: d.cast?.from, targets: item.parts.map((p) => p.targets), ...stackInfo, ...(src.isCopy ? { copy: true } : {}), ...(d.sandbox ? { sandbox: true } : {}), paid: { ...paidInfo, ...(d.cast?.spent?.length ? { spent: d.cast.spent } : {}), ...(paidCosts?.sacrificed.length ? { sacrificed: paidCosts.sacrificed } : {}) } });
    r.s.turnLog.push({ type: "cast", player: pid, id: src.id, name: c.name, types: c.types, ts: r.s.clock });
    if (!src.isCopy) ((r.s.castNames ??= {})[pid] ??= []).push(c.name);
    r.s.priorityAfter = pid;
  } else {
    emit(r, {
      type: "ability_activated", source: d.sourceId, ability: d.abilityId, player: pid, ...stackInfo, targets: item.parts.map((p) => p.targets),
      paid: { ...(a?.costs?.length ? { costs: a.costs.map((c) => ("mana" in c ? c.mana : "life" in c ? `${String(c.life)} life` : "tap" in c ? "{T}" : Object.keys(c)[0])) } : {}), ...(paidCosts?.sacrificed.length ? { sacrificed: paidCosts.sacrificed } : {}) }
    });
    r.s.priorityAfter = pid;
  }
  void spellCard;
}

function startDraft(r: Run, d: Draft, cancellable: boolean, answerIn?: Choice): void {
  const res = advanceDraft(r, d, answerIn);
  if (res === "committed") { finish(r); return; }
  setPending(r, res.ask, { t: "draft", draft: d, stage: res.stage }, cancellable);
}

// ================================================================ actions

function inMainWithEmptyStack(r: Run, pid: PlayerId): boolean {
  return r.s.turn.active === pid && MAIN.includes(r.s.turn.phase) && r.s.stack.length === 0;
}

function assertSupported(r: Run, o: GameObject, only?: Ability): void {
  if (continuing(r)) return; // continue mode never refuses: unresolved.ts reports what it cannot run and skips only that
  if (o.token) {
    const mine = only ? abilityUnsupported(only) : [];
    if (mine.length) throw new Unsupported(mine[0], `${o.token.name}: unsupported capability ${mine.join(", ")}`, mine);
    return;
  }
  const def = defOf(r, o)!;
  const sup = cardUnsupported(def);
  if (only) {
    const mine = abilityUnsupported(only);
    if (mine.length) throw new Unsupported(mine[0], `${def.name}: unsupported capability ${mine.join(", ")}`, mine);
    return;
  }
  if (sup.ok) return;
  if (r.s.config.lenient) {
    for (const x of sup.abilities) if (x.needs.length) emit(r, { type: "unsupported_ignored", card: def.name, ability: x.id, needs: x.needs });
    return;
  }
  throw new Unsupported(sup.all[0], `${def.name}: unsupported capability ${sup.all.join(", ")}`, sup.all);
}

function castSpell(r: Run, a: Extract<Action, { type: "castSpell" }>): void {
  const o = r.s.objects[a.cardId];
  if (!o) throw new Reject("unknown_object", `unknown card ${a.cardId}`);
  const permitted = permissionsFor(r, o, a.player).some((d) => d.permission!.allow.includes("spell"));
  if (o.owner !== a.player && !permitted) throw new Reject("not_owner", `${a.player} does not own ${label(r, o.id)}`);
  const p = player(r, o.owner); // the zone lists of the card's OWNER (a permission can let you cast an opponent's exiled card)
  const from = o.zone;
  const zoneOk = from === "stack" || from === "battlefield" ? false
    : (from === "hand" && p.hand.includes(o.id) && o.owner === a.player) || (from === "command" && p.command.includes(o.id) && !!o.isCommander && o.owner === a.player)
    // another zone only through a cast option (flashback, escape, "cast from your graveyard") or a granted permission
    || ((from === "graveyard" || from === "exile" || from === "library" || from === "hand") && (p[from] as ObjId[]).includes(o.id) && baseChoices(r, o, a.player, from).length > 0)
    // a debug cast (sandbox.ts): any card of your own in any of your own zones
    || (!!r.sandbox && o.owner === a.player && (from === "graveyard" || from === "exile" || from === "library" || from === "hand" || from === "command") && (p[from] as ObjId[]).includes(o.id));
  if (!zoneOk) throw new Reject("not_in_zone", `${label(r, o.id)} cannot be cast from ${o.zone} by ${a.player}`);
  const def = defOf(r, o)!;
  const c = chars(r, o.id);
  if (c.types.includes("land")) throw new Reject("not_castable", "lands are played, not cast");
  if (playerCantCast(r, a.player)) throw new Reject("wrong_timing", `${a.player} can't cast spells right now`);
  if (cantCastCard(r, o.id)) throw new Reject("wrong_timing", `${label(r, o.id)} can't be cast right now`);
  assertSupported(r, o);
  if (continuing(r)) reportCast(r, o.id); // the spell ability / cast options the engine cannot run: reported now, the spell is still cast
  // double-faced cards: a preset face is validated now; with several castable faces and none given, the draft asks and re-checks the timing for the chosen one
  // A granted miracle belongs to an Adventure card's permanent face, not its Adventure spell.
  // Rooms are different: either door is a castable half (CR 709.3), and the chosen half is the
  // designation the permanent receives as it enters. Collapsing every miracle to face 0 skipped
  // the Room face prompt and left o.face unset, so the Room entered with both doors locked.
  const castFaces = castableFaces(def, o);
  const faces = a.preparedFrom && a.face ? [a.face] : r.castingMiracle && def.layout === "adventure" ? castFaces.slice(0, 1) : castFaces; // a prepared permanent's spell copy is cast as the other face whatever the card's layout
  if (a.face !== undefined) { if (!faces.includes(a.face)) throw new Reject("invalid_choice", `"${a.face}" is not a face of ${def.name} that can be cast (${faces.join(", ")})`); o.face = a.face; }
  const deferTiming = faces.length > 1 && a.face === undefined;
  if (!deferTiming) checkSpellTiming(r, o, a.player, from);
  const spellAbility = printedAbilities(r, o).find((x) => x.kind === "spell_effect");

  const permSnap = [...permissionOptions(r, o), ...grantedTop(r, o), ...grantedFree(r, o), ...grantedMorph(r, o), ...grantedBestow(r, o), ...grantedMutate(r, o)]; // read BEFORE the card moves: a permission names the object as it is now (a top-of-library permission needs it still on top)
  const index = (p[from as "hand" | "command"] as ObjId[]).indexOf(o.id);
  const faceChosen = a.face !== undefined || faces.length <= 1;
  (p[from as "hand" | "command"] as ObjId[]).splice(index, 1);
  void permitted;
  o.zone = "stack"; o.timestamp = tick(r);
  const draft: Draft = {
    kind: "spell", player: a.player, sourceId: o.id, objectId: o.id, abilityId: spellAbility?.id ?? "",
    cast: { turn: r.s.turn.number, phase: r.s.turn.phase, activePlayer: r.s.turn.active, from, caster: a.player },
    origin: { zone: from, index }, ...(r.ignoreTiming ? { ignoreTiming: true } : {}), ...(a.preparedFrom ? { preparedFrom: a.preparedFrom } : {}), payWith: a.payWith, autoPay: a.autoPay, permSnap, faceDone: faceChosen
  };
  if (a.x !== undefined) { draft.x = a.x; draft.xChosen = true; }
  if (a.phyrexian) draft.phyPreset = [...a.phyrexian];
  if (a.improvise) draft.improvisePreset = [...a.improvise];
  { const g = peekNextSpellGrants(r, a.player); if (g.length) { draft.grants = g; o.castGrants = g; } }
  if (r.sandbox) { draft.sandbox = true; draft.castBase = ""; draft.castBaseDone = true; draft.permSnap = []; if (a.extras !== undefined) { draft.castExtras = [...a.extras]; draft.castExtrasDone = true; } }
  else presetOptions(r, draft, o, a);
  preapply(r, draft, a);
  startDraft(r, draft, true);
}

/** castSpell shortcuts for the option stage: validated exactly like answers. */
function presetOptions(r: Run, d: Draft, card: GameObject, a: Extract<Action, { type: "castSpell" }>): void {
  const origin = d.origin!.zone;
  if (a.option !== undefined) {
    const bases = baseChoices(r, card, d.player, origin, d.permSnap);
    const hit = bases.find((b) => (b ? b.id : "normal") === (a.option === "" ? "normal" : a.option));
    if (!hit && hit !== null) throw new Reject("invalid_choice", `"${a.option}" is not a legal way to cast this spell (${bases.map((b) => (b ? b.id : "normal")).join(", ")})`);
    d.castBase = hit ? hit.id : ""; d.castBaseDone = true;
  }
  if (a.extras !== undefined) {
    const legal = optionalExtras(r, card, d.player, origin).map((c) => c.id);
    for (const id of a.extras) if (!legal.includes(id)) throw new Reject("invalid_choice", `"${id}" is not an optional cost of this spell (${legal.join(", ") || "none"})`);
    if (new Set(a.extras).size !== a.extras.length) throw new Reject("invalid_choice", "optional costs must be distinct");
    d.castExtras = [...a.extras]; d.castExtrasDone = true;
  }
}

/** "You may cast this spell as though it had flash if it targets a commander" (Timely Ward): the timing is provisional until the targets are chosen (see commitDraft). */
const hasCondFlash = (r: Run, o: GameObject): boolean => printedAbilities(r, o).some((x) => x.scripted?.handler === "flash_if_targets_commander");

function checkSpellTiming(r: Run, o: GameObject, pid: PlayerId, from: string): void {
  if (r.ignoreTiming) return;
  const c = chars(r, o.id);
  const spellAbility = printedAbilities(r, o).find((x) => x.kind === "spell_effect");
  const instantSpeed = c.types.includes("instant") || c.keywords.includes("flash") || hasCondFlash(r, o) || flashGrantCovers(r, pid, o.id) || spellAbility?.timing?.speed === "instant" || spellAbility?.timing?.speed === "flash";
  if (!instantSpeed && !(r.s.turn.active === pid && MAIN.includes(r.s.turn.phase) && (r.s.stack.length === 0 || (o.zone === "stack" && r.s.stack.length === 0)))) throw new Reject("wrong_timing", `${c.name} can only be cast during your main phase with an empty stack`);
  const q: QCtx = { controller: pid, source: o.id };
  for (const pr of spellAbility?.timing?.only ?? []) if (!evalPredicate(r, pr, { ...q, cast: { turn: r.s.turn.number, phase: r.s.turn.phase, activePlayer: r.s.turn.active, from: from as never, caster: pid } })) throw new Reject("wrong_timing", `${c.name}: timing restriction not met`);
}

/** Apply modes/targets given inside the action itself (shortcut for adapters/tests); validated like an answer. */
function preapply(r: Run, d: Draft, a: { modes?: string[]; targets?: Record<string, string[]> }): void {
  const ab = abilityOfDraft(r, d);
  if (a.modes && ab?.modes) {
    const m = ab.modes;
    const repeatable = m.repeatable === true || m.distinct === false;
    const spec: AskSpec = { kind: "choose_modes", player: d.player, prompt: { title: "", instruction: "" }, options: m.options.map((o) => ({ id: o.id, label: o.text })), min: m.choose.min, max: m.choose.max, repeatable };
    const dec = decide(spec, { ids: a.modes });
    if ("ask" in dec) return;
    if (dec.ids.some((id) => modesSpent(r, d).includes(id))) throw new Reject("invalid_choice", "that mode was already chosen this turn");
    d.modeIds = dec.ids;
    rememberModes(r, d);
    d.parts = dec.ids.map((id) => { const o = m.options.find((x) => x.id === id)!; return { modeId: id, specs: o.targets ?? [], steps: o.steps, targets: {} } as Part; });
  } else if (a.modes) throw new Reject("invalid_choice", "this ability has no modes");
  if (a.targets) {
    if (!d.parts) d.parts = [{ specs: ab?.targets ?? [], steps: ab?.steps ?? [], targets: {} }];
    const used = new Set<string>();
    for (const [specId, ids] of Object.entries(a.targets)) {
      const part = d.parts.find((p, i) => p.specs.some((s) => s.id === specId) && !(specId in p.targets) && !used.has(`${i}:${specId}`));
      if (!part) throw new Reject("invalid_choice", `no target slot "${specId}"`);
      const spec = part.specs.find((s) => s.id === specId)!;
      const cands = targetCandidates(r, spec, targetCtx(d), d.objectId);
      const pb = targetBounds(r, spec, targetCtx(d), cands.length);
      if (ids.length < pb.min || ids.length > totalMax(r, spec, targetCtx(d), cands.length)) throw new Reject("illegal_target", `${specId}: choose ${pb.min}-${pb.max} target(s)`);
      for (const id of ids) if (!cands.includes(id)) throw new Reject("illegal_target", `${label(r, id)} is not a legal target for ${specId}`);
      part.targets[specId] = ids;
    }
  }
}

function activateAbility(r: Run, a: Extract<Action, { type: "activateAbility" }>): void {
  const src = r.s.objects[a.sourceId];
  if (!src) throw new Reject("unknown_object", `unknown object ${a.sourceId}`);
  const inPlay = src.zone === "battlefield";
  // on the battlefield the controller activates; an ability that works from your hand / graveyard (cycling, channel) is activated by the owner of the card
  if (inPlay ? src.controller !== a.player : src.owner !== a.player || !["hand", "graveyard", "exile", "command"].includes(src.zone)) throw new Reject("not_owner", `${a.player} does not control ${label(r, src.id)} (it is in ${src.zone})`);
  const ab = abilitiesOf(r, src).find((x) => x.id === a.abilityId);
  if (!ab) throw new Reject("unknown_ability", `${label(r, src.id)} has no ability ${a.abilityId}`);
  if (ab.kind !== "activated" && ab.kind !== "mana") throw new Reject("cannot_activate", `${a.abilityId} is not an activated ability`);
  if ((ab.zone ?? "battlefield") !== src.zone) throw new Reject("cannot_activate", `${a.abilityId} can only be activated from ${ab.zone ?? "the battlefield"}, not from ${src.zone}`);
  if (continuing(r) && reportAbilityNotPerformed(r, src.id, ab)) return; // an unsupported cost / target / timing / zone: the ability is NOT performed (nothing paid, nothing on the stack)
  assertSupported(r, src, ab);
  if (ab.kind === "mana") for (const pr of ab.timing?.only ?? []) if (!evalPredicate(r, pr, { controller: a.player, source: src.id })) throw new Reject("wrong_timing", "timing restriction not met"); // "Activate only if you control a Swamp" (Verges, Tainted lands) also binds a manual tap
  if (ab.kind === "mana") return activateMana(r, a.player, src, ab, a.color, undefined, undefined, undefined, a.autoPay);
  clearManaTaps(r); // a real ability: the take-back window of every earlier tap is over
  if (ab.scripted?.handler === "crew") return activateCrew(r, a, src, ab);
  const loyalty = (ab.costs ?? []).some((c) => "loyalty" in c);
  // Overwhelming Splendor: the enchanted player can't activate abilities that aren't mana abilities or loyalty abilities
  if (!loyalty && r.s.battlefield.some((id) => { const x = r.s.objects[id]; return !!x && x.attachedPlayer === a.player && abilitiesOf(r, x).some((y) => y.scripted?.handler === "enchanted_player_cant_activate_nonmana_nonloyalty_abilities"); })) throw new Reject("cannot_activate", "you can't activate abilities that aren't mana abilities or loyalty abilities");
  if (loyalty) {
    // 606.3: loyalty abilities are sorcery speed and only one per planeswalker each turn
    if (!chars(r, src.id).types.includes("planeswalker")) throw new Reject("cannot_activate", "only planeswalkers have loyalty abilities");
    if (!inMainWithEmptyStack(r, a.player)) throw new Reject("wrong_timing", "loyalty abilities can only be activated at sorcery speed");
    const limit = r.s.battlefield.some(id => r.s.objects[id].controller === a.player && abilitiesOf(r, r.s.objects[id]).some(ability => ability.scripted?.handler === "twice_loyalty")) ? 2 : 1;
    if ((r.s.activations[`t:${src.id}:${src.timestamp}:loyalty`] ?? 0) >= limit) throw new Reject("cannot_activate", `${label(r, src.id)} reached its loyalty activation limit this turn`);
  }
  if (ab.timing?.speed === "sorcery" && !inMainWithEmptyStack(r, a.player)) throw new Reject("wrong_timing", "this ability can only be activated at sorcery speed");
  if (ab.keyword?.name === "class_level" && (src.classLevel ?? 1) !== Number(ab.keyword.param) - 1) throw new Reject("cannot_activate", `${label(r, src.id)} is level ${src.classLevel ?? 1}: level ${String(ab.keyword.param)} can only be gained from level ${Number(ab.keyword.param) - 1}`); // CR 716.2b
  for (const pr of ab.timing?.only ?? []) if (!evalPredicate(r, pr, { controller: a.player, source: src.id })) throw new Reject("wrong_timing", "timing restriction not met");
  const draft: Draft = { kind: "activated", player: a.player, sourceId: src.id, abilityId: ab.id, payWith: a.payWith, autoPay: a.autoPay, ...(a.phyrexian ? { phyPreset: [...a.phyrexian] } : {}) };
  if (a.x !== undefined) { draft.x = a.x; draft.xChosen = true; }
  preapply(r, draft, a);
  startDraft(r, draft, true);
}

/**
 * Crew N (Vehicles): tap any number of untapped creatures you control with total power N or more, then the ability (the card's own steps: it becomes
 * an artifact creature until end of turn) goes on the stack. The tapping is the cost, chosen before the ability is put on the stack; tapping for a
 * cost ignores summoning sickness (302.6 only restricts the {T} symbol of the permanent itself).
 */
function activateCrew(r: Run, a: Extract<Action, { type: "activateAbility" }>, src: GameObject, ab: Ability, answer?: Choice): void {
  const n = Number(ab.keyword?.param ?? 0);
  const cands = r.s.battlefield.filter((id) => id !== src.id && r.s.objects[id].controller === a.player && !r.s.objects[id].tapped && chars(r, id).types.includes("creature"));
  const power = (id: ObjId) => Math.max(0, chars(r, id).power ?? 0);
  if (cands.reduce((s, id) => s + power(id), 0) < n) throw new Reject("cannot_activate", `not enough creatures to crew ${label(r, src.id)} (total power ${n} needed)`);
  const spec: AskSpec = { kind: "choose_cards", player: a.player, prompt: ab.prompt ?? { title: `${label(r, src.id)}: crew ${n}`, instruction: `Choose untapped creatures you control with total power ${n} or more to tap.` }, options: costOptions(r, cands), min: 1, max: cands.length };
  const dec = decide(spec, answer);
  if ("ask" in dec) { setPending(r, dec.ask, { t: "draft", stage: "crew", draft: { kind: "activated", player: a.player, sourceId: src.id, abilityId: ab.id, payWith: a.payWith, autoPay: a.autoPay } }, true); return; }
  if (dec.ids.reduce((s, id) => s + power(id), 0) < n) throw new Reject("invalid_choice", `the chosen creatures have total power ${dec.ids.reduce((s, id) => s + power(id), 0)}, crew ${n} needs ${n}`);
  for (const id of dec.ids) { r.s.objects[id].tapped = true; emit(r, { type: "tap", id, player: a.player }); }
  emit(r, { type: "crewed", id: src.id, by: dec.ids });
  startDraft(r, { kind: "activated", player: a.player, sourceId: src.id, abilityId: ab.id, payWith: a.payWith, autoPay: a.autoPay }, true);
}

/** The steps of a mana ability (pain: "deals 1 damage to you") run right away, never on the stack (605.3b). */
function runManaSteps(r: Run, pid: PlayerId, src: GameObject, ab: Ability): void {
  const item: StackItem = { id: `m${r.s.nextId++}`, kind: "activated", sourceId: src.id, controller: pid, abilityId: ab.id, parts: [{ specs: [], steps: ab.steps ?? [], targets: {} }], x: 0 };
  const st = runExec(r, startExec(item));
  if (st.status === "ask") throw new Unsupported("mana:decision_in_mana_ability");
}
manaHooks.runSteps = runManaSteps;

function activateMana(r: Run, pid: PlayerId, src: GameObject, ab: Ability, color?: string, answer?: Choice, savedChoices?: Record<number, ObjId[]>, xIn?: number, autoPay?: boolean): void {
  if (!manaAbilityActivatable(r, src, ab)) throw new Reject("cannot_activate", `${label(r, src.id)} cannot produce mana right now (tapped or summoning sick)`);
  // "X mana in any combination of colors" paid for by "Tap X untapped tokens" (Hazel of the Rootbloom): X is chosen first, then what to tap, then the colors
  const variable = ab.mana?.produces.length === 1 && "anyColorAmount" in ab.mana.produces[0];
  let xv = xIn ?? 0;
  if (variable && xIn === undefined) {
    const tapCost = (ab.costs ?? []).find((c) => "tapOther" in c) as ChoiceCost | undefined;
    const maxX = tapCost ? costCandidates(r, tapCost, { player: pid, source: src.id, x: 0 }).length : 0;
    if (maxX < 1) throw new Reject("cannot_activate", `nothing to tap for ${label(r, src.id)}`);
    const spec: AskSpec = { kind: "choose_number", player: pid, prompt: ab.xPrompt ?? { title: `${label(r, src.id)}: choose X`, instruction: "Choose X: the number of untapped tokens to tap (and mana to add)." }, options: [], min: 1, max: maxX, numeric: true };
    const dec = decide(spec, answer);
    if ("ask" in dec) { setPending(r, dec.ask, { t: "draft", stage: "color", draft: { kind: "activated", player: pid, sourceId: src.id, abilityId: ab.id, costChoices: { ...(savedChoices ?? {}) }, x: undefined, xChosen: false } }, true); return; }
    xv = dec.number!;
    answer = undefined;
  }
  // costs that need a choice ("Sacrifice a creature"): asked before anything is paid, like any activated ability
  const choices: Record<number, ObjId[]> = { ...(savedChoices ?? {}) };
  const costs = ab.costs ?? [];
  for (const [i, c] of costs.entries()) {
    if (!needsChoice(c) || i in choices) continue;
    const cx = { player: pid, source: src.id, x: xv };
    const cands = costCandidates(r, c, cx), n = costCount(r, c, cx);
    if (cands.length < n) throw new Reject("cannot_activate", `nothing to ${costNoun(c)} for ${label(r, src.id)}`);
    if (cands.length === n) { choices[i] = [...cands]; continue; }
    const spec: AskSpec = { kind: "choose_cards", player: pid, prompt: (c as { prompt?: Prompt }).prompt ?? { title: `${label(r, src.id)}: choose`, instruction: `Choose ${n} to ${costNoun(c)}.` }, options: costOptions(r, cands), min: n, max: n };
    const dec = decide(spec, answer);
    if ("ask" in dec) { setPending(r, dec.ask, { t: "draft", stage: "color", draft: { kind: "activated", player: pid, sourceId: src.id, abilityId: ab.id, costChoices: choices, ...(variable ? { x: xv, xChosen: true } : {}) } }, true); return; }
    answer = undefined;
    choices[i] = dec.ids;
  }
  if (ab.scripted?.handler === "exert_and_haste_if_spent_on_creature_spell") { src.exerted = r.s.turn.number; emit(r, { type: "exerted", id: src.id }); } // Arena of Glory: exerted, it skips its controller's next untap step
  const askDraft = { t: "draft" as const, stage: "color" as const, draft: { kind: "activated" as const, player: pid, sourceId: src.id, abilityId: ab.id, costChoices: choices, ...(variable ? { x: xv, xChosen: true } : {}) } };
  const prod = variable ? ({ fixed: [] } as ReturnType<typeof productionOfAbility>) : productionOfAbility(r, pid, ab);
  let colors: string[];
  if (variable) {
    // X mana in any combination of colors: one split decision (assign_mana)
    const KEYS = ["W", "U", "B", "R", "G"];
    const spec: AskSpec = { kind: "assign_mana", player: pid, prompt: { title: `${label(r, src.id)}: choose the mana`, instruction: `Choose ${xv} mana in any combination of colors.` }, options: KEYS.map((c) => ({ id: c, label: c })), min: xv, max: xv, mana: { total: xv, colors: KEYS } };
    if (!answer) { setPending(r, spec, askDraft, true); return; }
    const asg = answer.assign ?? {};
    let sum = 0;
    for (const [c, v] of Object.entries(asg)) { if (!KEYS.includes(c)) throw new Reject("invalid_choice", `${c} is not a color of mana`); if (!Number.isInteger(v) || v < 0) throw new Reject("invalid_choice", "amounts must be whole numbers, 0 or more"); sum += v; }
    if (sum !== xv) throw new Reject("invalid_choice", `the amounts must add up to ${xv}, got ${sum}`);
    colors = KEYS.flatMap((c) => Array(asg[c] ?? 0).fill(c));
    answer = undefined;
  } else if ("fixed" in prod) colors = prod.fixed;
  else if ("alternatives" in prod) {
    // "Add {W}{W}, {W}{B}, or {B}{B}": the player picks one whole alternative
    let pick = color;
    if (!pick) {
      const spec: AskSpec = { kind: "choose_option", player: pid, prompt: { title: `${label(r, src.id)}: choose the mana`, instruction: "Choose which mana to add." }, options: prod.alternatives.map((alt) => ({ id: alt.join(""), label: alt.join("") })), min: 1, max: 1 };
      const dec = decide(spec, answer);
      if ("ask" in dec) { setPending(r, dec.ask, askDraft, true); return; }
      pick = dec.ids[0];
    }
    const alt = prod.alternatives.find((x) => x.join("") === pick);
    if (!alt) throw new Reject("invalid_choice", `${pick} is not something ${label(r, src.id)} can produce`);
    colors = alt;
  } else {
    let pick = color;
    if (!pick) {
      const spec: AskSpec = { kind: "choose_color", player: pid, prompt: { title: `${label(r, src.id)}: choose a color`, instruction: "Choose the color of mana to add." }, options: prod.choose.options.map((c) => ({ id: c, label: c })), min: 1, max: 1 };
      const dec = decide(spec, answer);
      if ("ask" in dec) { setPending(r, dec.ask, askDraft, true); return; }
      pick = dec.ids[0];
    }
    if (!prod.choose.options.includes(pick as never)) throw new Reject("invalid_choice", `${pick} is not a legal color for ${label(r, src.id)}`);
    colors = Array.from({ length: prod.choose.count }, () => pick!);
  }
  // a mana COST on the ability ("{W/B}, {T}: Add ..."): paid first, from the pool or by tapping other sources (never this one)
  for (const c of costs) if ("mana" in c) {
    const raw = parseManaCost(c.mana);
    const byHand = isManualPayer(r, pid) && autoPay !== true; // the {1} of a Signet comes from YOUR pool: tap another source first
    const { cost, life } = settleCost(r, pid, raw, undefined, byHand ? [] : undefined, [src.id]); // by hand only the pool counts; this permanent never pays its own ability
    const sctx = { abilitySource: src.id, spent: [] as never[] };
    if (life > 0 && player(r, pid).life < life) throw new Reject("cannot_pay", "not enough life to pay the Phyrexian mana");
    if (!payFromPool(r, pid, cost, 0, sctx) && !(!byHand && autoTapFor(r, pid, cost, 0, undefined, [src.id], sctx) && payFromPool(r, pid, cost, 0, sctx))) throw new Reject("cannot_pay", byHand ? `${label(r, src.id)} needs ${costString(raw)} from your mana pool: tap another source for it first` : "cannot pay the mana cost of this mana ability");
    if (life > 0) changeLife(r, undefined, pid, -life);
  }
  for (const c of costs) if ("life" in c) { // Hazel of the Rootbloom: "Pay 2 life" is part of the mana ability
    const n = evalQuantity(r, c.life, { controller: pid, source: src.id, x: xv });
    if (player(r, pid).life < n) throw new Reject("cannot_pay", "not enough life");
    changeLife(r, undefined, pid, -n);
  }
  for (const [i, c] of costs.entries()) if (needsChoice(c)) payChoiceCost(r, c as ChoiceCost, choices[i], { player: pid, source: src.id, x: xv });
  const tapBefore = { pool: manaPoolSize(r, pid), queue: r.s.triggerQueue.length, stack: r.s.stack.length };
  payManaAbilityCosts(r, src, ab, pid);
  const addedColors = prod.props ? colors : costs.some((c) => "tap" in c) ? withTapBonus(r, pid, colors as never, src.id) : colors;
  if (prod.props) addUnits(r, pid, colors as never, prod.props, src.id); else addMana(r, pid, costs.some((c) => "tap" in c) ? withTapBonus(r, pid, colors as never, src.id) : (colors as never), src.id);
  if (ab.steps?.length && !prod.props?.rider) runManaSteps(r, pid, src, ab);
  // Only a PURE tap can be taken back: the cost is just {T}, no rider / steps (pain, life, counters), no sacrifice or mana cost, nothing triggered, and the pool grew by exactly this mana.
  const pure = costs.length === 1 && "tap" in costs[0] && !ab.steps?.length && !prod.props && !ab.scripted?.handler && manaPoolSize(r, pid) - tapBefore.pool === addedColors.length && r.s.triggerQueue.length === tapBefore.queue && r.s.stack.length === tapBefore.stack;
  const me = player(r, pid);
  if (pure) (me.manaTaps ??= []).push({ source: src.id, colors: [...addedColors] as never }); else me.manaTaps = [];
  if (!r.s.pending) finish(r, /* keep priority */ pid);
}

/** Why `permanentId` cannot be untapped for mana right now (undefined: it can). Pure over the run: also used by legalActions. */
export function untapForManaProblem(r: Run, a: Extract<Action, { type: "untapForMana" }>): { code: "unknown_object" | "not_owner" | "cannot_untap"; message: string } | undefined {
  const o = tryObj(r, a.permanentId);
  if (!o || o.zone !== "battlefield") return { code: "unknown_object", message: `${a.permanentId} is not on the battlefield` };
  if (o.controller !== a.player) return { code: "not_owner", message: `${a.player} does not control ${label(r, o.id)}` };
  if (!o.tapped) return { code: "cannot_untap", message: `${label(r, o.id)} is not tapped` };
  const p = player(r, a.player);
  const tap = (p.manaTaps ?? []).find((t) => t.source === o.id);
  if (!tap) return { code: "cannot_untap", message: `${label(r, o.id)} was not tapped for mana just now (it entered tapped, was tapped for a cost or an effect, its mana was spent, or something was cast or activated since)` };
  const need: Record<string, number> = {};
  for (const c of tap.colors) need[c] = (need[c] ?? 0) + 1;
  for (const [c, n] of Object.entries(need)) if ((p.manaPool as Record<string, number>)[c] < n) return { code: "cannot_untap", message: `the mana ${label(r, o.id)} made is no longer in your pool` };
  return undefined;
}

function untapForMana(r: Run, a: Extract<Action, { type: "untapForMana" }>): void {
  const bad = untapForManaProblem(r, a);
  if (bad) throw new Reject(bad.code, bad.message);
  const o = obj(r, a.permanentId);
  const p = player(r, a.player);
  const tap = p.manaTaps!.find((t) => t.source === o.id)!;
  for (const c of tap.colors) p.manaPool[c as keyof typeof p.manaPool]--;
  p.manaTaps = p.manaTaps!.filter((t) => t !== tap);
  o.tapped = false;
  emit(r, { type: "mana_tap_retracted", player: a.player, id: o.id, colors: tap.colors });
}

/**
 * A mana tap (or its take-back) while paying by hand: during an open `pay_mana` question, or while a declaration waits (attack / block taxes are paid from the
 * pool). Only mana abilities that need no decision of their own (a color is given in `color`); the question is re-evaluated after every tap and the payment
 * is made as soon as the pool covers the cost.
 */
function payTap(r: Run, a: Extract<Action, { type: "activateAbility" | "untapForMana" }>): void {
  const inPay = r.s.pending?.kind === "pay_mana";
  const ex = r.s.combat?.expect;
  if (!inPay && ex && !(ex.kind === "attackers" ? [ex.player] : ex.players).includes(a.player)) throw new Reject("declaration_pending", "waiting for another player's declaration");
  const refuse = (why: string): never => { throw new Reject(inPay ? "decision_pending" : "declaration_pending", why); };
  if (a.type === "activateAbility") {
    const src = r.s.objects[a.sourceId];
    const ab = src ? abilitiesOf(r, src).find((x) => x.id === a.abilityId) : undefined;
    if (!ab || ab.kind !== "mana") return refuse(inPay ? "pay the cost (tap mana sources) or cancel first" : "declare first: only mana abilities can be activated now");
    const variable = ab.mana?.produces.length === 1 && "anyColorAmount" in ab.mana.produces[0];
    if (variable || (ab.costs ?? []).some((c) => needsChoice(c))) return refuse(`${label(r, src.id)} needs a decision of its own: activate it before casting`);
    let act = a;
    try {
      const pr = productionOfAbility(r, a.player, ab);
      // "any colour" / "W or U" / filter-land sources tapped while paying: no question can be opened (a payment is already pending), so the colour is picked for the
      // player: the one the unpaid part of the cost needs most (the options are already limited, e.g. to the commander's colour identity)
      if (!a.color && ("alternatives" in pr || ("choose" in pr && pr.choose.options.length > 1))) act = { ...a, color: helpfulColor(r.s.pending?.pay?.remaining ?? "", pr) };
    } catch (e) { if (e instanceof Reject) throw e; /* unsupported production: activateAbility reports it */ }
    activateAbility(r, act);
  } else untapForMana(r, a);
  if (inPay) {
    const p = r.s.pending!;
    r.s.pending = null;
    if (p.ctx.t === "draft") startDraft(r, p.ctx.draft, p.cancellable);
    else if (p.ctx.t === "exec") continueExec(r, p.ctx.exec);
    else if (p.ctx.t === "special") runSpecial(r, p.ctx.action);
    if ((r.s.pending as Pending | null)?.kind !== "pay_mana") clearManaTaps(r); // paid: the take-back window of the taps that paid is over
  } else if (!r.s.pending) { r.s.priority = null; r.s.priorityAfter = null; } // declaring: nobody holds priority yet
}

/** Which colour (or filter-land alternative, e.g. "WB") of a variable-colour source helps pay `remaining` ("{2}{W}{U}") most; the first option when only generic mana is missing. */
function helpfulColor(remaining: string, pr: ReturnType<typeof productionOfAbility>): string {
  const need: Record<string, number> = {};
  for (const m of remaining.matchAll(/\{([WUBRGC])\}/g)) need[m[1]] = (need[m[1]] ?? 0) + 1;
  if ("alternatives" in pr) {
    const score = (alt: string[]): number => { const left = { ...need }; let n = 0; for (const c of alt) if ((left[c] ?? 0) > 0) { left[c]--; n++; } return n; };
    return pr.alternatives.reduce((best, alt) => (score(alt) > score(best) ? alt : best), pr.alternatives[0]).join("");
  }
  if ("choose" in pr) return pr.choose.options.reduce((best, c) => ((need[c] ?? 0) > (need[best] ?? 0) ? c : best), pr.choose.options[0]);
  return "";
}

function runSpecial(r: Run, a: Action): void {
  if (a.type === "unlockDoor") unlockDoor(r, a);
  else if (a.type === "turnFaceUp") turnFaceUp(r, a);
}

function clearManaTaps(r: Run): void { for (const p of r.s.players) if (p.manaTaps?.length) p.manaTaps = []; }

function playLand(r: Run, a: Extract<Action, { type: "playLand" }>): void {
  const o = r.s.objects[a.cardId];
  if (!o) throw new Reject("unknown_object", `unknown card ${a.cardId}`);
  const landPerm = permissionsFor(r, o, a.player).find((d) => d.permission!.allow.includes("land"));
  if (o.owner !== a.player && !landPerm) throw new Reject("not_owner", `${a.player} does not own ${label(r, o.id)}`);
  const p = player(r, a.player);
  const topLand = !landPerm && o.zone === "library" && o.owner === a.player && isTopCard(r, o.id) && topPerms(r, a.player).some((x) => x.lands); // One with the Multiverse
  const graveLand = !landPerm && o.zone === "graveyard" && o.owner === a.player && mayPlayLandsFromGraveyard(r, a.player);
  if (!landPerm && !topLand && !graveLand && (o.zone !== "hand" || !p.hand.includes(o.id))) throw new Reject("not_in_zone", `${label(r, o.id)} is not in a zone ${a.player} may play it from`);
  if (a.face !== undefined) { if (!playableFaces(defOf(r, o)!).includes(a.face)) throw new Reject("invalid_choice", `"${a.face}" cannot be played as a land from ${label(r, o.id)} (a transforming card's back face is never played or cast)`); if (!faceNames(defOf(r, o)!).includes(a.face)) throw new Reject("invalid_choice", `"${a.face}" is not a face of ${label(r, o.id)}`); o.face = a.face; }
  if (!chars(r, o.id).types.includes("land")) throw new Reject("not_castable", `${label(r, o.id)} is not a land`);
  if (!r.ignoreTiming && !inMainWithEmptyStack(r, a.player)) throw new Reject("wrong_timing", "lands can only be played during your main phase with an empty stack");
  if (p.landsPlayed >= landDrops(r, a.player)) throw new Reject("land_limit", "you already played a land this turn");
  assertSupported(r, o);
  p.landsPlayed++;
  if (landPerm) consumePermission(r, landPerm.id);
  emit(r, { type: "land_played", player: a.player, id: o.id });
  moveObject(r, o.id, "battlefield", { controller: a.player });
  finish(r, a.player);
}

// ================================================================ priority / stack / turn structure

/** Rounds of net stack growth, with nobody acting, after which a mandatory loop is declared (a finite chain this deep and still growing is not a thing in Magic). */
const LOOP_GROWTH_ROUNDS = 150;
/** A loop that has run at least LOOP_BOARD_MIN_ROUNDS rounds and put this many permanents on the battlefield ends sooner (an exponential loop would otherwise bury the table). */
const LOOP_BOARD_CAP = 2500, LOOP_BOARD_MIN_ROUNDS = 12;

/** The quick draw: after this many growth rounds, and again every LOOP_QUICK_RECHECK rounds, a loop in which NO living player could cast a spell or activate a non-mana ability is declared at once. */
const LOOP_QUICK_ROUNDS = 10, LOOP_QUICK_RECHECK = 25;

/** True when every living player's only legal moves (holding priority now) are passing / mana abilities: nobody can ever stop the loop. Expensive (probes every candidate), so watchLoop asks rarely. */
function nobodyCanRespond(r: Run): boolean {
  const ctx = { cards: r.defs, db: r.db };
  for (const p of r.s.players) {
    if (p.hasLost) continue;
    const probe = { ...r.s, priority: p.id, passes: [] as string[], pending: null };
    let legal;
    try { legal = legalActions(probe, p.id, ctx); } catch { return false; }
    if (legal.some((a) => a.kind === "castSpell" || a.kind === "turnFaceUp" || a.kind === "unlockDoor" || a.kind === "castPrepared" || (a.kind === "activateAbility" && !a.isMana))) return false;
  }
  return true;
}

/**
 * Mandatory infinite loop detection (CR 104.4b: a loop of mandatory actions that no player can stop is a draw; 726.4).
 * Called before each stack resolution. Every player had the chance to respond in each of these rounds (each resolution needs all passes), and any
 * action by a player (cast, activate, play land, a real decision) resets the watch, so a loop only counts while everybody just passes. A merely HUGE
 * finite resolution (Scute Swarm x800 batched into one item) is a single round, so it never counts; a loop must keep the stack growing round after round.
 */
function watchLoop(r: Run): void {
  const w = r.s.stack.reduce((a, x) => a + (x.count ?? 1), 0);
  const lw = r.s.loopWatch;
  if (!lw) { r.s.loopWatch = { n: 0, low: w, last: w }; return; }
  if (w < lw.low) { r.s.loopWatch = { n: 0, low: w, last: w }; return; }
  const grew = w > lw.last;
  if (grew) lw.n++;
  lw.last = w;
  if (grew && lw.n >= LOOP_QUICK_ROUNDS && (lw.n === LOOP_QUICK_ROUNDS || lw.n % LOOP_QUICK_RECHECK === 0) && nobodyCanRespond(r)) throw new LoopDetected(`a mandatory loop keeps growing the stack (${lw.n} rounds, ${w} abilities waiting) and no player has anything to cast or activate that could stop it`);
  if (lw.n >= LOOP_GROWTH_ROUNDS|| (lw.n >= LOOP_BOARD_MIN_ROUNDS && r.s.battlefield.length >= LOOP_BOARD_CAP)) throw new LoopDetected(`a mandatory loop keeps growing the stack (${lw.n} rounds, ${w} abilities waiting) and nobody can stop it`);
}

/** True for an order_triggers question whose options are all the same trigger (same text, label and cause): answering it decides nothing. */
function vacuousOrder(p: Pending | null): boolean {
  if (!p || p.kind !== "order_triggers" || !p.options.length) return false;
  const key = (o: DecisionOption) => `${o.label}|${o.text ?? ""}|${o.cause ?? ""}`;
  return p.options.every((o) => key(o) === key(p.options[0]));
}

function passPriority(r: Run, pid: PlayerId, fast: boolean): void {
  r.s.passes.push(pid);
  const n = alive(r).length;
  if (r.s.passes.length < n) { r.s.priority = nextPlayer(r, pid).id; return; }
  for (;;) {
    r.s.passes = [];
    if (r.s.stack.length === 0) { r.s.loopWatch = undefined; advanceStep(r); return; }
    watchLoop(r);
    resolveTop(r);
    if (r.s.pending || r.s.gameOver) return;
    if (!fast || r.s.stack.length === 0) return;
  }
}

/** Most rounds one resolveRounds action may ask for. */
export const MAX_SHORTCUT_ROUNDS = 1000;

/**
 * Loop shortcut (CR 731): up to `a.rounds` rounds of "everybody passes, the top of the stack resolves" in ONE call, on the same working state (no clone per round).
 * A round is exactly what passPriority does once all players have passed (watchLoop, resolveTop, which settles triggers onto the stack), so the end state equals that many manual
 * pass sequences. The AI seats are not asked mid-way (they get their normal window when the shortcut ends); a human seat can interrupt with setLoopMarker. Stops, with a
 * `loop_shortcut` event saying why: all rounds done / stack empty / game over / a real decision (a trigger order of identical triggers is answered with the default order, like a batch)
 * / a marker reached (that player then has priority) / the event budget of one call (half of config.maxEventsPerPass; the caller may run it again).
 */
function resolveRounds(r: Run, a: Extract<Action, { type: "resolveRounds" }>): void {
  if (!Number.isInteger(a.rounds) || a.rounds < 1 || a.rounds > MAX_SHORTCUT_ROUNDS) throw new Reject("invalid_choice", `a shortcut is 1 to ${MAX_SHORTCUT_ROUNDS} rounds`);
  if (!r.s.stack.length) throw new Reject("invalid_choice", "the stack is empty: there is nothing to resolve");
  const markers = r.s.loopMarkers ?? {};
  const budget = Math.floor(r.s.config.maxEventsPerPass / 2);
  let done = 0, why = "all the rounds were played", interrupted: PlayerId | undefined, more = false;
  for (;;) {
    if (!r.s.stack.length) { why = "the stack is empty, the loop is over"; r.s.loopWatch = undefined; break; }
    if (done > 0 && r.events.length > budget) { why = "that is as much as one step may do (run it again to continue)"; more = true; break; }
    r.s.passes = [];
    watchLoop(r);
    resolveTop(r);
    done++;
    // a trigger order whose entries are all the same trigger decides nothing: the default order, as the batch logic does
    while (r.s.pending && r.s.pending.ctx.t === "triggers" && vacuousOrder(r.s.pending)) {
      const p = r.s.pending;
      answer(r, { type: "answerDecision", player: p.player, decisionId: p.id, choice: { ids: p.options.map((o) => o.id) } });
    }
    if (r.s.gameOver) { why = "the game ended"; break; }
    if (r.s.pending) { why = `${label(r, r.s.pending.player)} has a decision to make (${r.s.pending.prompt?.title ?? r.s.pending.kind})`; break; }
    const who = apnap(r).find((p) => markers[p.id] !== undefined && markers[p.id] <= done);
    if (who) { why = `${label(r, who.id)} asked for priority after ${markers[who.id]} rounds`; interrupted = who.id; r.s.priority = who.id; r.s.priorityAfter = null; r.s.passes = []; break; }
    if (done >= a.rounds) { if (!r.s.stack.length) { why = "the stack is empty, the loop is over"; r.s.loopWatch = undefined; } break; }
  }
  // a budget stop is only a pause of the caller's chunking: the markers stay (counted from the next round on) and the log line is left to the last chunk
  if (more) { const m: Record<PlayerId, number> = {}; for (const [p, k] of Object.entries(markers)) if (k > done) m[p] = k - done; r.s.loopMarkers = Object.keys(m).length ? m : undefined; } else r.s.loopMarkers = undefined;
  const before = a.already ?? 0;
  emit(r, { type: "loop_shortcut", player: a.player, done: done + before, total: a.rounds + before, reason: why, ...(interrupted ? { interrupted } : {}), ...(more ? { more: true } : {}), left: r.s.stack.length });
}

/** setLoopMarker: this seat's "stop the next shortcut after k rounds and give me priority" (0 clears). Needs no priority and uses none. */
function setLoopMarker(r: Run, a: Extract<Action, { type: "setLoopMarker" }>): void {
  if (!Number.isInteger(a.afterRounds) || a.afterRounds < 0 || a.afterRounds > MAX_SHORTCUT_ROUNDS) throw new Reject("invalid_choice", `a loop marker is 0 (none) to ${MAX_SHORTCUT_ROUNDS} rounds`);
  const m = { ...(r.s.loopMarkers ?? {}) };
  if (a.afterRounds > 0) m[a.player] = a.afterRounds; else delete m[a.player];
  r.s.loopMarkers = Object.keys(m).length ? m : undefined;
  emit(r, { type: "loop_marker", player: a.player, afterRounds: a.afterRounds });
}

/**
 * Special action (CR 116.2b, 702.37e): turn a face-down permanent you control face up by paying its morph cost. No stack, no responses; you keep priority.
 */
function turnFaceUp(r: Run, a: Extract<Action, { type: "turnFaceUp" }>): void {
  const o = r.s.objects[a.objectId];
  if (!o || o.zone !== "battlefield" || !o.faceDown) throw new Reject("cannot_activate", "that permanent is not face down");
  if (o.controller !== a.player) throw new Reject("not_owner", `${a.player} does not control ${a.objectId}`);
  const cost = morphCostOf(r, o);
  if (!cost) throw new Reject("cannot_activate", "that face-down permanent has no morph cost");
  const d: Draft = { kind: "activated", player: a.player, sourceId: o.id, abilityId: "kw:unmorph", payWith: a.payWith, autoPay: a.autoPay };
  if (askSpecialPayment(r, a, d, parseManaCost(cost), `Turn ${label(r, o.id)} face up`, "Morph cost")) return;
  payMana(r, a.player, parseManaCost(cost), 0, d, [], { abilitySource: o.id, spent: [] });
  o.faceDown = undefined; invalidateIndex(r);
  emit(r, { type: "turned_face_up", id: o.id, player: a.player });
  r.s.passes = [];
  finish(r, a.player);
}

/** A special action paid by hand with a short pool: opens the `pay_mana` question (every tap re-runs the same action); true = the question is open, the caller stops. */
function askSpecialPayment(r: Run, a: Action, d: Draft, cost: ReturnType<typeof parseManaCost>, what: string, partLabel: string): boolean {
  if (!paysByHand(r, d)) return false;
  const sp: SpendCtx = { abilitySource: d.sourceId, spent: [] };
  const { cost: need, life } = settleCost(r, d.player, cost, undefined, []);
  if (poolCovers(r, d.player, need, 0, sp)) return false;
  setPending(r, paySpec(r, d.player, { need, x: 0, life, parts: [{ label: partLabel, cost: costString(cost) }], ctx: sp, what }), { t: "special", action: a }, true);
  return true;
}

/** The mana cost of one door (face) of a Room. */
export function doorCost(def: CardDef, face: string): string | undefined { const names = faceNames(def); return face === names[0] ? def.manaCost : def.faces?.[face]?.manaCost; }

/**
 * Special action (CR 116.2m / 709.5): unlock a locked door of a Room you control by paying that door's mana cost. Sorcery timing, no stack, you keep priority.
 * Triggers "whenever you unlock a door" / "fully unlock a Room" (Eerie) come from the door_unlocked event.
 */
function unlockDoor(r: Run, a: Extract<Action, { type: "unlockDoor" }>): void {
  const o = r.s.objects[a.objectId];
  if (!o || o.zone !== "battlefield") throw new Reject("cannot_activate", "that Room is not on the battlefield");
  if (o.controller !== a.player) throw new Reject("not_owner", `${a.player} does not control ${a.objectId}`);
  const def = defOf(r, o);
  if (!def || def.layout !== "room") throw new Reject("cannot_activate", "that permanent is not a Room");
  const names = faceNames(def);
  if (!names.includes(a.face)) throw new Reject("invalid_choice", `"${a.face}" is not a door of ${label(r, o.id)}`);
  if ((o.unlocked ?? []).includes(a.face)) throw new Reject("cannot_activate", `the ${a.face} door is already unlocked`);
  if (!r.ignoreTiming && !inMainWithEmptyStack(r, a.player)) throw new Reject("wrong_timing", "doors can only be unlocked during your main phase with an empty stack");
  const cost = doorCost(def, a.face);
  if (!cost) throw new Reject("cannot_activate", "that door has no mana cost");
  const d: Draft = { kind: "activated", player: a.player, sourceId: o.id, abilityId: "kw:unlock", payWith: a.payWith, autoPay: a.autoPay };
  const parsed = parseManaCost(cost);
  // "Unlock costs you pay cost {N} less" (Inquisitive Glimmer): only generic mana is reduced
  let cut = 0;
  for (const id of r.s.battlefield) { const x = r.s.objects[id]; if (x && x.controller === a.player) for (const ab of abilitiesOf(r, x)) if (ab.scripted?.handler === "unlock_cost_reduction") cut += Number(/(\d+)/.exec(String((ab.scripted.params as { amount?: string } | undefined)?.amount ?? "1"))?.[1] ?? 1); }
  const reduced = Math.min(cut, parsed.generic); parsed.generic -= reduced; parsed.mv -= reduced;
  if (askSpecialPayment(r, a, d, parsed, `Unlock the ${a.face} door of ${label(r, o.id)}`, "Unlock cost")) return;
  payMana(r, a.player, parsed, 0, d, [], { abilitySource: o.id, spent: [] });
  o.unlocked = [...(o.unlocked ?? []), a.face];
  invalidateIndex(r);
  emit(r, { type: "door_unlocked", id: o.id, player: a.player, face: a.face, fully: o.unlocked.length >= names.length });
  r.s.passes = [];
  finish(r, a.player);
}

/**
 * Cast a copy of the other face's spell of a PREPARED permanent you control (Secrets of Strixhaven): the copy is a real card-like object that goes
 * through the normal casting pipeline (targets, costs, cast triggers, can be countered); casting it ends the prepared state.
 */
function castPrepared(r: Run, a: Extract<Action, { type: "castPrepared" }>): void {
  const o = r.s.objects[a.objectId];
  if (!o || o.zone !== "battlefield" || !o.prepared) throw new Reject("cannot_activate", "that permanent is not prepared");
  if (o.controller !== a.player) throw new Reject("not_owner", `${a.player} does not control ${a.objectId}`);
  const def = defOf(r, o);
  const other = def ? faceNames(def)[1] : undefined;
  if (!def || !other) throw new Reject("cannot_activate", "that permanent has no prepared spell");
  const copy = newObject(r, o.cardName, a.player, "hand", { isCopy: true, face: other });
  player(r, a.player).hand.push(copy.id);
  castSpell(r, { type: "castSpell", player: a.player, cardId: copy.id, face: other, preparedFrom: o.id, ...(a.targets ? { targets: a.targets } : {}), ...(a.payWith ? { payWith: a.payWith } : {}), ...(a.autoPay !== undefined ? { autoPay: a.autoPay } : {}) });
}

function advancePhase(r: Run, pid: PlayerId): void {
  if (r.s.turn.active !== pid) throw new Reject("not_your_priority", "only the active player can advance the phase");
  if (r.s.stack.length) throw new Reject("stack_not_empty", "the stack must be empty to advance the phase");
  advanceStep(r);
}

function grantPriority(r: Run, to?: PlayerId | null): void {
  const who = to ?? r.s.priorityAfter ?? r.s.turn.active;
  r.s.priorityAfter = null;
  const holder = r.s.players.find((p) => p.id === who && !p.hasLost) ?? nextPlayer(r, who);
  r.s.priority = holder.id;
  r.s.passes = [];
}

/** Settle (SBA + triggers); if nothing is pending, hand out priority. */
function finish(r: Run, keep?: PlayerId): void {
  if (settle(r)) return;
  if (r.s.gameOver) { r.s.priority = null; return; }
  if (keep && !player(r, keep).hasLost) { r.s.priorityAfter = null; r.s.priority = keep; return; }
  grantPriority(r);
}

function legalizeTargets(r: Run, item: StackItem): boolean {
  let chosen = 0, legal = 0;
  const q: QCtx = { controller: item.controller, source: item.sourceId, x: item.x, cast: item.cast, ...(item.trigger?.eventObj ? { eventObj: item.trigger.eventObj } : {}), ...(item.trigger?.eventPlayer ? { eventPlayer: item.trigger.eventPlayer } : {}) };
  for (const part of item.parts) {
    for (const spec of part.specs) {
      const ids = part.targets[spec.id] ?? [];
      chosen += ids.length;
      const cands = targetCandidates(r, spec, q);
      part.targets[spec.id] = ids.filter((id) => cands.includes(id));
      legal += part.targets[spec.id].length;
    }
  }
  return !(chosen > 0 && legal === 0);
}

function resolveTop(r: Run): void {
  const item = r.s.stack.pop()!;
  r.s.lki = { ...(item.costLki ?? {}) }; // what was sacrificed as a cost is still known ("its power")
  if (item.trigger?.lki && item.trigger.eventObj) r.s.lki[item.trigger.eventObj] = item.trigger.lki; // the object that left / died: "if it had counters", "put those counters"
  const src = tryObj(r, item.sourceId);
  r.s.priorityAfter = null;
  emit(r, { type: "resolving", item: item.id, kind: item.kind, source: item.sourceId, ability: item.abilityId, controller: item.controller, ...(item.objectId ? { id: item.objectId } : {}), ...(item.count ? { count: item.count } : {}), ...(item.parts.some((pt) => pt.specs.length) && item.parts.every((pt) => !Object.values(pt.targets).some((ids) => ids.length)) ? { noTargets: true } : {}), left: r.s.stack.length }); // stack log: this item is now resolving (noTargets: it asks for targets and none were chosen, e.g. "any number of target ..." with nothing to pick)
  let ok = legalizeTargets(r, item);
  const mutating = item.kind === "spell" && (item.cast?.paid ?? []).includes("mutate");
  if (!ok && mutating) ok = true; // 702.140b: a mutating spell whose target is illegal resolves as a creature spell
  if (!ok && item.kind === "spell" && src?.bestowed) ok = true; // 702.103e: a bestowed spell whose target is illegal resolves as a creature spell (the Aura rule below finds no host)
  if (!ok) {
    emit(r, { type: "spell_fizzled", id: item.objectId ?? item.sourceId, kind: item.kind, item: item.id });
    if (item.kind === "spell" && src) moveObject(r, src.id, "graveyard");
    finish(r); return;
  }
  const ab = src ? abilitiesOf(r, src).find((a) => a.id === item.abilityId) : undefined;
  if (item.kind === "triggered" && ab?.trigger?.interveningIf) {
    const qi: QCtx = { controller: item.controller, source: item.sourceId, eventObj: item.trigger?.eventObj, eventPlayer: item.trigger?.eventPlayer, defenders: item.trigger?.defenders, cast: item.cast, x: item.x };
    if (!evalPredicate(r, ab.trigger.interveningIf, qi)) {
      // CR 603.4: the condition is checked again on resolution; if it is false the ability is removed from the stack and does nothing (it is not "countered", it does not fizzle). The log says why.
      const facts = conditionFacts(r, ab.trigger.interveningIf, qi);
      emit(r, { type: "trigger_fizzled", source: item.sourceId, item: item.id, controller: item.controller, reason: "intervening if", text: ab.text.replace(/\s+/g, " ").slice(0, 600),...(item.trigger?.eventObj ? { cause: item.trigger.eventObj } : {}), ...(item.trigger?.eventPlayer ? { causePlayer: item.trigger.eventPlayer } : {}), ...(ab.trigger.event ? { causeEvent: ab.trigger.event } : {}), ...(facts ? { facts } : {}), left: r.s.stack.length });
      finish(r); return;
    }
  }
  if (item.kind === "spell") {
    const c = chars(r, src!.id);
    const permanent = ["creature", "artifact", "enchantment", "planeswalker", "land", "battle"].some((t) => c.types.includes(t));
    emit(r, { type: "spell_resolving", id: src!.id, player: item.controller });
    const mergeHost = mutating ? item.parts.flatMap((p) => p.targets.t1 ?? []).find((x) => tryObj(r, x)?.zone === "battlefield") : undefined;
    if (permanent && mergeHost) { // mutate: merge with the target instead of entering the battlefield (mutate.ts)
      const ex = startExec(item);
      ex.frames[0].steps.push({ kind: "__mutate_merge" as never, host: mergeHost } as Step);
      continueExec(r, ex);
      return;
    }
    if (permanent) {
      const aura = c.subtypes.some((s) => s.toLowerCase() === "aura");
      const wasBestowed = !!src!.bestowed;
      const host = aura ? item.parts.flatMap((p) => Object.values(p.targets).flat()).find((x) => isObjId(x)) : undefined;
      const hostPlayer = aura && !host ? item.parts.flatMap((p) => Object.values(p.targets).flat()).find((x) => !isObjId(x)) : undefined; // "Enchant player"
      const moved = moveObject(r, src!.id, "battlefield", { controller: item.controller, ...((item.cast?.paid ?? []).includes("morph") ? { faceDown: true } : {}) }); // morph: cast face down
      const h = host ? r.s.objects[host] : undefined;
      if (moved && h && h.zone === "graveyard") { moved.auraTarget = h.id; moved.attachedTo = h.id; moved.attachedToTs = h.timestamp; } // Animate Dead: enchants a card in a graveyard until its ETB trigger resolves
      if (moved && hostPlayer && moved.zone === "battlefield") { moved.attachedPlayer = hostPlayer; emit(r, { type: "attached", id: moved.id, to: hostPlayer }); }
      if (moved && wasBestowed && h && h.zone === "battlefield" && moved.zone === "battlefield") moved.bestowed = true;
      if (moved && h && h.zone === "battlefield") { moved.attachedTo = h.id; moved.attachedToTs = h.timestamp; emit(r, { type: "attached", id: moved.id, to: h.id }); }
      emit(r, { type: "spell_resolved", id: src!.id, player: item.controller, item: item.id, left: r.s.stack.length });
      // cast from the top of the library by Thundermane Dragon: it gains haste until end of turn
      if (moved && moved.zone === "battlefield" && (item.cast?.paid ?? []).includes("top-library-haste")) r.s.effects.push({ id: `e${r.s.nextId++}`, timestamp: tick(r), objectId: moved.id, objectTimestamp: moved.timestamp, grant: "haste", until: "end_of_turn" });
      // evoke: when the permanent enters, a trigger sacrifices it
      if (moved && moved.zone === "battlefield" && (item.cast?.paid ?? []).includes("evoke")) {
        r.s.triggerQueue.push({ id: `q${r.s.nextId++}`, sourceId: moved.id, abilityId: "__evoke", controller: item.controller, ctx: {}, label: `${label(r, moved.id)}: evoke sacrifice`, delayed: { steps: [{ kind: "sacrifice_permanent", target: "self" } as Step], targets: {} } });
      }
      finish(r); return;
    }
  }
  if (ab?.scripted?.handler === "win_the_game" && !playerHas(r, item.controller, "can't win the game") && !r.s.gameOver) { r.s.gameOver = { winner: item.controller, reason: `${label(r, item.sourceId)}: you win the game` }; emit(r, { type: "game_over", ...r.s.gameOver }); }
  if (ab?.scripted?.handler === "additional_beginning_phase") { r.s.extraBeginnings = (r.s.extraBeginnings ?? 0) + 1; emit(r, { type: "additional_beginning_phase", source: item.sourceId, player: r.s.turn.active }); } // Shadow of the Second Sun: an additional beginning phase after this phase
  if (ab?.scripted?.handler === "become_monarch") { r.s.monarch = item.controller; emit(r, { type: "monarch_changed", player: item.controller }); }
  if (ab?.scripted?.handler === "roll_d20_result_is_X") {
    // "roll a d20. ... a number equal to the result": the roll uses the seeded RNG in the state (replayable) and becomes X for the steps
    const sides = Number((ab.scripted.params as { sides?: number } | undefined)?.sides ?? 20);
    const result = randInt(r, sides) + 1;
    item.x = result;
    emit(r, { type: "die_rolled", player: item.controller, sides, result, source: item.sourceId });
  }
  // a one-shot shield written on a spell / activated ability ("Prevent all combat damage that would be dealt this turn"): it starts when the ability resolves
  if (ab?.replacement && ab.kind !== "replacement") addDurable(r, { owner: item.controller, source: item.sourceId, expires: expiryFor(r, "until_end_of_turn", item.controller), replacement: { ...ab.replacement, duration: undefined } });
  if (ab?.keyword?.name === "class_level") { const cs = tryObj(r, item.sourceId); if (cs) { cs.classLevel = Number(ab.keyword.param); emit(r, { type: "class_level", id: cs.id, level: cs.classLevel }); invalidateIndex(r); } } // the level-up ability resolves: the Class becomes that level
  if (item.count && item.count > 1) { resolveBatch(r, item); return; }
  const ex = startExec(item);
  if (ab?.scripted?.handler === "one_counter_per_color_on_distinct_dragons_win_if_five") ex.frames[0].steps.push(...(callTheSpiritDragonsSteps() as unknown as Step[])); // Call the Spirit Dragons
  if (ab?.scripted?.handler === "torment_of_hailfire") {
    const choices: Step[] = [];
    for (let i = 0; i < (item.x ?? 0); i++) for (const p of opponentsOf(r, item.controller)) choices.push({ kind: "__torment_choice" as never, player: p.id } as Step);
    ex.frames[0].steps.push(...choices);
  }
  continueExec(r, ex);
}

/**
 * A batch of identical triggers (StackItem.count, batchTriggers.ts) resolves its steps `count` times in a row. Each round starts a fresh execution, so quantities that
 * depend on the game ("copy instead if you control six lands") are read again every time, and state-based actions and trigger scanning run between rounds as if each had
 * resolved in turn. The batch STOPS after a round (the rest goes back on the stack as a smaller batch, and a normal priority round follows) when
 *  - that round queued a trigger for anybody (it goes on the stack above the rest of the batch, as the CR does, and its owner gets their window every time) or opened a decision,
 *  - a player set a response marker at that point (setBatchMarker): that player gets priority first,
 *  - the pass has produced a lot of events (loop guard).
 * Only rounds that generate nothing for anyone run back to back. Deviation from the CR: those silent rounds give nobody priority in between.
 */
function resolveBatch(r: Run, item: StackItem): void {
  const total = item.count!;
  const sources = item.sources ?? Array.from({ length: total }, () => item.sourceId);
  // what is left of the batch goes back on the stack (a single trigger when only one remains); markers move with it
  const putBack = (done: number): void => {
    const rest = sources.slice(done);
    if (!rest.length) return;
    const markers: Record<PlayerId, number[]> = {};
    for (const [p, ks] of Object.entries(item.markers ?? {})) { const kept = ks.filter((k) => k > done && k - done < rest.length).map((k) => k - done); if (kept.length) markers[p] = kept; }
    r.s.stack.push({ ...item, sourceId: rest[0], markers: Object.keys(markers).length ? markers : undefined, ...(rest.length > 1 ? { count: rest.length, sources: rest } : { count: undefined, sources: undefined }) });
  };
  let done = 0;
  for (let i = 0; i < total; i++) {
    const ex = startExec({ ...item, sourceId: sources[i], count: undefined, sources: undefined, markers: undefined });
    const st = runExec(r, ex);
    done = i + 1;
    if (st.status === "ask") { putBack(done); scanTriggers(r); setPending(r, st.spec, { t: "exec", exec: ex }); return; }
    if (done === total) break;
    scanTriggers(r); sba(r); scanTriggers(r);
    if (r.s.gameOver) break;
    const markerOwner = apnap(r).find((p) => item.markers?.[p.id]?.includes(done));
    if (markerOwner) r.s.priorityAfter = markerOwner.id;
    if (markerOwner || r.s.triggerQueue.length > 0 || r.s.pending || r.events.length > r.s.config.maxEventsPerPass / 2) { putBack(done); break; }
  }
  emit(r, { type: "ability_resolved", source: item.sourceId, kind: item.kind, item: item.id, count: done, ...(done < total ? { partial: true } : {}), left: r.s.stack.length });
  finish(r);
}

/** setBatchMarker: where `player` wants priority inside a batch of identical triggers (see Action). Uses no priority. */
function setBatchMarker(r: Run, a: Extract<Action, { type: "setBatchMarker" }>): void {
  const item = r.s.stack.find((i) => i.id === a.itemId);
  if (!item || !item.count || item.count < 2) throw new Reject("invalid_choice", "that stack item is not a batch of triggers");
  const ks = [...new Set(a.positions)].sort((x, y) => x - y);
  if (ks.some((k) => !Number.isInteger(k) || k < 1 || k >= item.count!)) throw new Reject("invalid_choice", `a marker is a number from 1 to ${item.count - 1} (the number of triggers that resolve before you get priority)`);
  const m = { ...(item.markers ?? {}) };
  if (ks.length) m[a.player] = ks; else delete m[a.player];
  item.markers = Object.keys(m).length ? m : undefined;
  emit(r, { type: "batch_marker", player: a.player, item: item.id, positions: ks });
}

function continueExec(r: Run, ex: Exec, answerIn?: Choice): void {
  const st = runExec(r, ex, answerIn);
  if (st.status === "ask") { scanTriggers(r); setPending(r, st.spec, { t: "exec", exec: ex }); return; }
  const item = ex.env.item;
  if (item.kind === "spell" && item.objectId) {
    const o = tryObj(r, item.objectId);
    if (o && o.zone === "stack") {
      const adv = isAdventureSpell(defOf(r, o), o); // a resolved Adventure spell goes to exile "on an adventure" (castable as the permanent from there)
      moveObject(r, item.objectId, adv ? "exile" : "graveyard");
      const n = adv ? tryObj(r, item.objectId) : undefined;
      if (n && n.zone === "exile") n.onAdventure = true;
    }
    emit(r, { type: "spell_resolved", id: item.objectId, player: item.controller, item: item.id, left: r.s.stack.length });
  } else emit(r, { type: "ability_resolved", source: item.sourceId, kind: item.kind, item: item.id, left: r.s.stack.length });
  if (runCastNow(r)) return;
  finish(r);
}

/**
 * 800.4 / 104.3: after any action, make sure nobody who has left the game is still asked to act. A lost player's open decision is dropped, a
 * declaration they owed is cancelled, and priority goes to the next living player; if it was the lost player's own turn and nothing is on the
 * stack, the turn ends right away (the game goes on with the next living player). Idempotent: a no-op while everything is consistent.
 */
function healAfterLoss(r: Run): void {
  const lost = (id: PlayerId): boolean => !!r.s.players.find((p) => p.id === id)?.hasLost;
  for (let guard = 0; guard < 50 && !r.s.gameOver; guard++) {
    let dropped = false;
    if (r.s.pending && lost(r.s.pending.player) && r.s.pending.ctx.t !== "replay") { r.s.pending = null; dropped = true; } // the answer can never come
    if (r.s.pending) return;
    const ex = r.s.combat?.expect;
    if (ex?.kind === "attackers" && lost(ex.player)) { r.s.combat!.expect = null; dropped = true; } // the declaring player left: no attack, and their turn is over (below)
    else if (ex?.kind === "blockers") {
      const left = ex.players.filter((x) => !lost(x));
      if (left.length !== ex.players.length) {
        r.s.combat!.expect = left.length ? { kind: "blockers", players: left } : null;
        if (!left.length) { r.s.combat!.expect = null; if (!lost(r.s.turn.active)) { openPriority(r, "declare_blockers"); continue; } dropped = true; } // every remaining blocker is gone: carry on with the step
      }
    }
    if (r.s.combat?.expect) return;
    if (!dropped && (r.s.priority === null || !lost(r.s.priority))) return;
    if (lost(r.s.turn.active) && r.s.stack.length === 0) { advanceStep(r); continue; } // 800.4: the active player left the game, their turn ends
    grantPriority(r, r.s.priority ?? r.s.priorityAfter ?? r.s.turn.active);
    if (r.s.pending || (r.s.priority !== null && !lost(r.s.priority))) return;
  }
}

function advanceStep(r: Run): void {
  const cur = r.s.turn.phase;
  if (player(r, r.s.turn.active).hasLost && cur !== "cleanup") { endCleanup(r); return; } // 800.4: the active player left the game, so their turn ends and the next player starts a new one
  if (cur === "end_of_combat") {
    r.s.combat = null;
    if (r.s.extraCombats > 0) { r.s.extraCombats--; enterStep(r, "beginning_of_combat"); return; }
  }
  if (cur === "postcombat_main" && (r.s.extraBeginnings ?? 0) > 0) { r.s.extraBeginnings = r.s.extraBeginnings! - 1; r.s.inExtraBeginning = true; enterStep(r, "untap"); return; } // an additional beginning phase: untap, upkeep, draw, then the end step
  if (cur === "draw" && r.s.inExtraBeginning) {
    if ((r.s.extraBeginnings ?? 0) > 0) { r.s.extraBeginnings = r.s.extraBeginnings! - 1; enterStep(r, "untap"); return; }
    r.s.inExtraBeginning = false; enterStep(r, "end_step"); return;
  }
  const idx = STEP_ORDER.indexOf(cur);
  if (cur === "cleanup" || idx === STEP_ORDER.length - 1) { startNextTurn(r); return; }
  enterStep(r, STEP_ORDER[idx + 1]);
}

function startNextTurn(r: Run): void {
  const extra = (r.s.extraTurns ??= []).pop();
  const next = (extra && r.s.players.find((p) => p.id === extra && !p.hasLost)) || nextPlayer(r, r.s.turn.active);
  const tt = (r.s.turnsTaken ??= {});
  tt[r.s.turn.active] = Math.max(tt[r.s.turn.active] ?? 0, 1); // the turn that just ended counts for its player (the first turn of the game is not counted anywhere else)
  tt[next.id] = (tt[next.id] ?? 0) + 1;
  r.s.turn = { number: r.s.turn.number + 1, active: next.id, phase: "untap" };
  r.s.turnLog = [];
  r.s.combat = null; r.s.extraCombats = 0; r.s.extraBeginnings = 0; r.s.inExtraBeginning = false;
  expireDurable(r, "turn_start");
  for (const k of Object.keys(r.s.activations)) if (k.startsWith("t:")) delete r.s.activations[k];
  emit(r, { type: "turn_started", turn: r.s.turn.number, player: next.id });
  enterStep(r, "untap", true);
}

function clearPools(r: Run, all = false): void { emptyPools(r, all); }

function enterStep(r: Run, step: Phase, turnStart = false): void {
  if (step === "first_strike_damage" && !anyFirstStrike(r)) { enterStep(r, "combat_damage"); return; } // 510.4: the extra step only exists when a first or double striker is in combat
  clearPools(r, step === "cleanup");
  r.s.turn.phase = step;
  const active = player(r, r.s.turn.active);
  emit(r, { type: "phase_changed", phase: step, player: active.id });
  if (step === "untap") {
    if (!r.s.inExtraBeginning) { active.lastTurnStartTs = tick(r); active.landsPlayed = 0; } // the added untap step is not a new turn
    phaseInFor(r, active.id); // phasing happens before untapping
    // Unwinding Clock: its controller's artifacts also untap during each OTHER player's untap step
    for (const id of r.s.battlefield) { const o = r.s.objects[id]; if (o.controller !== active.id && o.tapped && chars(r, id).types.includes("artifact") && r.s.battlefield.some((cid) => r.s.objects[cid].controller === o.controller && abilitiesOf(r, r.s.objects[cid]).some((a) => a.scripted?.handler === "untap_during_each_other_players_untap_step"))) untapObject(r, o); }
    for (const id of r.s.battlefield) { const o = r.s.objects[id]; if (o.controller === active.id && o.tapped && !chars(r, id).keywords.includes("doesn't untap during its controller's untap step")) { if (o.exerted !== undefined) o.exerted = undefined; else untapObject(r, o); } }
    void turnStart;
    enterStep(r, "upkeep"); return;
  }
  if (step === "cleanup") { cleanup(r); return; }
  if (step === "end_step") expireDurable(r, "end_step");
  if (step === "draw") {
    const skip = r.s.config.skipFirstDraw && r.s.turn.number === 1;
    if (!skip) drawCards(r, active.id, 1);
  }
  if (step === "beginning_of_combat") r.s.combat = newCombat();
  if (step === "declare_attackers") {
    const combat = (r.s.combat ??= newCombat());
    if (!legalAttackers(r, active.id).length) { enterStep(r, "end_of_combat"); return; } // nothing could attack: no declaration, no blockers, no damage
    combat.expect = { kind: "attackers", player: active.id };
    r.s.priority = null; r.s.passes = [];
    return;
  }
  if (step === "declare_blockers") {
    const combat = (r.s.combat ??= newCombat());
    const defenders = blockersToDeclare(r, apnap(r).map((p) => p.id));
    if (defenders.length) { combat.expect = { kind: "blockers", players: defenders }; r.s.priority = null; r.s.passes = []; return; }
  }
  if (step === "first_strike_damage") { runDamage(r, "first", {}); return; }
  if (step === "combat_damage") { runDamage(r, "regular", {}); return; }
  openPriority(r, step);
}

function cleanup(r: Run): void {
  const active = player(r, r.s.turn.active);
  const excess = hasFlag(r, active.id, "no_max_hand_size") || playerHas(r, active.id, "no maximum hand size") ? 0 : active.hand.length - r.s.config.handSize;
  if (excess > 0) {
    setPending(r, {
      kind: "choose_cards", player: active.id, prompt: { title: "Cleanup: discard down to hand size", instruction: `Choose ${excess} card${excess === 1 ? "" : "s"} to discard.` },
      options: active.hand.map((id) => ({ id, label: label(r, id) })), min: excess, max: excess
    }, { t: "cleanup_discard" });
    return;
  }
  endCleanup(r);
}

function endCleanup(r: Run): void {
  for (const id of r.s.battlefield) { r.s.objects[id].damage = 0; r.s.objects[id].dtHit = undefined; }
  r.s.effects = r.s.effects.filter((e) => e.until !== "end_of_turn");
  for (const id of r.s.battlefield) { const o = r.s.objects[id]; if (o.copyUntilEot) { o.copyDef = undefined; o.copyUntilEot = undefined; invalidateIndex(r); } } // "becomes a copy until end of turn" ends
  expireDurable(r, "cleanup");
  clearRegenShields(r);
  emit(r, { type: "end_of_turn", turn: r.s.turn.number });
  startNextTurn(r);
}

// ================================================================ answering decisions

function answer(r: Run, a: Extract<Action, { type: "answerDecision" }>): void {
  const pend = r.s.pending;
  if (!pend) throw new Reject("no_decision", "there is no pending decision");
  if (pend.player !== a.player) throw new Reject("not_your_decision", `the pending decision belongs to ${pend.player}`);
  if (pend.id !== a.decisionId) throw new Reject("wrong_decision", `pending decision is ${pend.id}, not ${a.decisionId}`);
  const choice = a.choice;
  const ctx = pend.ctx;
  if (ctx.t === "special") { // a special action's payment: Pay re-checks the pool, Cancel drops the action (nothing was paid)
    if (choice.cancel || choice.ids?.[0] === "cancel") { r.s.pending = null; r.s.priority = pend.player; r.s.priorityAfter = null; return; }
    r.s.pending = null; runSpecial(r, choice.payWith?.length ? ({ ...ctx.action, payWith: choice.payWith, autoPay: true } as Action) : ctx.action); return;
  }
  if (choice.cancel || (pend.kind === "pay_mana" && ctx.t === "draft" && choice.ids?.[0] === "cancel")) {
    if (!pend.cancellable || ctx.t !== "draft") throw new Reject("invalid_choice", "this decision cannot be cancelled");
    const d = ctx.draft;
    if (d.kind === "spell" && d.origin) {
      const o = obj(r, d.sourceId);
      o.zone = d.origin.zone; o.timestamp = tick(r);
      (player(r, o.owner)[d.origin.zone as "hand" | "command"] as ObjId[]).splice(d.origin.index, 0, o.id);
      if (o.isCopy && d.preparedFrom) { const l = player(r, o.owner).hand; l.splice(l.indexOf(o.id), 1); delete r.s.objects[o.id]; } // cancelled: the spell copy of a prepared permanent simply ceases to exist
    }
    r.s.pending = null; r.s.priority = d.player; r.s.priorityAfter = null;
    emit(r, { type: "cast_cancelled", player: d.player, id: d.sourceId });
    return;
  }
  r.s.pending = null;
  switch (ctx.t) {
    case "draft": {
      const d = ctx.draft;
      if (ctx.stage === "crew") {
        const src = obj(r, d.sourceId);
        const ab = abilitiesOf(r, src).find((x) => x.id === d.abilityId)!;
        activateCrew(r, { type: "activateAbility", player: d.player, sourceId: d.sourceId, abilityId: d.abilityId, payWith: d.payWith, autoPay: d.autoPay }, src, ab, choice);
        return;
      }
      if (ctx.stage === "color") {
        const src = obj(r, d.sourceId);
        const ab = abilitiesOf(r, src).find((x) => x.id === d.abilityId)!;
        activateMana(r, d.player, src, ab, undefined, choice, d.costChoices, d.xChosen ? d.x : undefined);
        return;
      }
      if (pend.kind === "pay_mana" && choice.payWith?.length) { d.payWith = [...choice.payWith]; d.autoPay = true; } // the confirmed suggestion: pay the rest by tapping exactly these sources
      startDraft(r, d, pend.cancellable, choice);
      return;
    }
    case "exec": continueExec(r, ctx.exec, choice); return;
    case "triggers": {
      if (ctx.stage === "order") {
        const group = r.s.triggerQueue.filter((t) => t.controller === ctx.player);
        const spec: AskSpec = { kind: "order_triggers", player: ctx.player, prompt: pend.prompt, options: group.map((t) => triggerOption(r, t)), min: group.length, max: group.length };
        const dec = decide(spec, choice);
        if ("ask" in dec) throw new Reject("invalid_choice", "answer required");
        const others = r.s.triggerQueue.filter((t) => t.controller !== ctx.player);
        const ordered = dec.ids.map((id) => ({ ...group.find((t) => t.id === id)!, ordered: true }));
        r.s.triggerQueue = [...others, ...ordered];
        // stack log: the player's chosen order (first = goes on the stack first = resolves last)
        emit(r, { type: "triggers_ordered", player: ctx.player, order: ordered.map((t) => ({ trigger: t.id, source: t.sourceId, ability: t.abilityId, label: t.label, ...(t.ctx.eventObj ? { cause: t.ctx.eventObj } : {}) })) });
        finish(r);
      }
      return;
    }
    case "combat_damage": {
      const am = pend.amounts!;
      const asg = checkAssignment({ ...am, options: pend.options.map((o) => o.id) }, choice);
      runDamage(r, ctx.which, { ...ctx.assigned, [ctx.attacker]: asg });
      return;
    }
    case "cleanup_discard": {
      const active = player(r, r.s.turn.active);
      const excess = active.hand.length - r.s.config.handSize;
      const spec: AskSpec = { kind: "choose_cards", player: active.id, prompt: pend.prompt, options: pend.options, min: excess, max: excess };
      const dec = decide(spec, choice);
      if ("ask" in dec) throw new Reject("invalid_choice", "answer required");
      for (const id of dec.ids) { moveObject(r, id, "graveyard"); emit(r, { type: "discard", player: active.id, id, cleanup: true }); }
      endCleanup(r);
      return;
    }
  }
}

// ================================================================ state-based actions

function sba(r: Run): boolean {
  let any = false;
  for (let guard = 0; guard < 1000; guard++) {
    let changed = false;
    const newlyLost: string[] = [];
    for (const p of r.s.players) {
      const cmdr = overCommanderLimit(r, p.id);
      const poisoned = (p.counters?.poison ?? 0) >= 10; // CR 704.5c: ten or more poison counters (toxic)
      if (!p.hasLost && (p.life <= 0 || p.drewFromEmpty || cmdr || poisoned) && !playerHas(r, p.id, "can't lose the game")) {
        p.hasLost = true; changed = true; newlyLost.push(p.id);
        emit(r, { type: "player_lost", player: p.id, reason: p.life <= 0 ? "life" : p.drewFromEmpty ? "empty_library" : poisoned ? "poison" : "commander_damage" });
      }
    }
    // ascend (702.131): a player who controls a permanent with ascend and ten or more permanents gets the city's blessing for the rest of the game
    for (const p of r.s.players) {
      if (p.hasLost || p.citysBlessing) continue;
      const mine = r.s.battlefield.filter((id) => r.s.objects[id]?.controller === p.id);
      if (mine.length >= 10 && mine.some((id) => defOf(r, r.s.objects[id])?.kernel?.abilities.some((a) => a.keyword?.name?.toLowerCase() === "ascend"))) { p.citysBlessing = true; changed = true; emit(r, { type: "city_blessing", player: p.id }); }
    }
    for (const id of newlyLost) leaveGame(r, id); // 800.4a: their objects leave the game, their stack items cease to exist, control effects end
    // commander in the graveyard / exile: its owner may put it into the command zone (704.6d); asked once, remembered when declined
    for (const p of r.s.players) for (const id of [...p.graveyard, ...p.exile]) {
      const o = r.s.objects[id];
      if (o?.isCommander && !o.commanderDeclined && !p.hasLost) {
        if (askCommandZone(r, o, o.zone)) { moveObject(r, id, "command"); emit(r, { type: "commander_to_command_zone", id }); changed = true; }
        else o.commanderDeclined = true;
      }
    }
    if (applyLegendRule(r)) changed = true; // 704.5j
    // creatures that die TOGETHER all still see each other's replacement effects (Kalitas exiles what dies in the same combat as Kalitas): the holders of a replacement ability are checked last
    const holdsReplacement = (id: ObjId): boolean => abilitiesOf(r, r.s.objects[id]).some((a) => a.kind === "replacement");
    const sweep = withCharsEpoch(r, () => { // both reads in ONE shared memo: the replacement keys and the characteristics below cost one chars() per permanent together
    const order = r.s.battlefield.map((id) => ({ id, k: Number(holdsReplacement(id)) })).sort((x, y) => x.k - y.k).map((x) => x.id);
    return { order, pre: new Map(order.map((id) => [id, chars(r, id)] as const)) };
    });
    const sbaOrder = sweep.order;
    void 0; // keys computed once (a sort comparator re-derived the abilities of two permanents per comparison); the sort is stable, so the order is unchanged
    // characteristics of every permanent in ONE shared pass (the memo makes a whole-battlefield pass cost about one chars() per permanent); valid until the first change below, then read live
    const changedBefore = changed; changed = false;
    const pre = sweep.pre;
    for (const id of sbaOrder) {
      const o = r.s.objects[id];
      if (!o || o.zone !== "battlefield") continue;
      const c = changed ? chars(r, id) : pre.get(id) ?? chars(r, id);
      if (o.bestowed && !hostOf(r, o)) { o.bestowed = undefined; invalidateIndex(r); emit(r, { type: "bestow_ended", id }); changed = true; continue; } // 702.103f: a bestowed Aura that is not attached becomes a creature again instead of going to the graveyard
      if (c.subtypes.some((s) => s.toLowerCase() === "aura") && !hostOf(r, o) && !(o.attachedPlayer && !player(r, o.attachedPlayer).hasLost) && !(o.auraTarget && r.s.objects[o.auraTarget]?.zone === "graveyard")) { moveObject(r, id, "graveyard"); emit(r, { type: "sba_aura_unattached", id }); changed = true; continue; }
      if (c.subtypes.some((s) => s.toLowerCase() === "aura") && hostOf(r, o) && auraHostRestrictionBroken(r, o, hostOf(r, o)!)) { moveObject(r, id, "graveyard"); emit(r, { type: "sba_aura_illegal", id }); changed = true; continue; } // Daybreak Coronet: no other Aura is attached to its creature any more
      if (unattachIllegal(r, o)) changed = true; // equipment whose host is gone or is no longer a creature (704.5n)
      if (c.types.includes("planeswalker") && (o.counters.loyalty ?? 0) <= 0) { moveObject(r, id, "graveyard"); emit(r, { type: "sba_zero_loyalty", id }); changed = true; continue; }
      if (c.subtypes.some((s) => s.toLowerCase() === "saga") && sagaDone(r, o)) { sacrificeObject(r, id); emit(r, { type: "sba_saga_done", id }); changed = true; continue; } // 714.4: the final chapter ability has left the stack
      if (c.types.includes("battle") && (o.counters.defense ?? 0) <= 0) { moveObject(r, id, "graveyard"); emit(r, { type: "sba_zero_defense", id }); changed = true; continue; }
      if (!c.types.includes("creature") || c.toughness === undefined) continue;
      if (c.toughness <= 0) { moveObject(r, id, "graveyard"); emit(r, { type: "sba_zero_toughness", id }); changed = true; }
      else if (o.damage >= c.toughness || (o.dtHit && o.damage > 0)) { if (destroyBySba(r, id)) changed = true; }
    }
    changed = changed || changedBefore;
    if (!changed) break;
    any = true;
  }
  const left = alive(r);
  // 104.3: a lone survivor who "can't win the game" (the opponents of Herald of Eternal Dawn) does not win. Nobody can ever win then, so the game is recorded as a draw (a real game would never end)
  if (!r.s.gameOver && left.length <= 1 && r.s.players.length > 1) {
    if (left.length === 1 && playerHas(r, left[0].id, "can't win the game") && r.s.config.loneSurvivorCannotWin === "continue") return any; // the real rule: the game goes on
    r.s.gameOver = left.length === 1 && !playerHas(r, left[0].id, "can't win the game") ? { winner: left[0].id, reason: "last player standing" } : left.length === 1 ? { draw: true, reason: "the last player cannot win the game" } : { draw: true, reason: "all players lost simultaneously" };
    emit(r, { type: "game_over", ...r.s.gameOver });
  }
  return any;
}

/** Saga rules (714): the highest chapter number among its chapter abilities, reached by lore counters and with none of its chapter triggers waiting or on the stack. */
function sagaDone(r: Run, o: GameObject): boolean {
  const chapters = abilitiesOf(r, o).filter((a) => a.kind === "triggered" && a.trigger?.chapters).flatMap((a) => a.trigger!.chapters!);
  if (!chapters.length || (o.counters.lore ?? 0) < Math.max(...chapters)) return false;
  return !r.s.triggerQueue.some((t) => t.sourceId === o.id) && !r.s.stack.some((i) => i.sourceId === o.id && i.kind === "triggered");
}

function destroyBySba(r: Run, id: ObjId): boolean {
  if (chars(r, id).keywords.includes("indestructible")) return false;
  if (regenerates(r, id)) return false;
  if (umbraArmor(r, id)) return false;
  emit(r, { type: "destroyed", id, lethalDamage: true });
  moveObject(r, id, "graveyard");
  return true;
}

// ================================================================ triggers

function lkiMatches(f: ObjectFilter, l: Lki, q: QCtx, id: string): boolean {
  for (const k of Object.keys(f)) if (!["types", "notTypes", "subtypes", "controller", "owner", "token", "another", "named", "hasCounter", "zone"].includes(k)) throw new Unsupported(`filter:${k}@leaves_battlefield`);
  const lc = (a: string[]) => a.map((x) => x.toLowerCase());
  if (f.types && !lc(f.types).every((t) => l.types.includes(t))) return false;
  if (f.notTypes && lc(f.notTypes).some((t) => l.types.includes(t))) return false;
  if (f.subtypes && !lc(f.subtypes).every((t) => lc(l.subtypes).includes(t))) return false;
  if (f.controller === "you" && l.controller !== q.controller) return false;
  if (f.controller === "opponent" && l.controller === q.controller) return false;
  if (f.owner === "you" && l.owner !== q.controller) return false;
  if (f.owner === "opponent" && l.owner === q.controller) return false;
  if (f.token !== undefined && l.token !== f.token) return false;
  if (f.another && id === q.source) return false;
  if (f.named && l.name.toLowerCase() !== f.named.toLowerCase()) return false;
  if (f.hasCounter && !((f.hasCounter === "any" ? Object.values(l.counters ?? {}).reduce((a, b) => a + b, 0) : (l.counters ?? {})[f.hasCounter]) > 0)) return false;
  return true;
}

const conditionFactsOf = (r: Run, ab: Ability, q: QCtx) => (ab.trigger?.interveningIf ? conditionFacts(r, ab.trigger.interveningIf, q) : undefined);

function queueTrigger(r: Run, src: ObjId, ab: Ability, controller: PlayerId, ctx: TriggerContext, entering?: ObjId): void {
  const needs = abilityUnsupported(ab);
  if (needs.length && !continuing(r)) { // continue mode: a trigger with an unsupported frame never gets here (printedAbilities leaves it out); unsupported steps are skipped when it resolves
    if (r.s.config.lenient) { emit(r, { type: "unsupported_ignored", source: src, ability: ab.id, needs }); return; }
    throw new Unsupported(needs[0], `${label(r, src)}: triggered ability ${ab.id} needs ${needs.join(", ")}`, needs);
  }
  const q: QCtx = { controller, source: src, eventObj: ctx.eventObj, eventPlayer: ctx.eventPlayer, cast: ctx.cast, x: ctx.x, defenders: ctx.defenders };
  if (ab.trigger?.interveningIf && !evalPredicate(r, ab.trigger.interveningIf, q)) {
    // CR 603.4: the condition was false when the event happened: it never triggers. Silent in play; debug mode (sandbox) leaves a line so a "why did it not trigger" report can be checked
    if (r.s.config.sandbox) emit(r, { type: "trigger_not_triggered", source: src, ability: ab.id, controller, reason: "intervening if", text: ab.text.replace(/\s+/g, " ").slice(0, 300),...(ctx.eventObj ? { cause: ctx.eventObj } : {}), ...(conditionFactsOf(r, ab, q) ? { facts: conditionFactsOf(r, ab, q) } : {}) });
    return;
  }
  for (const c of ab.conditions ?? []) if (c.when === "static" && !evalPredicate(r, c.if, q)) return; // "as long as this Class is level 2 or higher" (the level abilities of a Class)
  // "This ability triggers only once each turn" / "Do this only once each turn" (Twilight Diviner, Ondu Spiritdancer): counted when it triggers, like an activation limit
  if (ab.timing?.limit) {
    const lk = `${ab.timing.limit.per === "game" ? "g:" : "t:"}trig:${src}:${ab.id}`;
    if ((r.s.activations[lk] ?? 0) >= ab.timing.limit.count) return;
    r.s.activations[lk] = (r.s.activations[lk] ?? 0) + 1;
  }
  // Roaming Throne: a triggered ability of ANOTHER creature you control of the chosen type triggers an additional time (once per such permanent)
  let times = 1;
  if (entering && tryObj(r, src)?.zone === "battlefield") {
    const ec = chars(r, entering), types = ec.types, enteringSubs = ec.subtypes.map((x) => x.toLowerCase());
    for (const id of r.s.battlefield) {
      const watcher = obj(r, id);
      for (const ability of abilitiesOf(r, watcher)) {
        if (watcher.controller !== controller) {
          if (ability.scripted?.handler === "suppress_opponent_etb") return;
        } else if (ability.scripted?.handler === "extra_etb_trigger") {
          // params: artifactOrCreature (Panharmonicon), land / subtypes (Ancient Greenwarden: a land; Traveling Chocobo: a land or a Bird), none = any entering permanent
          const ep = ability.scripted.params as { artifactOrCreature?: boolean; land?: boolean; subtypes?: string[] } | undefined;
          const ok = ep?.land || ep?.subtypes ? (!!ep.land && types.includes("land")) || !!ep.subtypes?.some((x) => enteringSubs.includes(x.toLowerCase())) : !ep?.artifactOrCreature || types.includes("artifact") || types.includes("creature");
          if (ok) times++;
        }
      }
    }
  }
  const so = tryObj(r, src);
  if (so && so.zone === "battlefield" && chars(r, src).types.includes("creature")) {
    const subs = chars(r, src).subtypes.map((x) => x.toLowerCase());
    for (const id of r.s.battlefield) { const t = r.s.objects[id]; const ct = t?.chosen?.type?.toLowerCase(); if (t && id !== src && t.controller === controller && ct && subs.includes(ct) && abilitiesOf(r, t).some((x) => x.scripted?.handler === "triggers_additional_time")) times++; }
  }
  // Echoes of Eternity: a triggered ability of a colorless spell / ANOTHER colorless permanent you control triggers an additional time (one per Echoes)
  if (so && (so.zone === "battlefield" || so.zone === "stack") && chars(r, src).colors.length === 0) {
    for (const id of r.s.battlefield) { const t = r.s.objects[id]; if (t && id !== src && t.controller === controller && abilitiesOf(r, t).some((x) => x.scripted?.handler === "extra_trigger_colorless")) times++; }
  }
  for (let i = 0; i < times; i++) r.s.triggerQueue.push({ id: `q${r.s.nextId++}`, sourceId: src, abilityId: ab.id, controller, ctx: structuredClone(ctx), label: `${label(r, src)}: ${ab.text.replace(/\s+/g, " ").slice(0, 80)}` });
}

/** Trigger alternatives of one ability: the main event plus every "alsoOn" event (omitted qualifiers are inherited). */
function triggerAlternatives(tr: TriggerSpec): TriggerSpec[] {
  const out: TriggerSpec[] = [tr];
  for (const alt of tr.alsoOn ?? []) out.push({ ...tr, ...Object.fromEntries(Object.entries(alt).filter(([, v]) => v !== undefined)), alsoOn: undefined } as TriggerSpec);
  return out;
}

/** Which trigger event names an engine event can fire. */
function triggerNames(ev: GameEvent & Record<string, unknown>): string[] {
  if (SIMPLE_EVENTS[ev.type]) return [SIMPLE_EVENTS[ev.type]];
  if (ev.type === "damage") return ["deals_damage", "dealt_damage", ...(ev.combat && !isObjId(ev.target as string) ? ["deals_combat_damage_to_player"] : [])];
  if (ev.type === "zone_change") return ["unspecified"]; // only a trigger that names the zone it goes to (toZone) reads it
  return [ev.type];
}

/** Does this combat / damage event fire the trigger `tr` of holder `h`? Returns the trigger's context. */
function matchCombat(r: Run, tr: TriggerSpec, h: { id: ObjId; controller: PlayerId }, ev: GameEvent & Record<string, unknown>): TriggerContext | null {
  const q: QCtx = { controller: h.controller, source: h.id };
  let actor: string | undefined, actorCtl: PlayerId | undefined;
  if (tr.event === "attack" || tr.event === "block") { actor = ev.id as string; actorCtl = ev.player as string; }
  else if (tr.event === "deals_damage" || tr.event === "deals_combat_damage_to_player") { actor = ev.source as string | undefined; actorCtl = actor && tryObj(r, actor) ? obj(r, actor).controller : undefined; }
  else { actor = ev.target as string; actorCtl = isObjId(actor) ? tryObj(r, actor)?.controller : actor; } // dealt_damage
  if (!actor) return null;
  const s = tr.subject;
  let ok: boolean;
  if (s === undefined) ok = tr.whose ? tr.whose === "each" || (tr.whose === "yours") === (actorCtl === h.controller) : actor === h.id;
  else if (s === "self") ok = actor === h.id;
  else if (s === "you") ok = actorCtl === h.controller;
  else if (s === "each_player") ok = true;
  else if (s === "opponent" || s === "each_opponent") ok = actorCtl !== undefined && actorCtl !== h.controller;
  else if (s === "enchanted" || s === "equipped") { const ho = obj(r, h.id); const host = hostOf(r, ho); ok = !!host && host.id === actor; }
  else if (typeof s === "object") ok = isObjId(actor) && !!tryObj(r, actor) && matchesFilter(r, actor, s as ObjectFilter, q);
  else throw new Unsupported(`trigger:subject:${String(s)}`);
  if (!ok) return null;
  // "attacks for the first time each turn" (Scourge of the Throne): the n-th time THIS creature was declared as an attacker this turn
  if (tr.event === "attack" && tr.nth) { const nth = tr.nth; if (nth.per !== "turn" || r.s.turnLog.filter((e) => e.type === "attack" && e.id === actor).length !== nth.n) return null; }
  if (tr.event === "attack" && tr.alone && r.events.filter((e) => e.type === "attack" && e.batch === ev.batch).length !== 1) return null; // exalted: the whole declared attack is this one creature
  if (tr.event === "attack" && tr.defender) {
    const d = ev.defender as string;
    const mine = d === h.controller || (isObjId(d) && tryObj(r, d)?.controller === h.controller);
    if (tr.defender === "you" ? d !== h.controller : tr.defender === "you_or_your_planeswalkers" ? !mine : mine) return null;
  }
  if (tr.toPlayer === "opponent") { const tg = ev.target as string; if (!tg || isObjId(tg) || tg === h.controller) return null; } // "deals damage to an opponent"
  if (tr.damageSource) {
    const src = ev.source as string | undefined;
    if (!src || !isObjId(src) || !tryObj(r, src) || !matchesFilter(r, src, tr.damageSource, q)) return null;
  }
  if (tr.event === "attack") return { eventObj: ev.id as string, eventPlayer: ev.defendingPlayer as string | undefined };
  if (tr.event === "block") return { eventObj: ev.id as string, eventPlayer: ev.player as string };
  const target = ev.target as string;
  return { eventObj: ev.source as string | undefined, eventPlayer: isObjId(target) ? tryObj(r, target)?.controller : target, amount: ev.amount as number };
}

/** 700.13: targeting an opponent, anything an opponent controls, or a card in an opponent's graveyard is committing a crime (once per spell / ability, however many targets). */
function commitCrime(r: Run, item: StackItem, pid: PlayerId): void {
  const hit = item.parts.some((part) => Object.values(part.targets).some((ids) => ids.some((t) => {
    if (!isObjId(t)) return (r.s.stack.find(entry => entry.id === t)?.controller ?? t) !== pid;
    const o = tryObj(r, t);
    return !!o && (o.zone === "graveyard" ? o.owner !== pid : o.zone !== "stack" ? o.controller !== pid : o.controller !== pid);
  })));
  if (!hit) return;
  emit(r, { type: "crime", player: pid });
  r.s.turnLog.push({ type: "crime", player: pid, ts: r.s.clock });
}

const SCANNED_EVENTS = new Set(["etb", "dies", "cast", "begin_step", "attack", "block", "damage", "cycle", "leaves", "becomes_target", "zone_change", ...Object.keys(SIMPLE_EVENTS)]);

function scanTriggers(r: Run): void {
  const scanWindow = r.scanned;
  while (r.scanned < r.events.length) {
    const evIdx = r.scanned;
    const ev = r.events[r.scanned++] as GameEvent & Record<string, unknown>;
    if (!SCANNED_EVENTS.has(ev.type)) continue;
    fireDelayed(r, ev, evIdx);
    // Saga: as it enters it gets a lore counter (chapter I triggers off it)
    if (ev.type === "etb" && r.s.objects[ev.id as string]?.zone === "battlefield" && chars(r, ev.id as string).subtypes.some((s) => s.toLowerCase() === "saga") ) {
      const sg = r.s.objects[ev.id as string];
      if (abilitiesOf(r, sg).some((a) => a.kind === "keyword" && a.keyword?.name === "read_ahead")) { if ((sg.counters.lore ?? 0) > 0) emit(r, { type: "counter_added", id: sg.id, kind: "lore", amount: sg.counters.lore }); } // read ahead: it entered WITH its lore counters (only the chosen chapter triggers)
      else addCounters(r, [ev.id as string], "lore", 1);
    }
    const names = triggerNames(ev);
    const holders: Array<{ id: ObjId; controller: PlayerId; lki?: boolean }> = r.s.battlefield.map((id) => ({ id, controller: r.s.objects[id].controller }));
    // Explicit graveyard-zone triggers (for example Bloodghast's landfall) are active while the card is there.
    for (const p of r.s.players) for (const id of p.graveyard) {
      const o = r.s.objects[id];
      if (o && abilitiesOf(r, o).some((a) => a.kind === "triggered" && a.zone === "graveyard")) holders.push({ id, controller: o.controller });
    }
    for (const p of r.s.players) for (const id of p.command) if (r.s.objects[id]?.token) holders.push({ id, controller: r.s.objects[id].controller }); // emblems: their abilities work from the command zone
    if (ev.type === "cast" && r.s.objects[ev.id as string]?.zone === "stack" && !holders.some((h) => h.id === ev.id)) holders.push({ id: ev.id as string, controller: ev.player as string }); // "when you cast this spell" (abilities that work on the stack)
    if (ev.type === "cycle" && r.s.objects[ev.id as string] && !holders.some((h) => h.id === ev.id)) holders.push({ id: ev.id as string, controller: ev.player as string }); // "When you cycle this card": it is in the graveyard by now
    if (ev.type === "leaves" && r.s.objects[ev.id as string] && !holders.some((h) => h.id === ev.id)) holders.push({ id: ev.id as string, controller: (ev.lki as Lki).controller, lki: true });
    if (ev.type === "dies") {
      const l = ev.lki as Lki;
      if (!holders.some((h) => h.id === ev.id) && r.s.objects[ev.id as string]) holders.push({ id: ev.id as string, controller: l.controller, lki: true });
    }
    if (ev.type === "dies" || ev.type === "leaves") {
      // CR 603.10a: permanents that left the battlefield in the same moment (one SBA batch, one Wrath) see each other leave / die: a watcher that died with the creature it
      // watches (Athreos with its coin-counter creatures, Blood Artist in a sweeper) still triggers, controlled by whoever controlled it when it left
      for (const e of r.events.slice(scanWindow)) {
        if (e.type !== "leaves" || e.from !== "battlefield" || e.id === ev.id) continue;
        const wid = e.id as string;
        if (!holders.some((h) => h.id === wid) && r.s.objects[wid]) holders.push({ id: wid, controller: (e.lki as Lki).controller, lki: true });
      }
    }
    if (ev.type === "damage" && ev.source && isObjId(ev.source as string)) {
      const sid = ev.source as string;
      if (!holders.some((h) => h.id === sid) && r.s.objects[sid]?.zone !== "battlefield" && r.s.objects[sid]) holders.push({ id: sid, controller: r.s.lki[sid]?.controller ?? r.s.objects[sid].controller, lki: true });
    }
    // every holder's effective abilities in ONE shared characteristics memo (nothing changes between these reads): with N permanents this is N layer passes, not N x (a nested static's own scan)
    // a permanent whose PRINTED abilities have no trigger for this event cannot have one after layer 6 either unless something in play grants abilities: skip its layer pass
    const mayGrant = abilityGrantsActive(r);
    const printedReacts = (ho: GameObject): boolean => rawPrintedAbilities(r, ho).some((a) => a.kind === "triggered" && !!a.trigger && triggerAlternatives(a.trigger).some((tr) => names.includes(tr.event)));
    // the matching loop stays inside the SAME memo: queueing a trigger changes nothing a characteristics pass reads, and without this every queued trigger (26 Archons x each Pegasus entering) re-derived the layers of the whole battlefield
    withCharsEpoch(r, () => {
    const holderAbilities = holders.map((h) => { const ho = r.s.objects[h.id]; if (!ho) return undefined; if (!mayGrant && !h.lki && ho.zone === "battlefield" && !ho.faceDown && !ho.mutateStack && !printedReacts(ho)) return []; return abilitiesOf(r, ho); });
    for (const [hi, h] of holders.entries()) {
      const o = r.s.objects[h.id];
      if (!o) continue;
      for (const ab of holderAbilities[hi] ?? []) {
        if (ab.kind !== "triggered" || !ab.trigger) continue;
        if (h.lki && o.leftLost?.includes(ab.id)) continue; // it had lost this ability on the battlefield (Utter Insignificance): no look-back trigger
        if (ab.scripted?.handler === "tapped_for_mana" && !ev.forMana) continue; // Treasure Nabber: only a tap made to pay a MANA ability counts
        if (ab.scripted?.handler === "mana_rider_text") continue; // Path of Ancestry: the rider belongs to the mana (manapool.ts), not to a cast trigger
        if (ab.scripted?.handler === "tapped_for_colorless_mana" || ab.scripted?.handler === "tapped_for_mana_bonus") continue; // Forsaken Monument: not a stack trigger, mana.ts adds the extra {C} when the permanent is tapped for mana
        if (!(h.lki || (ab.zone ?? "battlefield") === o.zone || (ev.type === "cycle" && ab.zone === "hand" && o.id === ev.id))) continue;
        for (const tr of triggerAlternatives(ab.trigger)) {
          try {
          if (!SUPPORTED_TRIGGER_EVENTS.has(tr.event) || !names.includes(tr.event)) continue;
          if (r.s.config.mirrorHeadless?.skipTriggerEvents.includes(tr.event)) { emit(r, { type: "trigger_suppressed", source: h.id, event: tr.event }); continue; }
          const q: QCtx = { controller: h.controller, source: h.id };
          const subject = tr.subject;
          let match = false;
          let ctx: TriggerContext = {};
          if (ev.type === "etb") {
            const eid = ev.id as string;
            match = subject === undefined || subject === "self" ? eid === h.id : typeof subject === "object" && matchesFilter(r, eid, subject as ObjectFilter, q);
            if (match && tr.fromZone && tr.fromZone !== ev.from) match = false; // "entered from a graveyard"
            ctx.eventObj = eid; ctx.eventPlayer = ev.player as string; ctx.sourceTs = o.timestamp;
            if (match && eid === h.id && o.castX !== undefined) ctx.x = o.castX; // "When this creature enters, ... mana value X or less" (kicker X): the X it was cast with
          } else if (ev.type === "dies") {
            const eid = ev.id as string, l = ev.lki as Lki;
            match = subject === undefined || subject === "self" ? eid === h.id : subject === "enchanted" || subject === "equipped" ? obj(r, h.id).attachedTo === eid : typeof subject === "object" && lkiMatches(subject as ObjectFilter, l, q, eid); // enchanted / equipped: still attached when it left (SBA unattach runs after the trigger scan)
            ctx.eventObj = eid; ctx.eventPlayer = l.controller; ctx.lki = l;
          } else if (ev.type === "cast") {
            const who = ev.player as string;
            // no subject: "Whenever an opponent casts their first spell each turn" names only WHO casts (trigger.whose), any spell counts
            if (subject === undefined && !tr.whose) throw new Unsupported("trigger:cast_without_subject", `${label(r, h.id)}: cast trigger needs a subject or a "whose"`);
            if (subject === undefined) match = tr.whose === "each" || (tr.whose === "yours") === (who === h.controller);
            else if (subject === "each_player") match = true;
            else if (subject === "self") match = ev.id === h.id;
            else if (subject === "you") match = who === h.controller;
            else if (subject === "opponent" || subject === "each_opponent") match = who !== h.controller;
            else if (typeof subject === "object") {
              match = matchesFilter(r, ev.id as string, subject as ObjectFilter, q);
              // "Whenever an opponent casts a noncreature spell" (Mystic Remora): the caster's side is scoped by `whose` even when the subject is a spell filter
              if (match && tr.whose && tr.whose !== "each" && (tr.whose === "yours") !== (who === h.controller)) match = false;
            }
            else throw new Unsupported(`trigger:subject:${String(subject)}`);
            // "their first NONCREATURE spell each turn": the count is per caster and only over spells matching the type filter (a creature spell does not use it up)
            if (match && tr.nth) {
              const sf = typeof subject === "object" ? (subject as ObjectFilter) : undefined;
              const lc = (a: string[] | undefined) => (a ?? []).map((x) => x.toLowerCase());
              const need = lc(sf?.types), ban = lc(sf?.notTypes);
              match = r.s.turnLog.filter((e) => {
                if (e.type !== "cast" || e.player !== who) return false;
                const ty = lc(e.types as string[] | undefined);
                return need.every((x) => ty.includes(x)) && !ban.some((x) => ty.includes(x));
              }).length === tr.nth.n;
            }
            // "Whenever you cast an Aura spell that targets a modified permanent you control" (Pearl-Ear): some target of the spell matches the filter
            if (match && tr.spellTargets) { const sf = tr.spellTargets; const ts = (ev.targets as Array<Record<string, string[]>> | undefined) ?? []; match = ts.some((p) => Object.values(p).some((ids) => ids.some((t) => isObjId(t) && !!tryObj(r, t) && matchesFilter(r, t, sf, q)))); }
            ctx.eventObj = ev.id as string; ctx.eventPlayer = who;
            const castItem =r.s.stack.find((i) => i.objectId === ev.id);
            ctx.cast = castItem?.cast;
            if (ab.scripted?.handler === "count_spell_colors") ctx.amount = chars(r, ev.id as string).colors.length; // Ramos: a counter for each of the spell's colors
            if (subject === "self" && castItem) {
              // storm: the number of spells cast before this one this turn; otherwise "for each creature sacrificed" / X of the spell
              ctx.amount = ab.scripted?.handler === "storm" ? r.s.turnLog.filter((e) => e.type === "cast").length - 1 : (castItem.sacrificed?.length ?? castItem.x);
              ctx.x = castItem.x;
            }
          } else if (ev.type === "leaves") {
            const eid = ev.id as string, l = ev.lki as Lki;
            if ((tr.fromZone ?? "battlefield") !== ev.from) continue; // leaves triggers mean the battlefield unless they name a zone
            if (tr.toZone && tr.toZone !== ev.to) continue;
            match = subject === undefined || subject === "self" ? eid === h.id : subject === "enchanted" || subject === "equipped" ? obj(r, h.id).attachedTo === eid : typeof subject === "object" && lkiMatches(subject as ObjectFilter, l, q, eid); // enchanted / equipped: still attached when it left (SBA unattach runs after the trigger scan)
            ctx.eventObj = eid; ctx.eventPlayer = l.controller; ctx.lki = l;
          } else if (ev.type === "zone_change") {
            // "a creature card is put into a graveyard from anywhere other than the battlefield" (Syr Konrad): a trigger that names the zone it goes to
            if (!tr.toZone || tr.event !== "unspecified" || tr.toZone !== ev.to || (tr.notFromZone && tr.notFromZone === ev.from) || (tr.fromZone && tr.fromZone !== ev.from)) continue;
            const eid = ev.id as string;
            match = typeof subject === "object" && !!tryObj(r, eid) && matchesFilter(r, eid, subject as ObjectFilter, q);
            ctx.eventObj = eid; ctx.eventPlayer = ev.owner as string;
          } else if (ev.type === "becomes_target") {
            const tid = ev.id as string;
            if (subject === undefined || subject === "self") match = tid === h.id && !(ab.keyword?.name.toLowerCase() === "ward" && ev.player === h.controller); // ward: only spells / abilities an opponent controls
            else if (typeof subject === "object") match = !!tryObj(r, tid) && matchesFilter(r, tid, subject as ObjectFilter, q); // "whenever a Dragon you control becomes the target of ..."
            else throw new Unsupported("trigger:becomes_target.subject");
            if (match && (tr.whose === "opponents" || tr.whose === "yours") && (tr.whose === "yours") !== (ev.player === h.controller)) match = false;
            ctx.eventObj = ev.by as string; ctx.eventPlayer = ev.player as string;
          } else if (ev.type === "cycle") {
            const who = ev.player as string;
            if (subject === undefined || subject === "self") match = ev.id === h.id;
            else if (subject === "you") match = who === h.controller;
            else if (subject === "each_player") match = true;
            else if (subject === "opponent" || subject === "each_opponent") match = who !== h.controller;
            else if (typeof subject === "object") match = matchesFilter(r, ev.id as string, subject as ObjectFilter, q);
            else throw new Unsupported(`trigger:subject:${String(subject)}`);
            ctx.eventObj = ev.id as string; ctx.eventPlayer = who; ctx.x = ev.x as number | undefined;
          } else if (SIMPLE_EVENTS[ev.type]) {
            const c = matchSimple(r, ev, tr, h, evIdx);
            if (c) { match = true; ctx = c; }
          } else if (ev.type === "begin_step") {
            if (ev.step !== tr.step) continue;
            const whose = tr.whose ?? "yours";
            match = tr.subject === "enchanted" ? obj(r, h.id).attachedPlayer === ev.player : whose === "each" || (whose === "yours") === (ev.player === h.controller); // "each of enchanted player's postcombat main phases"
            ctx.eventPlayer = ev.player as string;
          } else {
            // attack / block / damage
            if (tr.batch && ev.batch !== undefined) {
              const key = `${h.id}:${ab.id}:${tr.event}:${String(ev.batch)}`;
              const seen = (r.seenBatch ??= new Set());
              if (seen.has(key)) continue;
              seen.add(key);
              const hitEvs = r.events.filter((e) => e.type === ev.type && e.batch === ev.batch && triggerNames(e as never).includes(tr.event));
              const hitCtxs = hitEvs.map((e) => ({ e, c: matchCombat(r, tr, h, e as never) })).filter((x): x is { e: typeof x.e; c: TriggerContext } => !!x.c);
              if (hitCtxs.length < (tr.minCount ?? 1)) continue;
              ctx = hitCtxs[0].c; match = true;
              if (tr.event === "attack") {
                // the defenders of the whole batch (attacked_defender) and, for "whenever another player attacks", that player is the attacker
                ctx.defenders = [...new Set(hitCtxs.map((x) => String((x.e as Record<string, unknown>).defender)))];
                if (tr.whose === "opponents" || tr.whose === "each") ctx.eventPlayer = String((hitCtxs[0].e as Record<string, unknown>).player);
              }
              if (tr.event === "attack" || tr.event === "block") {
                // "draw that many cards": the number of matching attackers / blockers in the batch (event_amount), and which they are
                ctx.amount = hitCtxs.length; ctx.batchObjs = hitCtxs.map((x) => String(x.c.eventObj));
              }
            } else {
              const c = matchCombat(r, tr, h, ev);
              if (c) { match = true; ctx = c; }
            }
          }
          if (match && tr.batch && !["attack", "block", "damage"].includes(ev.type)) {
            // "whenever one or more ...": everything one resolution / action did is ONE batch, so it triggers once for it
            const key = `${h.id}:${ab.id}:${tr.event}:w${scanWindow}`;
            const seen = (r.seenBatch ??= new Set());
            if (seen.has(key)) match = false; else {
              seen.add(key);
              if (ev.type === "etb") ctx.batchObjs = r.events.slice(scanWindow).filter((e) => e.type === "etb" && (!tr.fromZone || tr.fromZone === e.from) && typeof subject === "object" && !!tryObj(r, e.id as string) && matchesFilter(r, e.id as string, subject as ObjectFilter, q)).map((e) => e.id as string);
              if (ctx.batchObjs && ctx.amount === undefined) ctx.amount = ctx.batchObjs.length; // "that many"
            }
          }
          if (match) queueTrigger(r, h.id, ab, h.controller, ctx, ev.type === "etb" ? ev.id as ObjId : undefined);
          } catch (e) {
            // continue mode: a trigger the engine cannot evaluate (a subject / filter it does not know) is skipped and reported, the scan goes on
            if (!(e instanceof Unsupported) || !continuing(r)) throw e;
            emitUnresolved(r, { source: h.id, ability: ab, needs: e.all, effect: "ignored", clause: ab.text });
          }
        }
      }
    }
    });
  }
}

/**
 * State triggers ("When there are four or more page counters on this, ..." = event unspecified, subject self, with a condition): they fire when
 * the condition becomes true and not again while the ability is already waiting or on the stack (603.8).
 */
function queueStateTriggers(r: Run): void {
  // abilities read in one shared memo first (queueing a trigger changes nothing a characteristics pass reads); a permanent with no printed state trigger has none unless something grants abilities
  const mayGrant = abilityGrantsActive(r);
  const isState = (a: Ability): boolean => a.kind === "triggered" && !!a.trigger && a.trigger.event === "unspecified" && !!a.trigger.interveningIf;
  const abil = withCharsEpoch(r, () => r.s.battlefield.map((id) => { const o = r.s.objects[id]; return !mayGrant && !o.faceDown && !o.mutateStack && !rawPrintedAbilities(r, o).some(isState) ? [] : abilitiesOf(r, o); }));
  for (const [bi, id] of r.s.battlefield.entries()) {
    const o = r.s.objects[id];
    for (const ab of abil[bi]) {
      const tr = ab.trigger;
      if (ab.kind !== "triggered" || !tr || tr.event !== "unspecified" || !tr.interveningIf || !(tr.subject === undefined || tr.subject === "self")) continue;
      if (r.s.triggerQueue.some((t) => t.sourceId === id && t.abilityId === ab.id) || r.s.stack.some((i) => i.sourceId === id && i.abilityId === ab.id)) continue;
      queueTrigger(r, id, ab, o.controller, {});
    }
  }
}

/** Delayed triggers ("at the beginning of the next end step", "when it dies this turn") that this event brings due go to the trigger queue. */
function fireDelayed(r: Run, ev: GameEvent & Record<string, unknown>, idx: number): void {
  for (const dt of [...delayeds(r)]) {
    if (idx < (r.dtBorn?.[dt.id] ?? 0)) continue;
    let due = false;
    if (dt.at.event === "begin_step") {
      if (ev.type === "begin_step" && ev.step === dt.at.step) due = dt.at.whose === "each" || (dt.at.whose === "yours") === (ev.player === dt.controller);
    } else if (dt.at.event === "deals_combat_damage_to_player") {
      if (ev.type === "damage" && ev.combat && !isObjId(ev.target as string) && dt.at.ids.includes(ev.source as string)) due = true;
    } else if ((ev.type === "dies" || ev.type === "leaves") && dt.at.event === ev.type && dt.at.ids.includes(ev.id as string)) due = true;
    if (!due) continue;
    r.s.delayedTriggers = delayeds(r).filter((x) => x.id !== dt.id);
    r.s.triggerQueue.push({ id: `q${r.s.nextId++}`, sourceId: dt.source, abilityId: "delayed", controller: dt.controller, ctx: structuredClone(dt.ctx), label: dt.label, delayed: { steps: dt.steps, targets: dt.targets } });
  }
}

/** SBA + trigger scan until stable; returns true if a decision was created (triggers wait for it). */
function settle(r: Run): boolean {
  for (let guard = 0; guard < 10000; guard++) {
    scanTriggers(r); // before the state-based actions: a creature that deals damage and dies in the same moment still triggers
    sba(r);
    scanTriggers(r);
    queueStateTriggers(r);
    if (r.s.gameOver) return false;
    if (r.s.triggerQueue.length === 0) return false;
    if (r.s.config.batchTriggers) r.s.triggerQueue = collapseQueue(r.s.triggerQueue, (t) => { const o = tryObj(r, t.sourceId); const ability = o ? abilitiesOf(r, o).find((a) => a.id === t.abilityId) : undefined; return o && ability ? { ability, identity: sourceIdentity(o) } : undefined; }); // many identical triggers -> one stack item with a count
    if (placeNextTrigger(r)) return true;
  }
  throw new LoopDetected("trigger placement did not terminate");
}

const CAUSE_VERB: Record<string, string> = {
  etb: "entered the battlefield", dies: "died", leaves: "left the battlefield", cast: "was cast", attack: "attacked", block: "blocked", draw: "drew", discard: "discarded",
  gain_life: "gained life", lose_life: "lost life", sacrifice: "was sacrificed", becomes_target: "became a target", unlock_door: "had a door unlocked", token_created: "was created", counter_put: "got a counter"
};
/** An ordering option for a queued trigger: its source object, full ability text and the object that caused it (see DecisionOption). */
function triggerOption(r: Run, t: QueuedTrigger): DecisionOption {
  const src = tryObj(r, t.sourceId);
  const ab = src ? abilitiesOf(r, src).find((a) => a.id === t.abilityId) : undefined;
  const text = (ab?.text ?? t.label).replace(/\s+/g, " ");
  const cause = t.ctx.eventObj;
  const ev = ab?.trigger?.event;
  const group = [t.sourceId, t.abilityId, t.ctx.eventObj ?? "", t.ctx.eventPlayer ?? "", t.ctx.amount ?? "", t.ctx.x ?? "", (t.ctx.batchObjs ?? []).join(","), (t.ctx.defenders ?? []).join(","), t.delayed ? t.id : ""].join("|");
  return { id: t.id, label: t.count && t.count > 1 ? `x${t.count} ${t.label}` : t.label, ...(src ? { source: t.sourceId } : {}), text, ...(cause && tryObj(r, cause) ? { cause, ...(ev && CAUSE_VERB[ev] ? { causeLabel: CAUSE_VERB[ev] } : {}) } : {}), group };
}

/** Puts the next trigger (APNAP order) on the stack. Returns true if it needs a decision first. */
function placeNextTrigger(r: Run): boolean {
  for (const p of apnap(r)) {
    const group = r.s.triggerQueue.filter((t) => t.controller === p.id);
    if (!group.length) continue;
    if (group.length > 1 && !group.every((t) => t.ordered)) {
      setPending(r, {
        kind: "order_triggers", player: p.id,
        prompt: { title: "Order your triggered abilities", instruction: "Choose the order your triggered abilities RESOLVE: the first one in the list resolves first (they go on the stack in the opposite order)." },
        options: group.map((t) => triggerOption(r, t)), min: group.length, max: group.length
      }, { t: "triggers", stage: "order", player: p.id });
      return true;
    }
    const t = group[0] as QueuedTrigger;
    const draft: Draft = { kind: "triggered", player: p.id, sourceId: t.sourceId, abilityId: t.abilityId, trigger: t.ctx, triggerId: t.id, cast: t.ctx.cast, x: t.ctx.x, xChosen: t.ctx.x !== undefined, ...(t.count && t.count > 1 ? { count: t.count, sources: t.sources } : {}) };
    if (t.delayed) draft.parts = [{ specs: [], steps: t.delayed.steps, targets: structuredClone(t.delayed.targets) }];
    let res: ReturnType<typeof advanceDraft>;
    try { res = advanceDraft(r, draft); } catch (e) {
      if (e instanceof Reject && e.code === "illegal_target") { r.s.triggerQueue = r.s.triggerQueue.filter((x) => x.id !== t.id); emit(r, { type: "trigger_removed", source: t.sourceId, reason: "no legal target" }); return false; }
      throw e;
    }
    if (res === "committed") return false;
    setPending(r, res.ask, { t: "draft", draft, stage: res.stage });
    return true;
  }
  return false;
}

export { opponentsOf, makeLki, resolveObjs, promptForModes, type Prompt, type CastInfo };

// ================================================================ "you may play the exiled card" while an ability resolves (hideaway)

/**
 * Cards a resolving ability lets its controller cast / play right now (permission_to_play without a duration): after the ability has
 * finished, the first queued card is cast (or played, for a land) ignoring timing. The step already asked whether the player wants to
 * ("may"); a card that cannot be cast any more (no legal target...) is simply not cast. Returns true when the cast started a decision
 * or finished the resolution itself (the caller must not call finish again).
 */
function runCastNow(r: Run): boolean {
  while (r.castNow?.length) {
    const q = r.castNow.shift()!;
    const o = tryObj(r, q.id);
    // never drop a free cast silently: the log says why it did not happen (the card changed zones, or another question was already open)
    if (!o || o.timestamp !== q.ts || r.s.pending) { emit(r, { type: "cast_now_failed", player: q.player, id: q.id, code: r.s.pending && o ? "interrupted" : "gone", reason: r.s.pending && o ? "another decision was open" : "the card is no longer there" }); continue; }
    const snap = structuredClone(r.s), nEvents = r.events.length;
    r.ignoreTiming = true;
    try {
      if (chars(r, o.id).types.includes("land")) playLand(r, { type: "playLand", player: q.player, cardId: o.id });
      else {
        const perm = permissionsFor(r, o, q.player).find((d) => d.permission!.allow.includes("spell"));
        r.castingMiracle = !!q.option;
        castSpell(r, { type: "castSpell", player: q.player, cardId: o.id, ...(q.option ? { option: q.option } : perm ? { option: `perm:${perm.id}` } : {}) });
      }
      return true;
    } catch (e) {
      if (!(e instanceof Reject)) throw e;
      r.s = snap; r.events.length = nEvents; invalidateIndex(r);
      r.s.durableEffects = (r.s.durableEffects ?? []).filter((d) => !(d.permission?.objectId === q.id && d.permission.objectTs === q.ts));
      emit(r, { type: "cast_now_failed", player: q.player, id: q.id, code: e.code, reason: e.message }); // the card stays in its (public) zone: the log can name it
      if (q.elseToHand && tryObj(r, q.id)?.timestamp === q.ts) moveObject(r, q.id, "hand");
    } finally { r.ignoreTiming = false; r.castingMiracle = false; }
  }
  return false;
}
