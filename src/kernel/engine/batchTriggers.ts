// Trigger batching (config.batchTriggers). One land entering with 100 Scute Swarms out queues ~200 IDENTICAL landfall triggers (one per Swarm, doubled by Greenwarden); as 200
// stack items every one costs three priority passes (and a "respond?" window for a human). When the triggers are interchangeable and nobody has a decision to make inside
// them, they are collapsed into ONE queued trigger / stack item with a `count` and the list of its `sources`; resolving it runs the ability's steps `count` times in a row,
// once per source (resolve.ts, resolveBatch).
//
// Eligible = same controller, same trigger context (they come from the same event), same ability (identical steps) on sources with the same identity (same card / token /
// copy values: "copy this creature" must give the same result), at least BATCH_MIN of them, and the ability has no target, no "may" / optional, no intervening "if",
// no mode, no scripted handler, and its steps are all in the PURE list below (nothing that asks the player anything). Triggers of different cards never merge.
// Deliberate rules deviation (CR 603.3b / 117.3b: priority between every trigger): players only get priority once for the batch, not between its triggers.
import type { Ability, Step } from "../schema";
import type { GameObject, ObjId, QueuedTrigger } from "./types";

export const BATCH_MIN = 4;

/** step kinds that never ask a question when they have no "optional" / unless-pay / opponent-pick on them */
const PURE_KINDS = new Set(["create_tokens", "copy", "draw_cards", "life_change", "drain", "put_counters_on_self", "add_counters", "investigate", "mill", "if_else"]);

function pureStep(s: Step): boolean {
  if (!PURE_KINDS.has(s.kind)) return false;
  if (s.optional || s.unlessPay || s.optionalCost || s.reflexive || s.tokenAttacking || s.divided || s.who === "opponent") return false;
  if (s.kind === "copy" && !(s.what === "self" && s.token === true)) return false;
  if ((s.kind === "add_counters" || s.kind === "put_counters_on_self") && s.target !== undefined && s.target !== "self") return false;
  return pureSteps(s.then) && pureSteps(s.else) && pureSteps(s.steps);
}
function pureSteps(steps: Step[] | undefined): boolean { return (steps ?? []).every(pureStep); }

/** can many copies of this triggered ability be resolved as one batch? */
export function batchableAbility(ab: Ability | undefined): boolean {
  if (!ab || ab.kind !== "triggered" || !ab.steps?.length) return false;
  if (ab.optional || ab.modes || ab.targets?.length || ab.scripted || ab.trigger?.interveningIf || ab.conditions?.length) return false;
  return pureSteps(ab.steps);
}

/** what makes two sources interchangeable: the same card / token / copy values */
export const sourceIdentity = (o: GameObject): string => `${o.cardName}|${o.face ?? ""}|${o.faceDown ? 1 : 0}|${JSON.stringify(o.token ?? null)}|${JSON.stringify(o.copyDef ?? null)}`;

export interface TriggerInfo { ability: Ability; identity: string }

/** queued trigger -> its ability and its source's identity (undefined when the source or ability cannot be found) */
export type TriggerInfoFn = (t: QueuedTrigger) => TriggerInfo | undefined;

/** the sources a queued trigger stands for (a batch lists them all) */
export const sourcesOf = (t: QueuedTrigger): ObjId[] => t.sources ?? [t.sourceId];

/**
 * The queue with runs of identical eligible triggers merged into one entry (placed where the first of them was; `count` = their number, `sources` = their sources in queue
 * order). Entries that already carry a count (an earlier collapse) are merged too. Returns the same array when nothing merges.
 */
export function collapseQueue(queue: QueuedTrigger[], info: TriggerInfoFn, min = BATCH_MIN): QueuedTrigger[] {
  if (queue.length < 2) return queue;
  const groups = new Map<string, { members: QueuedTrigger[]; ok: boolean }>();
  for (const t of queue) {
    if (t.delayed) continue;
    const i = info(t);
    const k = `${t.controller}|${t.abilityId}|${JSON.stringify({ ...t.ctx, sourceTs: undefined })}|${i ? i.identity : `?${t.id}`}`;
    const g = groups.get(k);
    if (g) g.members.push(t); else groups.set(k, { members: [t], ok: !!i && batchableAbility(i.ability) });
  }
  const merged = new Map<string, QueuedTrigger>(); // id of the first member -> the merged entry
  const dropped = new Set<string>();
  for (const g of groups.values()) {
    const total = g.members.reduce((n, t) => n + (t.count ?? 1), 0);
    if (!g.ok || g.members.length < 2 || total < min) continue;
    const first = g.members[0];
    merged.set(first.id, { ...first, count: total, sources: g.members.flatMap(sourcesOf), ...(g.members.every((t) => t.ordered) ? { ordered: true } : { ordered: undefined }) });
    for (const t of g.members.slice(1)) dropped.add(t.id);
  }
  if (!merged.size) return queue;
  return queue.filter((t) => !dropped.has(t.id)).map((t) => merged.get(t.id) ?? t);
}
