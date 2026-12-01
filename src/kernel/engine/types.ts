// Kernel engine state model. Everything here is plain JSON (no Map/Set/class instances) so a state can be
// serialized, snapshotted and compared with toEqual. See README.md for the protocol.

import type { Ability, Card, Phase, Prompt, ReplacementSpec, Step, TargetSpec, Zone } from "../schema";

export type PlayerId = string;
/** Object ids are "#<n>"; player ids are whatever the host chose and must not start with "#". */
export type ObjId = string;
export const isObjId = (id: string): boolean => id.startsWith("#");

export type ManaColor = "W" | "U" | "B" | "R" | "G" | "C";
export const MANA_COLORS: readonly ManaColor[] = ["W", "U", "B", "R", "G", "C"];
export type ManaPool = Record<ManaColor, number>;

// ---------------------------------------------------------------- card definitions (host-provided lookup)

/** What the engine needs to know about a card. `kernel` is the v2 card JSON from data/kernel-drafts. */
export interface CardDef {
  name: string;
  /** e.g. "{2}{U}{U}"; absent for lands/tokens */
  manaCost?: string;
  types: string[];            // lowercase: "creature", "instant", "land", "artifact"...
  subtypes?: string[];        // as printed: "Swamp", "Sphinx"
  supertypes?: string[];      // "legendary", "basic"
  /** omitted -> derived from manaCost */
  colors?: string[];
  power?: number;
  toughness?: number;
  /** planeswalkers: starting loyalty (enters with this many loyalty counters) */
  loyalty?: number;
  /**
   * Double-faced / modal double-faced / split cards: the host-provided characteristics of the OTHER faces by face name (the faces are the
   * distinct `face` values of the card's abilities, front first; the front face uses the fields above). A face missing here uses the front's.
   */
  faces?: Record<string, FaceDef>;
  /** "transform" (default: only the front face can be cast; the step transform flips it), "modal_dfc" / "split": the face is chosen on cast */
  layout?: "transform" | "modal_dfc" | "split" | "adventure" | "room";
  kernel: Card;
}
export interface FaceDef { manaCost?: string; types: string[]; subtypes?: string[]; supertypes?: string[]; colors?: string[]; power?: number; toughness?: number; loyalty?: number }
export type CardLookup = (name: string) => CardDef | undefined;

export interface TokenDef {
  name: string;
  types: string[];
  subtypes: string[];
  colors: string[];
  power?: number;
  toughness?: number;
  keywords: string[];
  /** the token's own abilities (predefined Treasure/Food/Clue rules, or the printed abilities of a copied card); keywords above are separate */
  abilities?: Ability[];
  /** a token that is a copy of a card has that card's mana cost (so its mana value is right) and supertypes (legendary) */
  manaCost?: string;
  supertypes?: string[];
  /** a token copy of a planeswalker enters with this many loyalty counters (the copied face's printed loyalty) */
  loyalty?: number;
  /** this token is a copy of another permanent (the copy step): the log says "a token copy of X" */
  copy?: true;
}

// ---------------------------------------------------------------- state

export interface GameObject {
  id: ObjId;
  /** a Class's current level (CR 716); absent = level 1 */
  classLevel?: number;
  /** definition name (tokens: the token's name; its characteristics come from `token`) */
  cardName: string;
  owner: PlayerId;
  controller: PlayerId;
  zone: Zone;
  /** monotonic; refreshed every time the object changes zone (new object, rule 400.7) */
  timestamp: number;
  /** clock value when the current controller gained control; summoning sickness compares it to the controller's turn start */
  controlledSince: number;
  tapped: boolean;
  counters: Record<string, number>;
  damage: number;
  token?: TokenDef;
  isCommander?: boolean;
  /** the owner declined to move this commander from the graveyard / exile to the command zone (cleared when it changes zone) */
  commanderDeclined?: boolean;
  /** Auras/Equipment: the object this one is attached to; valid only while that object is on the battlefield with the same timestamp */
  attachedTo?: ObjId;
  attachedToTs?: number;
  /** an Aura that enchants a PLAYER (Overwhelming Splendor, Shadow of the Second Sun): that player; the Aura is put into the graveyard when the player has lost */
  attachedPlayer?: PlayerId;
  /** the X this permanent was cast with ("enters with X counters") */
  castX?: number;
  /** "As this enters, choose a color": remembered by the choose step (remember: true), read back by chosen_is / mana */
  chosen?: { color?: string; mode?: string; type?: string; cardType?: string; landType?: string; name?: string };
  /** exiled / put onto the battlefield face down: only the owner may know what it is (viewFor hides the name from everyone else) */
  faceDown?: boolean;
  /** exerted (CR 701.43): the turn it was exerted; it does not untap during its controller's next untap step (cleared there) */
  exerted?: number;
  /** prepared (Secrets of Strixhaven): while true the permanent can cast a copy of its other face's spell (core.preparedAbility) */
  prepared?: boolean;
  /** an Aura that enchants a card that is not on the battlefield (Animate Dead: "enchant creature card in a graveyard"): that card, until the aura's ETB rewrites it (SBA 704.5m skips it) */
  auraTarget?: ObjId;
  /** bestow (CR 702.103): this card is an Aura enchantment (on the stack, or on the battlefield while attached); it becomes a creature again when it is unattached */
  bestowed?: boolean;
  /** mutate (CR 702.140): the component cards of this merged permanent, TOP FIRST (the original card is `original`); core.baseChars combines them */
  mutateStack?: Array<{ original?: true; cardName?: string; owner: PlayerId; key: string }>;
  /** a mutate spell's card after it merged: an inert record, part of this permanent */
  mergedInto?: ObjId;
  /** dealt damage by a deathtouch source this turn: destroyed by state-based actions (704.5h), cleared with the damage */
  dtHit?: boolean;
  /** flashback & co.: if this spell would leave the stack it is exiled instead (cleared whenever the object changes zone) */
  exileInstead?: boolean;
  /** unearth: if this permanent would leave the battlefield it is exiled instead (cleared whenever the object changes zone) */
  exileOnLeave?: boolean;
  /** an adventure spell resolved: the card waits in exile and its owner may cast the front face from there (CR 715.4); cleared when it changes zone */
  onAdventure?: boolean;
  /** ninjutsu: whom the attacker returned as the cost was attacking (the ninja enters attacking the same player / planeswalker) */
  ninjutsuDefender?: string;
  /** the face this object currently shows (double-faced cards: set by casting a chosen face, playing a land face, transform); undefined = front */
  face?: string;
  /** Rooms (CR 709): the doors (face names) that are unlocked while this Room is on the battlefield; undefined / empty = both locked */
  unlocked?: string[];
  /** a COPY of a spell: a new object that exists only on the stack (and, as a permanent-spell copy, on the battlefield); it ceases to exist elsewhere */
  isCopy?: boolean;
  /** layer 1: this permanent is a copy of something (copiable values snapshot, like a token copy); cleared when it leaves the battlefield */
  copyDef?: TokenDef;
  /** the copy effect ends at the cleanup step of this turn ("until end of turn") */
  copyUntilEot?: boolean;
  /** abilities it had on the battlefield that something else gave it (undying from Mikaeus): its dies / leaves triggers use them; cleared on the next zone change */
  leftWith?: import("../schema").Ability[];
  /** ids of printed abilities it had lost (layer 6) when it left the battlefield: its leaves / dies triggers look back at that (CR 603.10a) */
  leftLost?: string[];
  /** the "next spell" grants this spell was cast with (improvise, affinity for artifacts, cant:be_countered) */
  castGrants?: string[];
  /** regeneration shields (regen.ts): cleared at cleanup */
  regen?: number;
  /** how this object was cast (kept while it is the spell and the permanent it becomes: "was kicked", "cast with escape") */
  cast?: CastInfo;
}

