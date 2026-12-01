// What a friend may ask the host to do in a KERNEL game, as data (the kernel twin of intentSpecs.ts; same relay, same POST /api/mp/intent).
// Every wire name is either a table callback (the `on*` names ThreeGameTable already takes, run through the seat's controller.tableProps()) or one of the
// few kernel-only names below. Each entry has a zod schema for its args; an arg that names a seat (`seatArgs`) is REPLACED by the sender's seat on the host,
// so a friend can never act for another seat. Anything not listed is refused. Raw kernel Actions never cross the wire: `legalAction` carries a legal-action id
// that the host re-resolves against the live position for that seat only.
import { z, type ZodTypeAny } from "zod";

const id = z.string().min(1).max(200);
const index = z.number().int().min(0).max(99);
const position = z.object({ x: z.number().finite().min(-1000).max(1000), z: z.number().finite().min(-1000).max(1000) }).strict();
const smallText = z.string().max(500);
const choice = z
  .object({
    ids: z.array(id).max(300).optional(),
    number: z.number().finite().optional(),
    yes: z.boolean().optional(),
    cancel: z.boolean().optional(),
    assign: z.record(z.string().max(200), z.number().finite()).optional(),
    place: z.object({ toBottom: z.array(id).max(300).optional(), toGraveyard: z.array(id).max(300).optional(), top: z.array(id).max(300).optional() }).strict().optional(),
    payWith: z.array(id).max(300).optional()
  })
  .strict();

/** Zod tuple that also accepts a SHORTER array (trailing optional args JSON dropped) by padding with undefined. */
function tup(...items: ZodTypeAny[]) {
  return z.preprocess((value) => (Array.isArray(value) && value.length < items.length ? [...value, ...Array.from({ length: items.length - value.length }, () => undefined)] : value), z.tuple(items as [ZodTypeAny, ...ZodTypeAny[]]));
}
const none = z.tuple([]);
const zero: KernelIntentSpec = { schema: none, arity: 0 };

export interface KernelIntentSpec {
  schema: ZodTypeAny;
  /** indices of args that carry a seat id; the host overwrites them with the acting seat */
  seatArgs?: number[];
  /** how many args the wire call carries */
  arity: number;
}

const own = (...items: ZodTypeAny[]): KernelIntentSpec => ({ schema: tup(...items), seatArgs: [0], arity: items.length });
const plain = (...items: ZodTypeAny[]): KernelIntentSpec => ({ schema: tup(...items), arity: items.length });

export const KERNEL_INTENT_SPECS = {
  // kernel-only wire names
  legalAction: plain(id), // run one listed legal action by its id
  answerDecision: plain(id, choice), // decision id + the answer
  pickToggleCard: plain(id), pickToggleSeat: plain(id), pickConfirm: zero, pickCancel: zero, pickList: zero, // the board-pick banner
  showList: plain(id, z.boolean()),
  setStackChosen: plain(z.number().int().min(1).max(200).optional()),
  // table callbacks (names = ThreeGameTable props; the host runs controller.tableProps()[name])
  onSelectHandCard: plain(id),
  onInspectCard: plain(id),
  onCloseInspectCard: zero,
  onPlayCard: own(id, id, position.optional(), z.string().max(20).optional()),
  onPlayCardFace: own(id, id, index),
  onCastCommander: own(id, position.optional()),
  onCastFromExile: own(id, id, position.optional()),
  onCastFromGraveyard: own(id, id, position.optional()),
  onTapForMana: own(id, id),
  onChooseMana: plain(smallText),
  onCancelManaChoice: zero,
  onActivateSacrificeAbility: own(id, id, index.optional()),
  onActivateTapAbility: own(id, id, index.optional()),
  onActivateSelfUntap: own(id, id, index.optional()),
  onActivateGenericMana: own(id, id, index.optional()),
  onActivateEquip: own(id, id),
  onActivateManlandAnimation: own(id, id),
  onActivateScriptedAbility: own(id, id),
  onActivateGraveyardAbility: own(id, id),
  onActivateLoyalty: own(id, id, z.number().int().min(-100).max(100), smallText),
  onPassPriority: zero,
  onSetBatchMarker: plain(id, z.array(z.number().int().min(1).max(100000)).max(50)), // where the seat wants priority inside a batch of identical triggers (stack item id, positions)
  onResolveRounds: plain(z.number().int().min(1).max(1000)), // loop shortcut (CR 731): resolve the top of the stack this many times in a row
  onSetLoopMarker: plain(z.number().int().min(0).max(1000)), // interrupt marker: stop a shortcut after this many rounds and give this seat priority (0 clears)
  onAdvanceTurn: zero,
  onEndTurn: zero,
  onDeclareAttack: plain(id, z.string().max(200)),
  onToggleBlocker: plain(id),
  onConfirmBlockers: zero,
  onPassBlocks: zero,
  onRespondWithSelectedCard: zero,
  onToggleTapCard: own(id, id),
  onMoveBattlefieldCard: own(id, id, position),
  onTogglePhaseStop: plain(z.string().max(60), index),
  onToggleStopOnStackResponse: zero,
  onToggleStopOnAttacked: zero,
  onToggleStopOnTargeted: zero,
  onToggleStopOnChoicePrompt: zero,
  onToggleStopOnOwnTrigger: zero,
  onToggleFullControl: zero,
  onToggleYield: zero,
  onStopNext: zero
} as const satisfies Record<string, KernelIntentSpec>;

export type KernelIntentName = keyof typeof KERNEL_INTENT_SPECS;
export const KERNEL_INTENT_NAMES = Object.keys(KERNEL_INTENT_SPECS) as KernelIntentName[];

export function isKernelIntentName(name: string): name is KernelIntentName {
  return Object.prototype.hasOwnProperty.call(KERNEL_INTENT_SPECS, name);
}

/** the number of args a wire name takes (the guest sends exactly this many; a click event never goes on the wire) */
export function kernelIntentArity(name: string): number {
  return isKernelIntentName(name) ? (KERNEL_INTENT_SPECS[name] as KernelIntentSpec).arity : 0;
}

/**
 * Validate one intent: returns the args (seat args already replaced by `seatId`) or a refusal. Pure; the host group then runs it.
 * JSON turns a skipped optional arg into null, which is read back as undefined.
 */
export function checkKernelIntent(name: string, rawArgs: unknown, seatId: string): { ok: true; args: unknown[] } | { ok: false; reason: string } {
  if (!isKernelIntentName(name)) return { ok: false, reason: `unknown intent ${name}` };
  const spec: KernelIntentSpec = KERNEL_INTENT_SPECS[name];
  const prepared = Array.isArray(rawArgs) ? rawArgs.map((a) => (a === null ? undefined : a)) : rawArgs;
  const parsed = spec.schema.safeParse(prepared);
  if (!parsed.success) return { ok: false, reason: `bad arguments for ${name}` };
  const args = [...(parsed.data as unknown[])];
  for (const i of spec.seatArgs ?? []) args[i] = seatId;
  return { ok: true, args };
}