export interface PlayerState {
  id: PlayerId;
  name: string;
  life: number;
  library: ObjId[];   // index 0 = top
  hand: ObjId[];
  graveyard: ObjId[]; // last = most recent
  exile: ObjId[];
  command: ObjId[];
  manaPool: ManaPool;
  /** mana with a spending restriction / rider / duration (manapool.ts); plain mana is in manaPool */
  manaUnits?: import("./manapool").ManaUnit[];
  /** pure mana taps whose mana is still unspent and nothing was cast / activated / decided since (what `untapForMana` may take back); cleared by every other action and when the pool empties */
  manaTaps?: Array<{ source: ObjId; colors: ManaColor[] }>;
  landsPlayed: number;
  /** clock value when this player's most recent turn began (summoning sickness) */
  lastTurnStartTs: number;
  hasLost: boolean;
  /** the city's blessing (CR 702.131, ascend): gained once and kept for the rest of the game */
  citysBlessing?: boolean;
  drewFromEmpty: boolean;
  colorIdentity: string[];
  commanderCasts: Record<ObjId, number>;
  /** counters ON THE PLAYER (experience, poison...), by kind */
  counters?: Record<string, number>;
}

export interface CastInfo {
  turn: number;
  phase: Phase;
  activePlayer: PlayerId;
  from: Zone;
  caster: PlayerId;
  /** the cast options really paid (ids AND kinds: "kicker", "c1"...): read by kicked / paid_additional_cost / cast_with */
  paid?: string[];
  /** the colors of the mana spent to cast this spell (read by mana_spent: "if {W} was spent to cast this spell") */
  spent?: ManaColor[];
  /** gift: the opponent the caster promised the gift to (read by the gift_recipient player reference) */
  giftTo?: PlayerId;
}

/** One chosen mode (or the implicit single part of a non-modal ability) with its chosen targets. */
export interface Part {
  modeId?: string;
  specs: TargetSpec[];
  steps: Step[];
  targets: Record<string, string[]>;
}

export interface TriggerContext {
  sourceTs?: number;
  delayedObjectTs?: Record<string, number>;
  /** the object the event is about (entering/dying/cast spell) */
  eventObj?: ObjId;
  eventPlayer?: PlayerId;
  amount?: number;
  /** last-known characteristics of eventObj if it left the battlefield */
  lki?: Lki;
  /** cast triggers: how the spell was cast (so "if it was kicked" / "if an additional cost was paid" can be read) */
  cast?: CastInfo;
  /** "whenever one or more ... enter": every object that entered in the same batch and matches (Twilight Diviner: "a token that's a copy of ONE of them") */
  batchObjs?: ObjId[];
  /** attack batches: the defenders (players / planeswalkers) the batch attacked (attacked_defender) */
  defenders?: string[];
  /** X of the ability that caused the trigger (cycling {X}{1}{U}: "When you cycle this card, create an X/X Shark") */
  x?: number;
}

export interface Lki { linkedExile?: Array<{ id: ObjId; ts: number }>;  controller: PlayerId; owner: PlayerId; name: string; types: string[]; subtypes: string[]; colors: string[]; mv: number; power?: number; toughness?: number; token: boolean; /** a token's / copy's definition (a copy of it can still be made after it left: Saw in Half) */ copyDef?: TokenDef; counters?: Record<string, number>; /** what it was attached to (Animate Dead's leave trigger) */ attachedTo?: ObjId }

export interface StackItem {
  id: string;
  kind: "spell" | "activated" | "triggered";
  sourceId: ObjId;
  /** spells: the card object (zone "stack") */
  objectId?: ObjId;
  controller: PlayerId;
  abilityId: string;
  parts: Part[];
  x: number;
  cast?: CastInfo;
  trigger?: TriggerContext;
  /** permanents sacrificed as a cost (refs "sacrificed") and their last-known information */
  sacrificed?: ObjId[];
  costLki?: Record<ObjId, Lki>;
  /** a BATCH of identical triggers (config.batchTriggers, batchTriggers.ts): this one stack item stands for `count` (>= 2) copies of the same trigger; resolving it runs its steps `count` times in a row, once per entry of `sources` (`sourceId` is the first) */
  count?: number;
  sources?: ObjId[];
  /** batch response markers per player: the batch pauses after k of its triggers have resolved (k in 1..count-1) and that player gets priority (setBatchMarker) */
  markers?: Record<PlayerId, number[]>;
}

export interface QueuedTrigger {
  id: string;
  /** a batch of identical queued triggers (see StackItem.count) and the source of each (`sourceId` is the first) */
  count?: number;
  sources?: ObjId[];
  sourceId: ObjId;
  abilityId: string;
  controller: PlayerId;
  ctx: TriggerContext;
  label: string;
  /** the controller already chose this trigger's place in their ordering */
  ordered?: boolean;
  /** a delayed trigger that came due: its steps and the targets of the ability that created it (it has no ability on any object) */
  delayed?: { steps: Step[]; targets: Record<string, string[]> };
}

export interface ContinuousEffect {
  id: string;
  timestamp: number;
  objectId: ObjId;
  /** timestamp of the object when the effect was created: an effect on an object that changed zones no longer applies */
  objectTimestamp: number;
  power?: number;
  toughness?: number;
  grant?: string;
  /** "all abilities" or a keyword name: removes abilities of EARLIER timestamps only (layer 6) */
  lose?: string;
  /** base power/toughness (layer 7b) */
  base?: { power: number; toughness: number };
  addTypes?: string[];
  /** "becomes a Dragon" / "becomes an artifact creature": an effect that SETS types (layer 4). Only subtypes named = the creature types are replaced, card types stay (CR 205.1a) */
  setTypes?: string[];
  setColors?: string[];
  /** "is black in addition to its other colors" (Grave Betrayal) */
  addColors?: string[];
  /** an ability the object gained ("it gains a dies trigger"): a spell keeps it as the permanent it becomes (core.moveObject re-stamps it); it ends when the object leaves the battlefield */
  ability?: import("../schema").Ability;
  until: "end_of_turn" | "leaves";
  /** the effect only applies while this object (same timestamp) is still on the battlefield (Tishana's Tidebinder) */
  whileSource?: { id: ObjId; ts: number };
}

// ---------------------------------------------------------------- durable effects and delayed triggers (kernel step 5)

/** When a durable effect ends: at the first `ev` occurrence on or after turn `turn` (restricted to turns of `player` when set). `never`: it lasts until used up / the object moves. */
export interface Expiry { ev: "cleanup" | "turn_start" | "end_step" | "never"; turn?: number; player?: PlayerId }

/**
 * Effects that belong to a PLAYER (not to an object): permission to cast / play specific cards, replacement shields granted for a
 * while ("prevent all combat damage that would be dealt to you this turn"), player flags ("no maximum hand size").
 * Stored in `GameState.durableEffects`, read by the casting code (permissions), the replacement pipeline (shields) and cleanup (flags).
 */
export interface DurableEffect {
  id: string;
  timestamp: number;
  owner: PlayerId;
  source: ObjId;
  expires: Expiry;
  permission?: { objectId: ObjId; objectTs: number; zone: Zone; withoutPaying: boolean; allow: Array<"land" | "spell"> };
  replacement?: ReplacementSpec;
  flag?: string;
  /** flag "cant_cast": the player may cast until this many spells were cast this turn ("you can't cast additional spells this turn") */
  cap?: number;
  /** "exile ... until this leaves the battlefield": when the source (same object) leaves, the object returns to the battlefield under its owner's control */
  /** "the next spell you cast this turn has ..." grants (castgrants.ts) */
  nextSpell?: string[];
  unexile?: { objectId: ObjId; objectTs: number; sourceId: ObjId; sourceTs: number };
  /** "gain control of X until ...": when it expires, the object (if still the same one) returns to `was` */
  control?: { objectId: ObjId; objectTs: number; was: PlayerId };
  /**
   * "Creatures <that player> controls can't attack you or planeswalkers you control until your next turn" (Orzhov Advokist) / "as long as it has a vow counter on it" (Promise of Loyalty).
   * `owner` is the player who cannot be attacked; the ban covers the listed objects (still the same objects) or every creature `controllerOf` controls.
   */
  attackBan?: { objects?: Array<{ id: ObjId; ts: number }>; controllerOf?: PlayerId; protects?: "you" | "you_and_planeswalkers"; whileP?: import("../schema").Predicate; chosen?: Record<string, string[]> };
}

/** "At the beginning of the next end step / upkeep, ..." and "when <object> dies this turn, ...": a one-shot trigger created by a step. */
export interface DelayedTrigger {
  id: string;
  source: ObjId;
  controller: PlayerId;
  at: { event: "begin_step"; step: Phase; whose: "yours" | "opponents" | "each" } | { event: "dies"; ids: ObjId[] } | { event: "leaves"; ids: ObjId[] } | { event: "deals_combat_damage_to_player"; ids: ObjId[] };
  steps: Step[];
  /** the targets of the ability that created it ("t1" keeps meaning the same object) */
  targets: Record<string, string[]>;
  ctx: TriggerContext;
  expires?: Expiry;
  label: string;
}

export type LogEntry = { type: string; player?: PlayerId; id?: ObjId; name?: string; types?: string[]; token?: boolean; amount?: number; ts: number };

export interface Config {
  /** debug mode (sandbox.ts): the sandbox* actions are accepted only while this is true; switched by the host through the `sandboxMode` action (never by a guest) */
  sandbox?: boolean;
  /** true: abilities the engine cannot run on a card that enters play are ignored with an `unsupported_ignored` event instead of an error */
  lenient: boolean;
  /** what to do with a card / ability the engine cannot run: 'error' (default) refuses the action with code 'unsupported'; 'continue' (live-game mode) emits an `unresolved` event, skips only the unsupported step / clause and keeps playing (see unresolved.ts) */
  onUnsupported?: "error" | "continue";
  skipFirstDraw: boolean;
  maxEventsPerPass: number;
  handSize: number;
  /** players who pay mana costs BY HAND (CR 601.2g-h / 117.3): spending mana never taps a source for them; a cost the pool cannot cover opens a `pay_mana` decision in which they tap sources (or cancel). An action with `autoPay: true` / `payWith` is the explicit "suggest" and still taps. Others (AI, tests, observer) are paid for automatically. */
  manualPay?: PlayerId[];
  /** collapse many IDENTICAL, decision-free triggers of one source (200 Scute Swarm landfall triggers) into ONE stack item with a count (batchTriggers.ts). Recorded in the initial state, so a replay behaves as it was played; absent = one stack item per trigger. newGame turns it on. */
  batchTriggers?: boolean;
  /** observer only: mirror what a HEADLESS legacy game does not run (the self-play orchestrator has no React hooks): triggers of these events are never put on the stack, and combat damage does not move the monarchy */
  /** a lone survivor who "can't win the game" (Herald of Eternal Dawn's opponents): "draw" (default: simulations record a draw, nobody can ever win) or "continue" (the real rule 104.3: the game simply goes on) */
  loneSurvivorCannotWin?: "draw" | "continue";
  mirrorHeadless?: { skipTriggerEvents: string[]; noMonarchSteal?: boolean; /** the headless legacy harness never builds interpretedEffects, so a Propaganda-style attack tax is not charged */ noAttackTax?: boolean };
}

// ---------------------------------------------------------------- combat

export interface CombatCreature { id: ObjId; /** timestamp when it was declared: a creature that left and came back is not in combat any more */ ts: number }
export interface Attacker extends CombatCreature {
  /** the defending player's id, or the id of the planeswalker / battle being attacked */
  defender: string;
  /** blockers in the order they were declared */
  blockers: CombatCreature[];
  /** stays true when every blocker leaves (a blocked creature stays blocked, 506.4) */
  blocked: boolean;
}
export type CombatExpect =
  | { kind: "attackers"; player: PlayerId }
  | { kind: "blockers"; /** defending players that still have to declare, in turn order */ players: PlayerId[] };
export interface CombatState {
  attackers: Attacker[];
  /** creatures that dealt damage in the first-strike step (they do not deal regular damage again unless they have double strike) */
  dealtFirst: ObjId[];
  /** what the engine waits for (a declare* action) before the step goes on; priority is null meanwhile */
  expect: CombatExpect | null;
}

export interface GameState {
  version: 1;
  config: Config;
  seed: number;
  rngState: number;
  nextId: number;
  clock: number;
  decisionSeq: number;
  players: PlayerState[];
  objects: Record<ObjId, GameObject>;
  battlefield: ObjId[];
  /** permanents that are phased out (phasing.ts): not in `battlefield`, still zone "battlefield"; `indirectOf` = phased out with the permanent it is attached to */
  phased?: Array<{ id: ObjId; indirectOf?: ObjId }>;
  stack: StackItem[];
  turn: { number: number; active: PlayerId; phase: Phase };
  /** how many turns each player has begun (turn_number scope "yours") */
  turnsTaken?: Record<PlayerId, number>;
  /** null while nobody holds priority (untap/cleanup, a pending decision, game over) */
  priority: PlayerId | null;
  /** players that passed in succession since the last action */
  passes: PlayerId[];
  effects: ContinuousEffect[];
  /** last-known information of permanents that left the battlefield during the current resolution ("its controller", "its power") */
  lki: Record<ObjId, Lki>;
  /** players who may look at their own top card of library any time (Korlessa, Thundermane Dragon): view.ts shows it to them */
  topLookers?: PlayerId[];
  /** players whose top library card everybody sees ("play with the top card of your library revealed") */
  topRevealed?: PlayerId[];
  /** "choose one that hasn't been chosen this turn": "source:ability" -> the modes it chose in that turn */
  modeMemory?: Record<string, { turn: number; ids: string[] }>;
  turnLog: LogEntry[];
  /** "<objectId>:<abilityId>" -> count this turn / this game ("g:" prefix) */
  activations: Record<string, number>;
  triggerQueue: QueuedTrigger[];
  /** who receives priority once triggers are put on the stack (the caster after a cast, else the active player) */
  priorityAfter: PlayerId | null;
  pending: Pending | null;
  gameOver: { winner?: PlayerId; draw?: boolean; reason: string } | null;
  /**
   * Mandatory-loop watch (CR 104.4b / 726.4): over consecutive stack resolutions in which nobody did anything (only priority passes, no decision beyond a
   * meaningless trigger order), `n` counts the rounds in which the stack GREW (total triggers, counting batches), `low` is the smallest stack seen, `last` the
   * previous size. Any player action, genuine decision or a shrink below `low` resets it; see passPriority.
   */
  loopWatch?: { n: number; low: number; last: number };
  /** loop-shortcut interrupt markers (setLoopMarker): player -> "give me priority after this many rounds of a running resolveRounds shortcut". Consumed (all cleared) when a shortcut ends, and cleared by any real action. */
  loopMarkers?: Record<PlayerId, number>;
  /** every spell each player has cast this game, by name, in order (cast_same_name_before: Approach of the Second Sun) */
  castNames?: Record<PlayerId, string[]>;
  /** null outside the combat phase */
  combat: CombatState | null;
  /** additional combat phases still to come this turn (extra_combat) */
  extraCombats: number;
  /** additional beginning phases still to come this turn (Shadow of the Second Sun): after the current postcombat main phase */
  extraBeginnings?: number;
  /** true while the added untap / upkeep / draw steps are being played (the draw step is followed by the end step) */
  inExtraBeginning?: boolean;
  /** the monarch (kernel step 6): draws at their end step; combat damage to them by a creature steals it */
  monarch?: PlayerId;
  /** player-scoped durable effects (older states may lack the field: read it with `?? []`) */
  durableEffects?: DurableEffect[];
  /** delayed triggers waiting for their moment */
  delayedTriggers?: DelayedTrigger[];
  /** players with an extra turn coming (the last entry is next) */
  extraTurns?: PlayerId[];
  /** linked exile (links.ts): hideaway, imprint, "cards exiled with this" */
  links?: Array<{ source: ObjId; sourceTs: number; object: ObjId; objectTs: number }>;
  /** per-opponent / per-spell commander bookkeeping (commander.ts) */
  commanderDamage?: Record<PlayerId, Record<ObjId, number>>;
  /** true once any sandbox (debug) action was used or debug mode was switched on: replay files and the stack log show it */
  sandboxUsed?: boolean;
  /** continue mode: '<objectId>|<abilityId>|<capabilities>' of continuous abilities already reported as unresolved (report once per object; never shown in a player view) */
  unresolvedSeen?: Record<string, 1>;
}

// ---------------------------------------------------------------- pending decisions

export type DecisionKind =
  | "choose_modes" | "choose_targets" | "choose_x" | "choose_cards" | "choose_yes_no" | "choose_color"
  | "order_triggers" | "cast_target_player" | "order_replacements" | "assign_damage" | "choose_option" | "choose_number" | "pay_unless" | "choose_cast_option" | "assign_mana" | "assign_counters" | "order_library" | "pay_mana";

/** `pay_mana` decision: what is being paid for and what is still missing (the player taps sources through `activateAbility` / `untapForMana` while it is open). */
export interface PayInfo {
  /** the whole mana cost, e.g. "{3}{U}{G}" (a Phyrexian symbol paid with life is not in it) */
  cost: string;
  /** where it comes from: base cost, commander tax, cost increases / reductions, additional costs */
  parts: Array<{ label: string; cost: string }>;
  /** what the pool still lacks, e.g. "{2}" ("" = covered) */
  remaining: string;
  /** life that will be paid in addition (Phyrexian symbols, targeting taxes) */
  life: number;
  /** the mana pool right now (colors that have mana) */
  pool: Record<string, number>;
  /** what the payment is for ("Cast X", "Activate X", "Pay for X", "Attack tax") */
  what: string;
}

/**
 * One listed option. Ordering decisions (order_triggers / order_replacements) also say where the entry comes from so the table can show the cards:
 * `source` = the object whose ability it is, `text` = the ability's full text, `cause` = the object the event was about (the permanent that entered / died, the
 * spell cast) with `causeLabel` the verb ("entered the battlefield"), `group` = entries with the same group are identical in effect AND cause (the UI may merge them).
 */
export interface DecisionOption { id: string; label: string; source?: ObjId; text?: string; cause?: ObjId; causeLabel?: string; group?: string }

export interface PendingView {
  id: string;
  kind: DecisionKind;
  player: PlayerId;
  prompt: Prompt;
  options: DecisionOption[];
  min: number;
  max: number;
  /** true when the same option id may appear more than once in the answer (repeatable modes) */
  repeatable?: boolean;
  /** true for answers that are a number rather than option ids */
  numeric?: boolean;
  /** assign_damage: how much combat damage the attacker has to divide, and the lethal amount per recipient (blockers; the defender needs none) */
  amounts?: { total: number; lethal: Record<string, number>; trample: boolean };
  /** assign_mana: split `total` mana between `colors`; the answer is `assign: {color: amount}` */
  mana?: { total: number; colors: string[] };
  /** assign_counters: split between the options (counter kinds, or objects holding counters of one kind); the answer is `assign: {optionId: amount}` */
  counters?: { min: number; max: number; available: Record<string, number> };
  /** order_library (scry / surveil / "put them back in any order"): `to` = where the cards NOT kept in the ordered stack may go ("none" = every card is placed in the stack);
   *  `stack` = which end of the library the ordered stack goes to. The answer is `place`: { toBottom, toGraveyard, top } (see Choice.place). */
  placement?: { to: "bottom" | "graveyard" | "none"; stack: "top" | "bottom" };
  /** pay_mana: the cost, its parts and what is missing */
  pay?: PayInfo;
  /** yes / no questions: the card(s) the question is about when they may not be on screen (the card exiled with Mind's Dilation, the miracle card); display only */
  subjects?: ObjId[];
  cancellable: boolean;
}

export interface Pending extends PendingView {
  /** internal continuation; opaque to adapters */
  ctx: PendingCtx;
}

export type PendingCtx =
  | { t: "draft"; draft: Draft; stage: "face" | "option" | "extras" | "gift" | "modes" | "targets" | "x" | "color" | "costs" | "crew" | "phyrexian" | "counters" | "improvise" | "pay"; partIndex?: number; specIndex?: number }
  | { t: "exec"; exec: Exec }
  | { t: "triggers"; stage: "order" | "targets"; player: PlayerId; triggerId?: string; draft?: Draft }
  | { t: "cleanup_discard" }
  /** a special action (unmorph, unlock a door) waiting for its payment: paying by hand re-runs `action` after every tap (resolve.ts askSpecialPayment) */
  | { t: "special"; action: Action }
  /** combat damage waiting for an attacker's controller to divide its damage among several blockers (combat.ts) */
  | { t: "combat_damage"; which: "first" | "regular"; assigned: Record<ObjId, Record<string, number>>; attacker: ObjId }
  /** a replacement-ordering question: answering re-runs `action` from `base` with the recorded answers (see replacements.ts) */
  | { t: "replay"; base: GameState; action: Action; answers: Choice[]; delivered: number };

// ---------------------------------------------------------------- casting drafts / interpreter

export interface Draft {
  kind: "spell" | "activated" | "triggered";
  player: PlayerId;
  sourceId: ObjId;
  objectId?: ObjId;
  abilityId: string;
  modeIds?: string[];
  parts?: Part[];
  x?: number;
  xChosen?: boolean;
  cast?: CastInfo;
  trigger?: TriggerContext;
  triggerId?: string;
  /** a batch of identical triggers (config.batchTriggers): how many of them this one stack item stands for */
  count?: number;
  sources?: ObjId[];
  /** where the card came from (to put it back on cancel) */
  origin?: { zone: Zone; index: number };
  /** a prepared permanent whose spell copy this cast is: it stops being prepared once the spell is cast */
  preparedFrom?: ObjId;
  payWith?: ObjId[];
  autoPay?: boolean;
  /** "for each opponent" target slots: opponents already asked and the targets picked so far, by slot id */
  perOpp?: Record<string, { done: string[]; picked: string[] }>;
  /** Phyrexian mana symbols, in cost order: how each is paid ("mana" or "life"); filled by the phyrexian stage, preset by the action shortcut */
  phy?: Array<"mana" | "life">;
  phyPreset?: Array<"mana" | "life">;
  phyUsed?: number;
  /** "next spell" grants consumed by this cast, and the artifacts tapped for improvise */
  grants?: string[];
  improvised?: string[];
  improviseDone?: boolean;
  /** castSpell shortcut: the artifacts to tap for improvise */
  improvisePreset?: string[];
  /** cost index -> counters chosen to remove from among permanents (object id -> amount) */
  counterChoices?: Record<number, Record<string, number>>;
  /** mana ability being activated: chosen color */
  color?: string;
  /** cost index -> object ids the player chose for a cost that needs a choice (sacrifice another, discard, tap other...) */
  costChoices?: Record<number, string[]>;
  /** casting option stage: the ids of the options in force (base option + extras + mandatory additional costs); undefined = not decided yet */
  castChosen?: string[];
  /** the base way was decided ("normal" or a replacing option) / the optional extras were decided */
  castBaseDone?: boolean;
  /** double-faced: the face to cast was decided */
  faceDone?: boolean;
  castExtrasDone?: boolean;
  castExtras?: string[];
  /** the base option id the caster picked ("" = the normal way) */
  castBase?: string;
  /** gift: the opponent who gets the gift */
  giftTo?: PlayerId;
  /** the "you may cast it" permissions the card had when the cast began (they refer to the object BEFORE it moved to the stack) */
  permSnap?: import("../schema").CastOption[];
  /** loyalty cost of a planeswalker ability, already applied while paying */
  loyaltyPaid?: boolean;
  /** a debug (sandbox) cast: every cost is waived, timing is ignored, the spell otherwise runs the normal cast flow */
  sandbox?: boolean;
  /** the cast happens while an ability resolves (miracle trigger, "you may cast it"): no timing rules apply, also at the later prompts (which face, conditional flash) that run after the action returned */
  ignoreTiming?: boolean;
}

export interface Frame { steps: Step[]; i: number }
export interface Env {
  item: StackItem;
  source: ObjId;
  controller: PlayerId;
  x: number;
  targets: Record<string, string[]>;
  chosen: Record<string, string[]>;
  done: string[];
  created: string[];
  iterated?: string;
  eventObj?: string;
  eventPlayer?: PlayerId;
  amount?: number;
  lastLifeLost?: number;
  sacrificed?: string[];
  /** object id -> timestamp it had when a step saved it (a saved object that changed zone since is a NEW object and is no longer referenced) */
  savedTs?: Record<string, number>;
  /** the saved-choice key written last ("chosen" in the card text) */
  lastChosen?: string;
  /** cards a look_top step looked at (rest_of_looked_cards / choose fromLooked) */
  looked?: string[];
  /** the player the current repeat_for_each iteration is about ("that player") */
  thatPlayer?: PlayerId;
  /** "an opponent" (who: "opponent") in a game with several opponents: the one the controller chose when the first such step ran (later references reuse it) */
  chosenOpponent?: PlayerId;
  /** per-player results of steps that every player of a group answers for themselves (Braids: "each opponent may sacrifice ..."): step id -> players who did it */
  doneBy?: Record<string, PlayerId[]>;
  /** the card types of the permanent(s) a sacrifice step just sacrificed (read by sharesCardTypeWith) */
  sacrificedTypes?: string[];
  /** the objects of the batch that triggered this ability (TriggerContext.batchObjs) */
  batchObjs?: ObjId[];
  /** the defenders (players / planeswalkers) of the attack batch that triggered this ability */
  defenders?: string[];
  /** cards this resolution exiled with a link (linkExile): "the exiled card" of the same resolution means these, not older cards still linked to the source (Mind's Dilation) */
  linkedNow?: ObjId[];
  /** Tishana's Tidebinder: stack item id of a countered ability -> the permanent it came from (a later grant_effect on that target acts on the permanent) */
  counteredSources?: Record<string, { id: ObjId; ts: number }>;
}
export interface Exec { frames: Frame[]; env: Env; partIndex: number }

// ---------------------------------------------------------------- actions

export type Action =
  | { type: "castSpell"; player: PlayerId; cardId: ObjId; /** internal: castPrepared */ preparedFrom?: ObjId; modes?: string[]; targets?: Record<string, string[]>; x?: number; payWith?: ObjId[]; autoPay?: boolean;
      /** how each Phyrexian mana symbol is paid, in cost order (asked as a decision when omitted) */
      phyrexian?: Array<"mana" | "life">;
      /** artifacts to tap for improvise (asked as a decision when omitted) */
      improvise?: ObjId[];
      /** cast option stage shortcuts: the replacing option id ("normal" / "" = the normal way) and the optional extras to add (kicker, gift...) */
      option?: string; extras?: string[];
      /** double-faced cards: the face to cast (modal double-faced / split) */
      face?: string }
  | { type: "activateAbility"; player: PlayerId; sourceId: ObjId; abilityId: string; targets?: Record<string, string[]>; x?: number; color?: string; payWith?: ObjId[]; autoPay?: boolean; phyrexian?: Array<"mana" | "life"> }
  /** take back your own mana tap (the Arena misclick undo): the permanent untaps and exactly the mana it made leaves the pool, as long as that mana is unspent and nothing was cast / activated / decided since */
  | { type: "untapForMana"; player: PlayerId; permanentId: ObjId }
  | { type: "playLand"; player: PlayerId; cardId: ObjId; /** modal double-faced lands: which face to play */ face?: string }
  | { type: "passPriority"; player: PlayerId; fastForward?: boolean }
  /** while a batch of identical triggers (StackItem.count) is on the stack: where `player` wants priority inside it. positions = the numbers k (1..count-1) after which the batch pauses and this player gets a window ("let 49 resolve, then me before the 50th"); replaces the player's earlier markers, [] clears them. Needs priority, uses no priority itself. Never listed by legalActions; the AI never sets markers. */
  | { type: "setBatchMarker"; player: PlayerId; itemId: string; positions: number[] }
  /**
   * Loop shortcut (CR 731 "Taking Shortcuts"): the priority holder asks to let the top of the stack resolve up to `rounds` times (1..1000), each round being "everybody passes, the top item
   * resolves, new triggers go on the stack", exactly like that many Pass priority clicks, but in ONE engine call. It stops early (and says why in a `loop_shortcut` event) when the stack is
   * empty, a real decision opens (an all-identical trigger order is answered by itself), the game ends, a player's loop marker is reached (that player then holds priority) or the event budget
   * of one call is used up (run it again). Needs priority and a non-empty stack. Counts as passing for the mandatory-loop watch (the 150 growth rounds still apply). Never listed by default.
   */
  | { type: "resolveRounds"; player: PlayerId; rounds: number; /** a caller that splits one long shortcut into several calls (the event budget): the rounds of the earlier calls, for the log line only; a call that stopped for the budget says `more: true` in its loop_shortcut event */ already?: number }
  /** the interrupt marker of a loop shortcut: "when a shortcut runs, stop after `afterRounds` rounds and give ME priority" (0 clears). Needs no priority; any seat may set its own. */
  | { type: "setLoopMarker"; player: PlayerId; afterRounds: number }
  | { type: "answerDecision"; player: PlayerId; decisionId: string; choice: Choice }
  | { type: "advancePhase"; player: PlayerId }
  /** a special action (CR 116.2b / 702.37e): turn a face-down permanent you control face up by paying its morph cost. It does not use the stack and you keep priority. */
  | { type: "turnFaceUp"; player: PlayerId; objectId: ObjId; payWith?: ObjId[]; autoPay?: boolean }
  /** a special action (CR 116.2m / 709.5): unlock a locked door of a Room you control by paying that door's mana cost; sorcery timing, no stack, you keep priority */
  | { type: "unlockDoor"; player: PlayerId; objectId: ObjId; face: string; payWith?: ObjId[]; autoPay?: boolean }
  /** cast a copy of the other face's spell of a prepared permanent you control: a REAL spell (cast triggers, can be countered); it stops being prepared */
  | { type: "castPrepared"; player: PlayerId; objectId: ObjId; targets?: Record<string, string[]>; payWith?: ObjId[]; autoPay?: boolean }
  /** the active player's turn-based action in the declare attackers step; an empty list = no attack. Attack taxes are paid from the pool / by tapping sources (payWith, autoPay as for casting). */
  | { type: "declareAttackers"; player: PlayerId; attackers: Array<{ id: ObjId; defender: string }>; payWith?: ObjId[]; autoPay?: boolean }
  /** a defending player's declaration; each block names one of the player's own creatures and the attacker it blocks */
  | { type: "declareBlockers"; player: PlayerId; blocks: Array<{ blocker: ObjId; attacker: ObjId }>; payWith?: ObjId[]; autoPay?: boolean }
  | SandboxAction;

/** where a sandbox action puts a card */
export type SandboxZone = "hand" | "battlefield" | "graveyard" | "exile" | "command" | "top_of_library" | "bottom_of_library";

/**
 * Debug-mode actions (sandbox.ts). Accepted only while config.sandbox is true (else error "sandbox_disabled"); sandboxMode itself is the host's switch. They are never listed by legalActions
 * (unless asked for) and the AI / observer never use them. player is the seat the debug user acts as.
 */
export type SandboxAction =
  | { type: "sandboxMode"; player: PlayerId; on: boolean }
  /** cast a card of your own from hand / graveyard / exile / library / command zone with every cost waived and no timing restrictions; modes, X, targets are still chosen as usual */
  | { type: "sandboxCast"; player: PlayerId; cardId: ObjId; face?: string; modes?: string[]; targets?: Record<string, string[]>; x?: number; extras?: string[] }
  /** put a land of your own onto the battlefield from any zone: no land-drop limit, any timing */
  | { type: "sandboxPlayLand"; player: PlayerId; cardId: ObjId; face?: string }
  /** take any card of your own library (the whole library is visible to you) into a zone; shuffles (seeded) unless it goes on top / bottom */
  | { type: "sandboxTutor"; player: PlayerId; cardId: ObjId; to?: SandboxZone }
  | { type: "sandboxDraw"; player: PlayerId; count: number }
  | { type: "sandboxShuffle"; player: PlayerId }
  | { type: "sandboxSetLife"; player: PlayerId; life: number; target?: PlayerId }
  /** any card (also an opponent's) to any zone; controller is for the battlefield */
  | { type: "sandboxMove"; player: PlayerId; cardId: ObjId; to: SandboxZone; controller?: PlayerId }
  /** change the counters of a permanent / card by delta (a player id adds counters to the player: poison, experience) */
  | { type: "sandboxCounters"; player: PlayerId; cardId: ObjId | PlayerId; kind: string; delta: number }
  | { type: "sandboxUntapAll"; player: PlayerId }
  | { type: "sandboxAddMana"; player: PlayerId; colors: ManaColor[] }
  /** a brand new copy of any card the host's card lookup knows, owned by player, put into a zone */
  | { type: "sandboxConjureCard"; player: PlayerId; name: string; to?: SandboxZone };

export const SANDBOX_ACTION_TYPES = ["sandboxMode", "sandboxCast", "sandboxPlayLand", "sandboxTutor", "sandboxDraw", "sandboxShuffle", "sandboxSetLife", "sandboxMove", "sandboxCounters", "sandboxUntapAll", "sandboxAddMana", "sandboxConjureCard"] as const;

export interface Choice {
  ids?: string[]; number?: number; yes?: boolean; cancel?: boolean;
  /** assign_damage: recipient id -> damage (must add up to the amount to divide) */
  assign?: Record<string, number>;
  /** order_library: every listed card exactly once. toBottom / toGraveyard: the cards sent there (toBottom: first = closest to the top of the bottom group); top: the ordered stack
   *  (first = the next card drawn, or the card nearest the top of the bottom group when the stack goes to the bottom). The legacy `ids` answer is still accepted. */
  place?: { toBottom?: string[]; toGraveyard?: string[]; top?: string[] };
  /** pay_mana, answered with ids ["pay"]: "pay the rest by tapping exactly these sources" (the confirmed 'Auto-pay (suggest)'); without it Pay only re-checks the pool */
  payWith?: ObjId[];
}

export type EventBase = { type: string; [k: string]: unknown };
export interface GameEvent extends EventBase { seq: number }

export type ErrorCode =
  | "game_over" | "decision_pending" | "no_decision" | "wrong_decision" | "not_your_priority" | "not_your_decision"
  | "wrong_timing" | "not_in_zone" | "not_owner" | "unknown_object" | "unknown_card" | "unknown_ability"
  | "illegal_target" | "invalid_choice" | "cannot_pay" | "cannot_activate" | "cannot_untap" | "unsupported" | "loop_detected"
  | "not_castable" | "stack_not_empty" | "land_limit" | "sandbox_disabled"
  // combat
  | "declaration_pending" | "not_declaring" | "not_your_declaration" | "illegal_attack" | "illegal_block" | "attack_requirement";

export interface EngineError { code: ErrorCode; message: string; capability?: string[] }

export interface ResolveResult {
  state: GameState;
  events: GameEvent[];
  pending?: PendingView;
  error?: EngineError;
}

/** Printed data of one card from the host's database. */
export interface CardInfo { name: string; manaCost?: string; types: string[]; subtypes?: string[]; supertypes?: string[]; colors?: string[]; power?: number; toughness?: number; loyalty?: number; layout?: CardDef["layout"] | "adventure" | "room"; faces?: Record<string, FaceDef>; oracle?: string }
/**
 * The host's card database (kernel step 6). Used by "choose a creature type / card name" (the full lists) and to complete multi-faced
 * cards (faces, layout). Pure lookups: the engine never does I/O. A test adapter built from data/cards.db lives in testdb.ts.
 */
export interface CardDb {
  creatureTypes(): readonly string[];
  cardNames(): readonly string[];
  card(name: string): CardInfo | undefined;
}
export interface EngineContext { cards: CardLookup; db?: CardDb }
