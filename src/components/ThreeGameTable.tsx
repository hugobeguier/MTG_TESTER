"use client";

import { BatchMarkerControl } from "./game/BatchMarkerControl";
import { LoopShortcutControl } from "./game/LoopShortcutControl";
import { explainLine, type PriorityExplain } from "./game/priorityExplain";
import { forwardButton, shouldSpacePass, type ForwardButton } from "./game/forwardButton";
import { ForwardStepButton } from "./game/ForwardStepButton";
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ErrorInfo,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from "react";
import * as THREE from "three";
import type { AgentReasoning, GameSession, PlayerSeat, VisibleCard } from "@/lib/types";
import type { AgentLesson } from "@/lib/agentLessons";
import { effectivePower, effectiveToughness } from "@/lib/counters";
import { battlefieldImageUrls, buildTableRenderKey } from "@/components/game/tableRenderKey";
import { FramePerf, nextPerfPref, pixelRatioFor, readPerfPref, writePerfPref, type PerfPref } from "@/components/game/framePerf";
import { latencyProbe } from "@/lib/multiplayer/latencyProbe";
import { HOURGLASS_PATH, SUMMONING_SICK_TOOLTIP, isSummoningSick } from "@/lib/summoningSickness";
import { attachmentLayout } from "@/components/game/attachmentLayout";
import { SummoningSickBadge } from "@/components/SummoningSickBadge";
import { rotateDelta } from "@/lib/cameraPan";
import { cardPickOptions, toggleCardSelection } from "@/lib/cardPick";
import {
  parseGenericManaAbilities,
  parseGenericSacrificeAbilities,
  parseGenericTapAbilities,
  parseSelfUntapAbilities,
  type GenericManaAbility,
  type SacrificeAbility,
  type GenericTapAbility,
  type SelfUntapAbility
} from "@/lib/activatedAbilities";
import { equipCost, isAura, isEquipment } from "@/lib/attachments";
import { graveyardCastPermission } from "@/lib/graveyardCasting";
import type { StackItemDescription } from "@/lib/stackDescription";
import { LibraryTopControl, libraryTopModel } from "@/components/game/LibraryTopControl";
import { parseCycling } from "@/lib/cycling";
import { parseGraveyardReturnAbility } from "@/lib/graveyardAbilities";
import { parseManlandAnimation } from "@/lib/activatedAbilities";
import { abilityOracleText } from "@/lib/typeGrants";
import { scriptedAbilitiesFor } from "@/engine/cardAbilities";
import { painDamageForTap } from "@/engine/mana";
import { hasKeyword as hasOracleKeyword } from "@/lib/keywords";
import { cardMatchesTypeFilter, isBasicLandFetchAbility } from "@/lib/oracleClauses";
import { DEFAULT_STOP_SETTINGS, stopKey, TURN_PHASES, type PriorityStopSettings } from "@/lib/priorityStops";
import { VisualCard } from "./VisualCard";
import { RoomArt, RoomDoorStatus } from "./RoomDoorLocks";
import { lockedDoors } from "@/lib/roomDoors";
import { hostHumanSeat } from "@/lib/multiplayer/seatMap";
import { isMyStopColumn } from "@/lib/multiplayer/seatStops";
import { describeKeyEvent, priorityShortcut } from "@/lib/yieldShortcuts";
import { TurnIndicator } from "@/components/TurnIndicator";
import { displayTurnNumber } from "@/lib/turnNumber";
import { PHASE_ANIM_MS, nextPhaseTween, phaseProgress, type PhaseTween } from "@/components/phaseAnim";
import { battlefieldPreviewCard, isLeftAlt } from "@/components/boardPreview";
import { KernelLogLine } from "@/components/KernelLogLine";

type ManaColor = "W" | "U" | "B" | "R" | "G" | "C";
type ManaPool = Record<ManaColor, number>;

// Real creature types found across the card catalog (data/commander-cards.json), for the
// choose_creature_type rule-choice picker (Cavern of Souls, Metallic Mimic, etc.) — non-creature
// card types/supertypes/subtypes that leak into a naive type-line scan (Artifact, Aura, Land,
// Saga, ...) are filtered out.
const CREATURE_TYPES = [
  "Advisor","Aetherborn","Alien","Ally","Angel","Antelope","Ape","Archer","Archon","Armadillo","Artificer","Assassin","Assembly-Worker","Astartes","Atog","Aurochs","Avatar","Azra","Badger","Barbarian","Bard","Basilisk","Bat","Bear","Beast","Beaver","Beeble","Beholder","Berserker","Bird","Bison","Boar","Bringer","Brushwagg","C'tan","Camel","Capybara","Carrier","Cat","Centaur","Child","Chimera","Citizen","Cleric","Clown","Cockatrice","Construct","Coward","Coyote","Crab","Crocodile","Custodes","Cyberman","Cyclops","Dalek","Dauthi","Demigod","Demon","Detective","Devil","Dinosaur","Djinn","Doctor","Dog","Dragon","Drake","Dreadnought","Drix","Drone","Druid","Dryad","Dwarf","Echidna","Efreet","Elder","Eldrazi","Elemental","Elephant","Elf","Elk","Employee","Eye","Faerie","Fish","Flagbearer","Fox","Fractal","Frog","Fungus","Gamer","Gamma","Gargoyle","Giant","Giraffe","Gith","Glimmer","Gnoll","Gnome","Goat","Goblin","God","Golem","Gorgon","Gremlin","Griffin","Guest","Hag","Halfling","Hamster","Harpy","Hedgehog","Hellion","Hero","Hippo","Hippogriff","Homarid","Homunculus","Horror","Horse","Human","Hydra","Hyena","Illusion","Imp","Incarnation","Inhuman","Inkling","Inquisitor","Insect","Jackal","Jellyfish","Juggernaut","Kangaroo","Kavu","Kirin","Kithkin","Knight","Kobold","Kor","Kraken","Kree","Lamia","Lammasu","Leech","Lemur","Leviathan","Lhurgoyf","Licid","Lizard","Lobster","Lord","Manticore","Masticore","Mercenary","Merfolk","Metathran","Minion","Minotaur","Mite","Mole","Monger","Mongoose","Monk","Monkey","Moogle","Moonfolk","Mount","Mouse","Mutant","Myr","Mystic","Nautilus","Necron","Nephilim","Nightmare","Nightstalker","Ninja","Noble","Noggle","Nomad","Nymph","Octopus","Ogre","Ooze","Orc","Orgg","Otter","Ouphe","Ox","Oyster","Pangolin","Peasant","Pegasus","Performer","Pest","Phelddagrif","Phoenix","Phyrexian","Pilot","Pirate","Plant","Platypus","Porcupine","Possum","Praetor","Primarch","Processor","Qu","Rabbit","Raccoon","Ranger","Rat","Rebel","Rhino","Rigger","Robot","Rogue","Sable","Salamander","Samurai","Sand","Saproling","Satyr","Scarecrow","Scientist","Scorpion","Scout","Seal","Serpent","Shade","Shaman","Shapeshifter","Shark","Sheep","Shi'ar","Siege","Siren","Skeleton","Skrull","Skunk","Slith","Sliver","Sloth","Slug","Snail","Snake","Soldier","Soltari","Sorcerer","Spawn","Specter","Spellshaper","Sphinx","Spider","Spike","Spirit","Sponge","Spy","Squid","Squirrel","Starfish","Surrakar","Survivor","Symbiote","Synth","Thalakos","Thopter","Thrull","Tiefling","Treefolk","Trilobite","Troll","Turtle","Tyranid","Unicorn","Utrom","Vampire","Varmint","Vedalken","Villain","Volver","Wall","Walrus","Warlock","Warrior","Weasel","Weird","Werewolf","Whale","Wizard","Wolf","Wolverine","Wombat","Worm","Wraith","Wurm","Yeti","Zombie","Zubera"
] as const;

/** Kernel mode: click-to-pick state for the open decision (see src/components/game/kernelDecisionView.ts); every callback is the controller's. */
export interface KernelBoardPick {
  title: string;
  instruction: string;
  legalCardIds: string[];
  legalSeatIds: string[];
  selectedCardIds: string[];
  selectedSeatIds: string[];
  summary: string;
  canConfirm: boolean;
  confirmLabel: string;
  /** a decision's pick: how many may be chosen (a friend's table uses it to update the selection at once, before the host answers); absent for the payment banner */
  min?: number;
  max?: number;
  onToggleCard: (cardId: string) => void;
  onToggleSeat: (seatId: string) => void;
  onConfirm: () => void;
  onCancel?: () => void;
  /** switch to the dialog's list for the same decision */
  onList?: () => void;
  /** the card the question comes from: shown in the banner, hover for the full card */
  sourceCard?: VisibleCard;
  /** the payment banner: the T key still taps the hovered permanent for mana */
  allowTapKey?: boolean;
}

interface ThreeGameTableProps {
  session: GameSession;
  prioritySeatId?: string;
  selectedCardId?: string;
  selectedCardCanRespond?: boolean;
  selectedCardFaceOptions?: Array<{ faceIndex: number; actionKind: "play_land" | "cast_spell"; label: string; payable: boolean }>;
  lockedRoomDoorFaceIndex?: number;
  humanAttackTargets?: Array<{ targetId: string; label: string }>;
  /** Kernel mode: the open card is a stack of identical tokens: how many there are, how many the player chose for the next attack / ability / mana tap (undefined = automatic: all to attack, one otherwise) */
  inspectedStack?: { count: number; chosen: number | undefined; onChange: (n: number | undefined) => void };
  inspectedCard?: VisibleCard;
  libraryLook?: LibraryLookState;
  // "Minimize" for the choice boxes: the open box is tucked away (and its backdrop removed) so the board is clickable, while the choice stays pending.
  choiceMinimized?: boolean;
  onSetChoiceMinimized?: (minimized: boolean) => void;
  ruleChoice?: RuleChoiceView;
  blockChoice?: BlockChoiceView;
  myriadSearchCards?: VisibleCard[];
  basicLandFetchSearch?: {
    sourceCardName: string;
    cards: VisibleCard[];
  };
  pendingAction?: PendingActionView;
  stackActions?: PendingActionView[];
  agentThinking?: Record<string, boolean>;
  agentReasoning?: Record<string, AgentReasoning>;
  manaPool?: ManaPool;
  manaChoice?: {
    cardName: string;
    choices: ManaColor[];
    /** a note under a choice's button ("1 damage to you": pain lands, Talismans); the legacy table fills it from the card, the kernel controller passes its own */
    hints?: Partial<Record<string, string>>;
  };
  myriadTapChoice?: {
    cardName: string;
  };
  onInspectCard?: (card: VisibleCard) => void;
  onCloseInspectCard?: () => void;
  onSelectHandCard?: (card: VisibleCard) => void;
  onDrawCard?: (seatId: string) => void;
  /** a drop that did nothing (wrong zone / pile spot): the host shows why so a drag never fails silently */
  onDropIgnored?: (message: string) => void;
  onPlayCard?: (seatId: string, cardId: string, position?: { x: number; z: number }, sourceZone?: "hand" | "exile" | "library") => void;
  // Routes through AppFlow's respondWithCard when a response window is open, instead of onPlayCard
  // (which only handles main-phase casting and silently no-ops if something's already on the stack).
  onCastFromExile?: (seatId: string, cardId: string) => void;
  // Flashback / "you may cast this card from your graveyard" — offered as a Cast button in the graveyard pile viewer.
  onCastFromGraveyard?: (seatId: string, cardId: string) => void;
  // "{cost}: Return this card from your graveyard to the battlefield" (Razorlash Transmogrant).
  onActivateGraveyardAbility?: (seatId: string, cardId: string) => void;
  // "Cycling {cost}" from the selected hand card.
  onCycleCard?: (seatId: string, cardId: string) => void;
  onPlayCardFace?: (seatId: string, cardId: string, faceIndex: number) => void;
  onUnlockRoomDoor?: (seatId: string, cardId: string, faceIndex: number) => void;
  onDeclareAttack?: (cardId: string, targetId: string) => void;
  onShuffleLibrary?: (seatId: string) => void;
  onOpenLibrarySearch?: () => void;
  onCloseLibrarySearch?: () => void;
  onSearchLibraryCardToHand?: (cardId: string, destination?: "hand" | "graveyard" | "battlefield") => void;
  onFinishLibrarySearch?: () => void;
  onChooseGraveyardReanimationTarget?: (seatId: string, cardId: string) => void;
  onChooseSacrificeCostTarget?: (seatId: string, cardId: string) => void;
  onChooseEachPlayerSacrifice?: (seatId: string, cardId: string) => void;
  onChooseCreatureToSacrificeForCast?: (seatId: string, cardId: string) => void;
  onChooseModalOption?: (index: number) => void;
  // The checkbox mode-set prompt (choose one or more / any number / choose N with repeats): positions in the prompt's option list.
  onChooseModalSet?: (positions: number[]) => void;
  onChooseEffectTarget?: (target: { kind: "card"; seatId: string; cardId: string } | { kind: "player"; seatId: string }) => void;
  onDeclineEffectTarget?: () => void;
  onConfirmProliferateTargets?: (cardIds: string[], playerSeatIds: string[]) => void;
  onChooseBattlefieldCreatureTarget?: (seatId: string, cardId: string) => void;
  onChooseAuraRetarget?: (seatId: string, cardId: string) => void;
  // Cancel is handled generically by the existing onCloseLibrarySearch/cancelRuleChoice path (see
  // the targeting banner JSX) — no cost has been paid yet when this choice is open, so cancelling
  // is always free, same as every other non-choose_effect_target board-targeting choice.
  onChooseEquipTarget?: (cardId: string) => void;
  onChooseNextTrigger?: (sourceCardId: string) => void;
  onAcceptMiracle?: (faceIndex?: number) => void;
  onDeclineMiracle?: () => void;
  onAcceptOptionalTrigger?: () => void;
  onDeclineOptionalTrigger?: () => void;
  onAcceptCommanderZoneChoice?: () => void;
  onDeclineCommanderZoneChoice?: () => void;
  onCompleteDiscardChoice?: (cardIds: string[]) => void;
  onCompletePutCardsOnLibrary?: (cardIds: string[]) => void;
  onCompleteConniveDiscard?: (cardIds: string[]) => void;
  onCompleteReturnLandToHand?: (cardIds: string[]) => void;
  onCompleteChoosePermanentToBlink?: (cardIds: string[]) => void;
  onChooseCreatureType?: (creatureType: string) => void;
  onChooseColor?: (color: ManaColor) => void;
  onConfirmAttackTriggerManaColors?: (distribution: Partial<Record<Exclude<ManaColor, "C">, number>>) => void;
  onCloseMyriadSearch?: () => void;
  onCompleteMyriadSearch?: (cardIds: string[]) => void;
  onCloseBasicLandFetchSearch?: () => void;
  onCompleteBasicLandFetchSearch?: (cardId: string) => void;
  onMoveCardToGraveyard?: (seatId: string, cardId: string) => void;
  onMoveCardToExile?: (seatId: string, cardId: string) => void;
  onMoveCardToHand?: (seatId: string, cardId: string) => void;
  /** `phase` tells a drag-move (many per drag) from the final drop (one): a remote table only sends the drop to the host. */
  onMoveBattlefieldCard?: (seatId: string, cardId: string, position: { x: number; z: number }, phase?: "drag" | "drop") => void;
  onTapForMana?: (seatId: string, cardId: string) => void;
  onChangeCounter?: (seatId: string, cardId: string, kind: string, delta: number) => void;
  onActivateLoyalty?: (seatId: string, cardId: string, loyaltyCost: number, abilityText: string) => void;
  onCastCommander?: (seatId: string, position?: { x: number; z: number }) => void;
  onResolveMyriadLandscape?: (seatId: string, cardId: string) => void;
  onResolveBasicLandFetch?: (seatId: string, cardId: string) => void;
  onActivateSacrificeAbility?: (seatId: string, cardId: string, abilityIndex: number) => void;
  onActivateTapAbility?: (seatId: string, cardId: string, abilityIndex: number) => void;
  onActivateScriptedAbility?: (seatId: string, cardId: string, abilityId: string) => void;
  onActivateSelfUntap?: (seatId: string, cardId: string, abilityIndex: number) => void;
  onActivateGenericMana?: (seatId: string, cardId: string, abilityIndex: number) => void;
  onActivateEquip?: (seatId: string, cardId: string) => void;
  onActivateManlandAnimation?: (seatId: string, cardId: string) => void;
  onChangeLife?: (seatId: string, delta: number) => void;
  onKeepLibraryLookCardOnTop?: (cardId: string) => void;
  onOrderLibraryLookCardOnTop?: (cardId: string) => void;
  onPutLibraryLookCardOnBottom?: (cardId: string) => void;
  onPutLibraryLookCardInGraveyard?: (cardId: string) => void;
  onSendLibraryLookCardToHand?: (cardId: string) => void;
  onRepeatVaultLook?: () => void;
  onKeepVaultLookCards?: () => void;
  onCloseLibraryLook?: () => void;
  onToggleTapCard?: (seatId: string, cardId: string, location: CardUserData["location"]) => void;
  onChooseMana?: (color: ManaColor) => void;
  onCancelManaChoice?: () => void;
  onChooseMyriadTapMana?: () => void;
  onChooseMyriadTapSearch?: () => void;
  onCancelMyriadTapChoice?: () => void;
  gameStage?: "mulligan" | "playing";
  /** Multiplayer spectator: hides the host's action buttons and relabels the hand strip with `spectatorHandLabel`. */
  spectator?: boolean;
  spectatorHandLabel?: string;
  /** Multiplayer friend seated at a remote seat who may not act yet: own hand is shown and inspectable, but every action control is hidden/inert. */
  guestReadOnly?: boolean;
  /** Multiplayer friend who plays their seat: the full action HUD, minus the host-only Agent Activity panel (the stops grid, Full Control and Stop Next drive the friend's own seat settings). */
  guestActing?: boolean;
  /** Test/sandbox tools (manual Draw / Search Library / life +- / move cards between zones / counters). Default on (solo play); a friend's table and a multiplayer host outside sandbox mode pass false. */
  testTools?: boolean;
  /** Mulligan step: this seat already kept (hides Keep/Mulligan) and the names of seats still deciding ("Waiting for ... to decide"). */
  mulliganKept?: boolean;
  mulliganWaitingFor?: string[];
  humanMulligans?: number;
  mulliganReturnCardIds?: string[];
  mulliganReturnRequired?: number;
  onKeepHand?: () => void;
  onMulligan?: () => void;
  onToggleMulliganReturnCard?: (card: VisibleCard) => void;
  onAdvanceTurn?: () => void;
  onEndTurn?: () => void;
  onPassPriority?: () => void;
  onSetBatchMarker?: (itemId: string, positions: number[]) => void;
  /** kernel loop shortcut (CR 731): let the top of the stack resolve this many times in a row / leave an interrupt marker "give me priority after k rounds" */
  onResolveRounds?: (rounds: number) => void;
  onSetLoopMarker?: (afterRounds: number) => void;
  loopMarker?: number;
  onRespond?: () => void;
  onRespondWithSelectedCard?: () => void;
  onResolvePendingTrigger?: () => void;
  onToggleBlocker?: (blockerCardId: string) => void;
  selectedBlockerIds?: string[];
  onConfirmBlockers?: () => void;
  onPassBlocks?: () => void;
  onPayCumulativeUpkeep?: () => void;
  onSacrificeRuleSource?: () => void;
  priorityStopSettings?: PriorityStopSettings;
  onTogglePhaseStop?: (phase: string, seatIndex: number) => void;
  onToggleStopOnStackResponse?: () => void;
  onToggleStopOnAttacked?: () => void;
  onToggleStopOnTargeted?: () => void;
  onToggleStopOnChoicePrompt?: () => void;
  onToggleStopOnOwnTrigger?: () => void;
  onToggleFullControl?: () => void;
  /** "Yield until end of turn" for the viewing seat: the button, Shift+Space; `yielding` shows the badge. */
  onToggleYield?: () => void;
  yielding?: boolean;
  holdPriorityOnce?: boolean;
  /** Kernel mode: the engine's own count of every player's turn (shown only as the banner tooltip; the banner shows the legacy round number); also marks kernel mode (the stack dock clears the moment the stack is empty). */
  kernelTurnNumber?: number;
  /** Kernel mode: the engine's raw step id (tells the first-strike damage step apart) and who owes a decision / declaration, for the turn indicator. */
  kernelStepId?: string;
  kernelWaiting?: { seatId: string; kind: "choice" | "attackers" | "blockers" };
  /** Kernel mode: small controls (engine badge, game speed) rendered in the top-left HUD under the turn indicator, in normal flow so they never cover the turn text. */
  kernelHudExtras?: ReactNode;
  /** Kernel multiplayer: the decision clock drawn ON THE TABLE beside this seat's life plate (a DOM overlay projected every frame; ticking happens inside `node`, never here). */
  kernelSeatClock?: { seatId: string; node: ReactNode };
  /** Kernel mode: an open target / card pick answered by clicking the highlighted permanents, players and hand cards (ids are the table's card / seat ids). Absent = legacy behaviour. */
  kernelPick?: KernelBoardPick;
  /** kernel mode: card names in the action log show the full card on hover */
  hoverLogCards?: boolean;
  /** Kernel mode: hand card ids that can be cast / played right now (a glow) and the reason shown on the others */
  kernelCastableIds?: string[];
  kernelHandReasons?: Record<string, string>;
  /** kernel: why the human's priority window stopped and what they can respond with (undefined = not stopped) */
  kernelPriorityExplain?: PriorityExplain;
  // Kernel mode: whether the commander in the command zone can be cast right now (timing + full cost incl. tax from sources and/or the pool). Castable -> it can be dragged onto the battlefield like a hand card.
  kernelCommanderCast?: { castable: boolean; cardId?: string; reason?: string };
  /** Kernel mode: extra buttons for a card's detail view (turn face up, cast prepared, flashback / alternative-cost casts) that only the kernel lists, and what they do */
  kernelCardActions?: (cardId: string) => Array<{ id: string; label: string; title?: string }>;
  onKernelCardAction?: (actionId: string) => void;
  // Recently resolving/resolved stack items (newest first) with their "result" derived from the events produced while they resolved — the
  // stack shows what each item DID, so the game reads without the log.
  stackFeed?: StackFeedEntry[];
  // Per stack item id: "when this resolves you'll have to choose..." — the cue to respond BEFORE the choice appears.
  stackPrompts?: Record<string, string>;
  // Seats that must pass before the top stack item resolves, and which of them already have (drives the priority pips).
  requiredPasses?: string[];
  priorityPasses?: string[];
  onStopNext?: () => void;
}

export interface StackFeedEntry {
  id: string;
  view: PendingActionView;
  // Newest event id when the item began resolving: everything produced after it (newest-first log) is this item's result.
  startEventId?: string;
  status: "resolving" | "resolved";
  resolvedAt?: number;
}

const STACK_FEED_RESOLVED_VISIBLE_MS = 7000;
const STACK_FEED_MAX_RESULT_LINES = 4;
// Bookkeeping lines that say what was put on the stack or who passed, not what the item did.
const STACK_FEED_NOISE = /\bpassed priority\b|\bcasts?\b|\bonto the stack\b|\btriggered abilit/i;

// The lines produced while an item resolved, oldest first, without bookkeeping noise.
function stackFeedResultLines(events: GameSession["events"], startEventId: string | undefined): string[] {
  const lines: string[] = [];
  for (let index = 0; index < events.length && index < 60; index += 1) {
    const event = events[index];
    if (startEventId !== undefined && event.id === startEventId) break;
    if (event.detail === "Mana" || event.detail === "Phase change" || event.detail === "Timing" || event.detail === "Rules") continue;
    if (STACK_FEED_NOISE.test(event.message)) continue;
    lines.push(event.message);
  }
  return lines.reverse();
}

function stackFeedName(view: PendingActionView): string {
  return view.type === "spell" ? view.cardName : view.type === "trigger" ? view.sourceCardName : "Phase change";
}

interface StackDockProps {
  // The live stack, top of stack first.
  items: PendingActionView[];
  feed: StackFeedEntry[];
  events: GameSession["events"];
  seats: PlayerSeat[];
  requiredPasses: string[];
  passedSeatIds: string[];
  prioritySeatId?: string;
  humanSeatId?: string;
  humanHasPriority: boolean;
  prompts: Record<string, string>;
  // True while a stack item is genuinely waiting for passes (as opposed to the dock just lingering after an auto-resolve).
  live: boolean;
  pendingType?: "spell" | "trigger" | "phase";
  canRespondSelected: boolean;
  onPass?: () => void;
  passLabel?: string;
  /** kernel only: with an empty stack the forward button (names where it leads) replaces "Pass priority" */
  forward?: ForwardButton;
  onForward?: () => void;
  /** transient "use the button" hint after Space on an empty stack */
  spaceHint?: string;
  /** kernel: the stop reason + responses (printed under "You have priority.") */
  explain?: PriorityExplain;
  onRespond?: () => void;
  onRespondSelected?: () => void;
  onResolveTrigger?: () => void;
  onSetBatchMarker?: (itemId: string, positions: number[]) => void;
  onResolveRounds?: (rounds: number) => void;
  onSetLoopMarker?: (afterRounds: number) => void;
  loopMarker?: number;
}

// The ONE stack display (Arena-style): the stack as a column of cards on the right, top of stack first, the item that is resolving
// highlighted, what each item did right under it once it has resolved, who still has to pass, and the stack's own buttons. A fast
// auto-resolve (nothing to respond to) still shows here as "Resolving…" instead of flashing past.
export function StackDock(props: StackDockProps) {
  const [now, setNow] = useState(() => Date.now());
  const hasResolved = props.feed.some((entry) => entry.status === "resolved");
  useEffect(() => {
    if (!hasResolved) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [hasResolved]);
  const resolvingIds = new Set(props.feed.filter((entry) => entry.status === "resolving").map((entry) => entry.id));
  const liveIds = new Set(props.items.map((item) => item.id));
  // An item that is resolving but was never put in the displayed stack (auto-resolve fast path) still gets a row.
  const extraRows = props.feed.filter((entry) => entry.status === "resolving" && !liveIds.has(entry.id)).map((entry) => entry.view);
  const rows = [...extraRows, ...props.items];
  const resolved = props.feed.filter((entry) => entry.status === "resolved" && entry.resolvedAt !== undefined && now - entry.resolvedAt < STACK_FEED_RESOLVED_VISIBLE_MS && !liveIds.has(entry.id)).slice(0, 2);
  if (rows.length === 0 && resolved.length === 0) return null;
  const hasPrompts = Object.keys(props.prompts).length > 0;
  return (
    <div className="three-hud stack-dock" aria-label="Stack" aria-live="polite">
      <div className="stack-dock-header">
        <strong>Stack</strong>
        <small>{rows.length === 0 ? "empty" : `${rows.length} item${rows.length === 1 ? "" : "s"}`}</small>
        {props.live ? <PriorityPips seats={props.seats} required={props.requiredPasses} passed={props.passedSeatIds} prioritySeatId={props.prioritySeatId} humanSeatId={props.humanSeatId} /> : null}
      </div>
      <div className="stack-dock-scroll">
        {rows.map((view, index) => {
          const resolving = resolvingIds.has(view.id);
          const description = view.type === "phase" ? undefined : view.description;
          const kind = view.type === "spell" ? "Spell" : view.type === "trigger" ? "Ability" : "Phase";
          const note = props.prompts[view.id];
          const affectsYou = description?.affectsPlayerSeatId !== undefined && description.affectsPlayerSeatId === props.humanSeatId;
          return (
            <div className={`stack-dock-item${index === 0 ? " is-top" : ""}${resolving ? " is-resolving" : ""}${affectsYou ? " targets-you" : ""}`} key={view.id}>
              {view.type !== "phase" && view.sourceCard ? <VisualCard card={view.sourceCard} compact hover={cardHoverHandlers(view.sourceCard)} /> : null}
              <div className="stack-dock-body">
                <div className="stack-feed-head">
                  <span className="stack-feed-kind">{kind}</span>
                  <strong>{stackFeedName(view)}</strong>
                </div>
                <small className="stack-feed-status">{resolving ? "Resolving…" : index === 0 ? "Resolves next" : "Waiting"}</small>
                {affectsYou ? <span className="stack-target-badge">Targets you / your stuff — consider responding</span> : null}
                {description ? (
                  <p className="stack-feed-meta">
                    {description.controllerSeatId === props.humanSeatId ? "yours" : description.controller}
                    {description.modes.length > 0 ? ` · ${description.modes.join(" / ")}` : ""}
                  </p>
                ) : null}
                {description && description.targets.length > 0 ? (
                  <ul className="stack-dock-targets" aria-label="Targets">
                    {description.targets.map((target, targetIndex) => (
                      <li key={`${target.cardId ?? target.seatId}-${targetIndex}`} className={target.seatId === props.humanSeatId ? "is-mine" : undefined}>
                        {target.label}
                      </li>
                    ))}
                  </ul>
                ) : description?.targetsPending ? (
                  <p className="stack-feed-meta">Target chosen as it resolves</p>
                ) : null}
                {description?.summary ? <p className="stack-dock-summary">{description.summary}</p> : null}
                {description?.count && description.count > 1 && props.humanHasPriority && props.onSetBatchMarker ? <BatchMarkerControl itemId={view.id} count={description.count} current={description.myMarkers ?? []} onSet={props.onSetBatchMarker} /> : null}
                {note ? <p className="stack-prompt-note">⚠ {note}</p> : null}
              </div>
            </div>
          );
        })}
        {resolved.map((entry) => {
          const lines = stackFeedResultLines(props.events, entry.startEventId);
          const shown = lines.slice(-STACK_FEED_MAX_RESULT_LINES);
          return (
            <div className="stack-dock-item is-resolved" key={`done-${entry.id}`}>
              <div className="stack-dock-body">
                <div className="stack-feed-head">
                  <span className="stack-feed-kind">Resolved</span>
                  <strong>{stackFeedName(entry.view)}</strong>
                </div>
                {shown.length > 0 ? (
                  <ul className="stack-feed-results">
                    {lines.length > shown.length ? <li className="stack-feed-more">+{lines.length - shown.length} earlier</li> : null}
                    {shown.map((line, lineIndex) => (
                      <li key={`${lineIndex}-${line}`}>{line}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="stack-feed-meta">Nothing further happened.</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {props.live ? (
        <div className="stack-dock-footer">
          <span className={props.humanHasPriority && hasPrompts ? "stack-respond-now" : undefined}>
            {props.humanHasPriority ? (hasPrompts ? "Your chance to respond, before the choice appears." : "You have priority.") : `${props.seats.find((seat) => seat.id === props.prioritySeatId)?.name ?? "An agent"} has priority.`}
          </span>
          {props.humanHasPriority && props.explain ? <span className="stack-dock-explain" data-testid="stack-dock-explain">{explainLine(props.explain)}</span> : null}
          <div className="stack-dock-buttons">
            {props.forward && props.forward.mode !== "pass" ? (
              <button type="button" className={`stack-dock-pass stack-dock-forward${props.forward.mode === "endTurn" ? " is-end-turn" : ""}`} data-testid="stack-dock-forward" data-mode={props.forward.mode} title={props.forward.title} disabled={!props.humanHasPriority} onClick={props.onForward}
                style={props.forward.mode === "endTurn" ? { background: "#9c3b2e", borderColor: "#d96d5f", color: "#fff" } : undefined}>{props.forward.label}</button>
            ) : (
              <button type="button" className="stack-dock-pass" title={props.passLabel ? "Pass priority (Space): passes once; the game moves on only when every player passes in turn" : "Pass priority (Space)"} disabled={!props.humanHasPriority} onClick={props.onPass}>{props.passLabel ?? "Pass Priority"}</button>
            )}
            <button type="button" disabled={!props.humanHasPriority || !props.canRespondSelected} onClick={props.onRespondSelected}>Respond Selected</button>
            {props.forward && props.forward.mode !== "pass" ? null : <button type="button" disabled={!props.humanHasPriority} onClick={props.onRespond}>Review Response</button>}
            {props.spaceHint ? <span className="stack-dock-explain" role="status" data-testid="space-hint">{props.spaceHint}</span> : null}
            {props.pendingType === "trigger" ? (
              <button type="button" disabled={!props.humanHasPriority} onClick={props.onResolveTrigger}>Resolve Trigger</button>
            ) : null}
          </div>
          <LoopShortcutControl stackSize={rows.length} hasPriority={props.humanHasPriority} marker={props.loopMarker} onRun={props.onResolveRounds} onSetMarker={props.onSetLoopMarker} />
        </div>
      ) : null}
    </div>
  );
}

// Who has to pass for the top item to resolve and who already has — "all passed, so it resolves" made visible.
function PriorityPips({ seats, required, passed, prioritySeatId, humanSeatId }: { seats: PlayerSeat[]; required: string[]; passed: string[]; prioritySeatId?: string; humanSeatId?: string }) {
  const waiting = seats.filter((seat) => required.includes(seat.id));
  if (waiting.length === 0) return null;
  return (
    <div className="priority-pips" aria-label="Priority passes">
      {waiting.map((seat) => {
        const hasPassed = passed.includes(seat.id);
        const hasPriority = !hasPassed && seat.id === prioritySeatId;
        return (
          <span key={seat.id} className={`priority-pip${hasPassed ? " is-passed" : ""}${hasPriority ? " has-priority" : ""}`} title={hasPassed ? "passed" : hasPriority ? "has priority" : "waiting"}>
            {hasPassed ? "✓" : hasPriority ? "●" : "○"} {seat.id === humanSeatId ? "You" : seat.name}
          </span>
        );
      })}
    </div>
  );
}

export type PendingActionView =
  | {
      id: string;
      type: "phase";
      actorSeatId: string;
      message: string;
    }
  | {
      id: string;
      type: "spell";
      actorSeatId: string;
      cardName: string;
      cardTypeLine?: string;
      message: string;
      // Live lookup of the actual card (see AppFlow.tsx's withPendingActionSourceCard) — lets the
      // stack HUD render real card art instead of just the name/type-line strings above. Can be
      // missing if the card already left the zone this was derived from (fizzled counterspell, ...).
      sourceCard?: VisibleCard;
      description?: StackItemDescription;
    }
  | {
      id: string;
      type: "trigger";
      actorSeatId: string;
      controllerSeatId: string;
      sourceCardName: string;
      triggerKind: "common";
      message: string;
      sourceCard?: VisibleCard;
      description?: StackItemDescription;
    };

type RuleChoiceView =
  | {
      kind: "choose_card_from_library";
      sourceCardName: string;
      prompt: string;
      cards: VisibleCard[];
      destination: "hand" | "battlefield" | "graveyard" | "library";
      // "... put it into your hand or graveyard, then shuffle." (Dina's Guidance) — when set,
      // LibrarySearchModal offers one action button per zone listed here instead of a single
      // destination-based button, and onChoose is called with whichever the controller picked.
      destinationChoices?: Array<"hand" | "graveyard" | "battlefield">;
      allowedCardFilter?: string;
      // "Up to N"/"N" (Archaeomancer's Map's "up to two basic Plains cards," ...) — cards above
      // already excludes anything counted in chosenCount, so LibrarySearchModal can show "X of Y
      // chosen" and offer a Done button once at least one pick has been made instead of finalizing
      // (and closing) after the very first card regardless of maxChoices.
      maxChoices: number;
      chosenCount: number;
    }
  | {
      kind: "choose_creature_from_graveyards";
      sourceCardName: string;
      prompt: string;
      cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
      // Meren of Clan Nel Toth's own conditional destination (battlefield if affordable, hand
      // otherwise) makes the plain "Return to Battlefield" label actively wrong for that shape —
      // varies per card the same way choose_creature_on_battlefield's own actionLabel already does.
      actionLabel: string;
    }
  | {
      kind: "choose_creature_on_battlefield";
      sourceCardName: string;
      prompt: string;
      cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
      // "Put a coin counter on..." vs. some other future battlefield-target counter effect —
      // varies per card, so the label comes from the choice itself rather than being hardcoded in
      // the modal the way "Return to Battlefield" can be for the graveyard-sourced kind above.
      actionLabel: string;
    }
  | {
      kind: "choose_creature_to_sacrifice";
      sourceCardName: string;
      prompt: string;
      cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
      actionLabel: string;
    }
  // "Each player sacrifices a creature or planeswalker of their choice." (Plaguecrafter, Accursed
  // Marauder, ...) — the human controller's own pick, distinct from choose_creature_to_sacrifice
  // (an activated ability's cost, creature-only) since this pool can include planeswalkers too.
  | {
      kind: "choose_each_player_sacrifice";
      sourceCardName: string;
      prompt: string;
      cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
      actionLabel: string;
    }
  // "As an additional cost to cast this spell, sacrifice a creature." (Village Rites, ...) — opened
  // BEFORE the spell is cast, unlike every other choice here which resolves an already-cast spell's
  // effect.
  | {
      kind: "choose_creature_to_sacrifice_for_cast";
      sourceCardName: string;
      prompt: string;
      cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
      actionLabel: string;
    }
  // "Choose one or more" spells: tick any non-empty subset of the modes (or, for "choose three, the same mode more than once", spread exactly N picks over them), confirm.
  | {
      kind: "choose_modal_set";
      sourceCardName: string;
      prompt: string;
      options: Array<{ index: number; label: string }>;
      min: number;
      max: number;
      repeatable: boolean;
    }
  | {
      kind: "choose_modal_option";
      sourceCardName: string;
      prompt: string;
      // `card`: set when the option is a card target (Victimize's graveyard creatures, ...) so the picker shows its art and text.
      options: Array<{ index: number; label: string; card?: VisibleCard }>;
    }
  // The general "this effect says target and you control it" choice — see AppFlow.tsx's
  // choose_effect_target PendingRuleChoice for the full rationale. zone picks which UI this renders
  // as: "battlefield" uses the board-click ring highlight (see BoardTargetingChoice/
  // asBoardTargetingChoice below), "graveyard" reuses TargetPickerModal's card-art list, "player"
  // uses a small button-per-player modal — cards/players is populated for whichever zone applies,
  // empty for the other.
  | {
      kind: "choose_effect_target";
      sourceCardName: string;
      prompt: string;
      optional: boolean;
      zone: "battlefield" | "graveyard" | "player";
      cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
      players: Array<{ seatId: string; seatName: string }>;
    }
  | {
      kind: "choose_proliferate_targets";
      sourceCardName: string;
      prompt: string;
      cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
      players: Array<{ seatId: string; seatName: string; countersLabel: string }>;
    }
  | {
      kind: "choose_aura_attach_target";
      sourceCardName: string;
      prompt: string;
      cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
      actionLabel: string;
    }
  // Equip's real target choice — see AppFlow.tsx's choose_equip_target PendingRuleChoice. Always a
  // "creature you control" pool (no opponent half, unlike choose_aura_attach_target), rendered with
  // the same board-click ring highlight as a battlefield-zone choose_effect_target.
  | {
      kind: "choose_equip_target";
      sourceCardName: string;
      prompt: string;
      cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
      actionLabel: string;
    }
  | {
      kind: "manual_review";
      sourceCardId: string;
      sourceCardName: string;
      prompt: string;
      isCumulativeUpkeep?: boolean;
      cumulativeUpkeepCost?: number;
    }
  | {
      kind: "order_triggers";
      prompt: string;
      triggers: Array<{ sourceCardId: string; sourceCardName: string; text: string }>;
      orderedTriggers: Array<{ sourceCardId: string; sourceCardName: string; text: string }>;
    }
  | {
      kind: "miracle_offer";
      sourceCardName: string;
      prompt: string;
      miracleCost: number;
      // Set only when the offered card is a Room — MiracleOfferModal offers one accept button per
      // door instead of a single generic one, so the player's door choice is honored the same way
      // a normal cast already lets them choose which half to play.
      doorFaces?: [string, string];
    }
  | {
      kind: "optional_trigger";
      sourceCardName: string;
      prompt: string;
    }
  | {
      kind: "commander_zone_choice";
      sourceCardName: string;
      prompt: string;
      fromZone?: "graveyard" | "exile";
    }
  | {
      kind: "discard_to_hand_size";
      prompt: string;
      hand: VisibleCard[];
      requiredDiscards: number;
      // See AppFlow.tsx's PendingRuleChoice "discard_to_hand_size" variant — set when this picker
      // is reused for a trigger other than the real cleanup-step hand-size rule (e.g. Plaguecrafter).
      sourceCardName?: string;
    }
  | {
      kind: "put_cards_on_library";
      sourceCardName: string;
      prompt: string;
      hand: VisibleCard[];
      requiredCount: number;
    }
  | {
      kind: "connive_discard";
      sourceCardName: string;
      prompt: string;
      hand: VisibleCard[];
    }
  | {
      kind: "return_land_to_hand";
      sourceCardName: string;
      prompt: string;
      lands: VisibleCard[];
    }
  | {
      kind: "choose_permanent_to_blink";
      sourceCardName: string;
      prompt: string;
      permanents: VisibleCard[];
    }
  | {
      kind: "choose_creature_type";
      sourceCardName: string;
      prompt: string;
      currentChoice?: string;
    }
  | {
      kind: "choose_color";
      sourceCardName: string;
      prompt: string;
      currentChoice?: string;
      excludedColor?: string;
    }
  | {
      kind: "distribute_attack_trigger_mana";
      sourceCardName: string;
      prompt: string;
      amount: number;
    };

interface BlockChoiceView {
  attackerName: string;
  defenderName: string;
  attackingCard: VisibleCard;
  blockers: VisibleCard[];
}

interface LibraryLookState {
  seatId: string;
  mode: "scry" | "surveil" | "reorder" | "choose_one" | "choose_one_bottom" | "vault_look";
  cards: VisibleCard[];
  remaining: number;
  orderedCards?: VisibleCard[];
  // "choose_one_bottom" only (Growing Rites of Itlimoc's "a creature card") — restricts which card
  // the "To Hand" action is actually offered for.
  allowedCardFilter?: string;
  // "choose_one_bottom" only: where the cards NOT sent to hand go — undefined/"bottom" (Growing
  // Rites of Itlimoc) or "graveyard" (Grisly Salvage). See AppFlow.tsx's own LibraryLookState.
  restDestination?: "bottom" | "graveyard";
}

type DraggedZone = "hand" | "graveyard" | "exile";
type TableZone = "graveyard" | "exile";

interface CardUserData {
  kind: "card";
  card: VisibleCard;
  seatId: string;
  location: "battlefield" | "command";
}

interface ZoneUserData {
  kind: "zone";
  seatId: string;
  zone: TableZone;
}

interface PlayerUserData {
  kind: "player";
  seatId: string;
}

type InteractionUserData = CardUserData | ZoneUserData | PlayerUserData;

// Rule choices whose legal targets already live on the battlefield (Athreos-style battlefield
// counter placement, the Aura post-hoc attach retarget, and a choose_effect_target whose spec.zone
// is "battlefield" — a plain destroy/exile/bounce/damage-to-creature effect) — these are answered
// by clicking the board directly instead of a text-list modal. choose_creature_from_graveyards (and
// a choose_effect_target whose zone is "graveyard") has no battlefield presence (graveyards aren't
// rendered per-card in the 3D scene), so those keep a modal — see TargetPickerModal.
type BoardTargetingChoice =
  | Extract<RuleChoiceView, { kind: "choose_creature_on_battlefield" | "choose_aura_attach_target" | "choose_equip_target" }>
  | Extract<RuleChoiceView, { kind: "choose_effect_target" }>;

function asBoardTargetingChoice(choice: RuleChoiceView | undefined): BoardTargetingChoice | undefined {
  if (choice?.kind === "choose_creature_on_battlefield" || choice?.kind === "choose_aura_attach_target" || choice?.kind === "choose_equip_target") return choice;
  if (choice?.kind === "choose_effect_target" && choice.zone === "battlefield") return choice;
  return undefined;
}

// Sized to give each player's battlefield rectangle (see PLAYER_AREAS) real room before permanents
// start crowding, plus a side strip outside each rectangle for the non-battlefield zones (see
// zoneStripX) and margin beyond the near edge for the hand-count label (see zoneStripPosition and
// the "Hand N" placement in rebuildDynamicScene) — both used to be squeezed inside the battlefield
// rectangle itself, competing with permanents for the same space.
const TABLE_WIDTH = 40;
const TABLE_DEPTH = 16;

// Ordered as a clockwise walk around the table's perimeter (front-left -> back-left -> back-right
// -> front-right), not just "left column then right column" — this array is indexed by seat position
// in the turn-order array (session.seats), so the walk order here IS the visual turn order. Getting
// this wrong doesn't break legality (turns still advance by array index either way), but it makes
// play visibly hop diagonally across the table instead of proceeding around it like a real game.
// The default camera (see cameraState's yaw:0 initial value in the component below) sits on the
// positive-Z side looking toward the table center, i.e. +Z is "front"/near the viewer and -Z is
// "back"/far — walking front-left(-X,+Z) -> front-right(+X,+Z) -> back-right(+X,-Z) -> back-left
// (-X,-Z), the array's PREVIOUS order, is actually counter-clockwise under that convention (reported
// live as "turn order is going counter-clockwise"); front-right and back-left are swapped from that
// order here to make the walk genuinely clockwise instead.
const PLAYER_AREAS = [
  { x: -8.6, z: 3.35, rot: 0, minX: -15.8, maxX: -1.4, minZ: 0.6, maxZ: 6.1 },
  { x: -8.6, z: -3.35, rot: Math.PI, minX: -15.8, maxX: -1.4, minZ: -6.1, maxZ: -0.6 },
  { x: 8.6, z: -3.35, rot: Math.PI, minX: 1.4, maxX: 15.8, minZ: -6.1, maxZ: -0.6 },
  { x: 8.6, z: 3.35, rot: 0, minX: 1.4, maxX: 15.8, minZ: 0.6, maxZ: 6.1 }
];

const imageTextureLoader = new THREE.TextureLoader();
imageTextureLoader.setCrossOrigin("anonymous");
const cardImageTextureCache = new Map<string, THREE.Texture>();
const cardImageTexturePending = new Map<string, Promise<THREE.Texture>>();
const failedCardImageUrls = new Set<string>();
const counterBadgeTextureCache = new Map<string, THREE.Texture>();

interface ThreeGameTableBoundaryState {
  error?: Error;
}

// THREE.WebGLRenderer's constructor (see the mount effect below) throws synchronously when the
// browser genuinely cannot create a WebGL context at all — no hardware-accelerated backend and no
// working software fallback (hardware acceleration disabled, a blocklisted/outdated GPU driver, a
// remote/VM session with no GPU passthrough, ...). React propagates an error thrown inside an effect
// to the nearest error boundary the same way it does a render error, but without one here that crash
// took the ENTIRE game UI down with it — a bare, unrecoverable Next.js Runtime Error overlay —
// instead of just the 3D board failing to come up. Reported live: "WebGL creation failed ...
// FEATURE_FAILURE_WEBGL_EXHAUSTED_DRIVERS" crashing the whole app on startup.
class ThreeGameTableBoundary extends Component<{ children: ReactNode }, ThreeGameTableBoundaryState> {
  state: ThreeGameTableBoundaryState = {};

  static getDerivedStateFromError(error: Error): ThreeGameTableBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ThreeGameTable failed to render:", error, info.componentStack);
  }

  render() {
    const error = this.state.error;
    if (!error) return this.props.children;
    const isWebglFailure = /webgl/i.test(error.message);
    return (
      <section className="three-game-shell three-board-fallback">
        <div>
          <p className="three-board-fallback-title">
            {isWebglFailure ? "The 3D game board couldn't start." : "Something went wrong rendering the game board."}
          </p>
          <p className="three-board-fallback-detail">
            {isWebglFailure
              ? "Your browser reported that it couldn't create a WebGL context, which this board requires. Check that hardware acceleration is enabled (chrome://gpu on Chrome), update your graphics drivers, or try a different browser/device."
              : error.message}
          </p>
        </div>
      </section>
    );
  }
}

export function ThreeGameTable(props: ThreeGameTableProps) {
  return (
    <ThreeGameTableBoundary>
      <ThreeGameTableInner {...props} />
    </ThreeGameTableBoundary>
  );
}

function ThreeGameTableInner(props: ThreeGameTableProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const targetHighlightGroupRef = useRef<THREE.Group | null>(null);
  const stackArrowGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const cardMeshesRef = useRef<THREE.Object3D[]>([]);
  const frameRef = useRef<number | undefined>(undefined);
  const propsRef = useRef(props);
  // Start on the viewer's own side: the default camera (yaw 0) sits on the +Z side, which is where seat 0 lives; a viewer whose seat is on the far
  // side (a friend at seat 1/2) starts turned around (yaw PI) so their own battlefield and hand are the near ones.
  const cameraState = useRef({ yaw: PLAYER_AREAS[Math.max(0, props.session.seats.findIndex((seat) => seat.id === (hostHumanSeat(props.session.seats) ?? props.session.seats[0])?.id))]?.rot ?? 0, pitch: -0.85, distance: 26, target: new THREE.Vector3(0, 0, 0) });
  const movementKeys = useRef({ forward: false, left: false, back: false, right: false });
  const boardInputActive = useRef(false);
  const pointer = useRef({ down: false, button: 0, x: 0, y: 0, moved: false });
  const hoveredCardRef = useRef<CardUserData | undefined>(undefined);
  const draggedBattlefieldCardRef = useRef<CardUserData | undefined>(undefined);
  const draggedCommanderRef = useRef<CardUserData | undefined>(undefined);
  const draggedHandCardRef = useRef<VisibleCard | undefined>(undefined);
  const dropGhostRef = useRef<THREE.Group | null>(null);
  // Screen-space anchors for the agent-hand overlays (see the animate() loop) — kept out of React
  // state and written directly to each div's style every frame, the same way camera movement itself
  // is imperative, so tracking a moving/orbiting camera doesn't mean a state update (and full
  // reconciliation) 60 times a second.
  const agentHandAnchorRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const seatClockRef = useRef<HTMLDivElement | null>(null);
  const [draggingHandCardId, setDraggingHandCardId] = useState<string | undefined>();
  const [draggingZone, setDraggingZone] = useState<DraggedZone | undefined>();
  const [zoneView, setZoneView] = useState<{ seatId: string; zone: TableZone } | undefined>();
  // The seat whose emblems are being read (click the life plate of a player wearing the EMBLEM badge).
  const [emblemSeatId, setEmblemSeatId] = useState<string | undefined>();
  // Toggles the 3D life-total plates (addLifeTotalPlate) between life totals and commander damage
  // taken — a button flips this, and it's threaded into rebuildDynamicScene the same way
  // selectedCardId already is, since both need a full scene rebuild to actually change what's drawn
  // on those plates.
  const [showCommanderDamage, setShowCommanderDamage] = useState(false);
  // The agent-hand-anchor panels below render every AI seat's actual hand face-up as a debug/
  // observer view (see that block's own aria-label) — not something a real opponent could see.
  // Purely a DOM-visibility toggle (unlike showCommanderDamage above), so it doesn't need to touch
  // rebuildDynamicScene or trigger a scene rebuild at all.
  const [showAgentHands, setShowAgentHands] = useState(true);
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityPosition, setActivityPosition] = useState({ x: 24, y: 144 });
  const [activityDragOffset, setActivityDragOffset] = useState<{ x: number; y: number } | undefined>();
  // Same drag/position pattern as the Agent Activity panel above, kept as its own independent
  // instance (not a shared/generalized one) so both panels can be open and dragged around
  // separately — a different default position (offset right) keeps them from opening stacked on
  // top of each other.
  const [actionLogOpen, setActionLogOpen] = useState(false);
  const [actionLogPosition, setActionLogPosition] = useState({ x: 400, y: 144 });
  const [priorityStopsOpen, setPriorityStopsOpen] = useState(false);
  // "Hide Menu": collapses the top-right button menu (Agent Activity / Action Log / Stops / ...) down to just its own toggle. It does NOT touch
  // panels that are open (Agent Activity, Action Log, Stack): those stay put until closed with their own buttons. CSS-only (see
  // .is-hud-hidden in globals.css). Remembered between sessions in localStorage.
  const [hudHidden, setHudHidden] = useState(false);
  const [activityCollapsed, setActivityCollapsed] = useState(false);
  const [actionLogCollapsed, setActionLogCollapsed] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem("mtg-hud-hidden") === "1") setHudHidden(true);
    } catch {
      // storage unavailable: start with the HUD visible
    }
  }, []);
  const toggleHudHidden = useCallback(() => {
    setHudHidden((current) => {
      const next = !current;
      try {
        window.localStorage.setItem("mtg-hud-hidden", next ? "1" : "0");
      } catch {
        // not persisted; still toggles for this session
      }
      return next;
    });
  }, []);
  // H toggles it from anywhere, except while typing in a field or with a modifier held.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "h" || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName))) return;
      toggleHudHidden();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleHudHidden]);
  // Enlarged read-only preview of the hand card under the mouse (own hand and observer-view agent hands);
  // clicking still opens the full inspector.
  const [hoverPreviewCard, setHoverPreviewCard] = useState<VisibleCard | undefined>();
  // Hover events from card lists elsewhere on the page (graveyard / exile / library search / look-at-top / prompts) feed the same preview.
  useEffect(() => {
    const onHover = (event: Event) => {
      const detail = (event as CustomEvent<{ card?: VisibleCard; leaveId?: string }>).detail;
      if (detail?.card) setHoverPreviewCard(detail.card);
      else if (detail?.leaveId) setHoverPreviewCard((current) => (current?.id === detail.leaveId ? undefined : current));
    };
    window.addEventListener(CARD_HOVER_EVENT, onHover);
    return () => window.removeEventListener(CARD_HOVER_EVENT, onHover);
  }, []);
  // Now that most priority windows auto-pass instead of stopping the human (see priorityStops.ts),
  // props.pendingAction often goes from set to undefined within the same tick an agent's decision
  // resolves — the stack HUD below used to key directly off props.pendingAction, so a spell an agent
  // cast with nothing to respond to flashed by faster than a human could read it. This mirrors the
  // last live pendingAction/stackActions for a minimum visible duration instead, only replacing it
  // early when a NEW action actually arrives (never extending an old one past a new one).
  const STACK_HUD_MIN_VISIBLE_MS = 4000;
  const [displayedAction, setDisplayedAction] = useState<PendingActionView | undefined>(props.pendingAction);
  const [displayedStack, setDisplayedStack] = useState<PendingActionView[]>(props.stackActions ?? []);
  const stackHudHideTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (props.pendingAction) {
      if (stackHudHideTimer.current !== undefined) {
        window.clearTimeout(stackHudHideTimer.current);
        stackHudHideTimer.current = undefined;
      }
      setDisplayedAction(props.pendingAction);
      setDisplayedStack(props.stackActions ?? []);
      return;
    }
    if (props.kernelTurnNumber !== undefined) {
      setDisplayedAction(undefined);
      setDisplayedStack([]);
      return;
    }
    if (displayedAction && stackHudHideTimer.current === undefined) {
      stackHudHideTimer.current = window.setTimeout(() => {
        setDisplayedAction(undefined);
        setDisplayedStack([]);
        stackHudHideTimer.current = undefined;
      }, STACK_HUD_MIN_VISIBLE_MS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.pendingAction, props.stackActions]);
  useEffect(
    () => () => {
      if (stackHudHideTimer.current !== undefined) window.clearTimeout(stackHudHideTimer.current);
    },
    []
  );
  const [actionLogDragOffset, setActionLogDragOffset] = useState<{ x: number; y: number } | undefined>();
  const [reasoningSeatId, setReasoningSeatId] = useState<string | undefined>();
  const human = hostHumanSeat(props.session.seats) ?? props.session.seats[0];
  const incomingAttack = incomingAttackView(props.session);
  const testTools = props.testTools !== false;
  const agentSeats = props.session.seats.filter((seat) => seat.kind === "agent");
  const latest = props.session.events[0];
  const phaseNotice = latest?.detail === "Phase change" ? latest : undefined;
  const recentEvents = props.session.events.slice(0, 8);
  // "What card was played by who, and what triggers happened" (the user's own framing) — every
  // real board-state change (casts, land plays, trigger resolutions, zone/life/counter changes,
  // combat) is already logged with detail "Stack"/"Trigger"/"Rules action" via addEvent's many call
  // sites in AppFlow.tsx; this excludes only the noisiest bookkeeping categories (per-land-tap mana
  // logging, rules-engine bookkeeping, and the redundant "passes to X" phase-change ticker
  // already shown live in the top-left HUD) rather than requiring a second, separate logging system.
  // Unlike Agent Activity's last-8 slice, this keeps the full session.events history so it reads as
  // a complete record of the game so far, not just a rolling ticker.
  const actionLogEvents = props.session.events.filter(
    (event) => event.detail !== "Mana" && event.detail !== "Rules" && event.detail !== "Phase change"
  );
  const prioritySeat = props.session.seats.find((seat) => seat.id === props.prioritySeatId);
  const humanHasPriority = props.prioritySeatId === human.id;
  const humanIsActive = props.session.activePlayerId === human.id;
  // a response window that restricts what may be cast from the graveyard / exile to instant speed; in kernel mode the empty-stack "phase" window only shows the
  // priority UI (the kernel itself says what is legal), so it does not count
  const kernelStackWindowOpen = Boolean(props.pendingAction) && !(props.kernelTurnNumber !== undefined && props.pendingAction?.type === "phase");
  // Space = pass priority, Shift+Space = yield until end of turn (never while typing, on a button, or with a prompt/modal open; see lib/yieldShortcuts.ts).
  const shortcutPromptOpen = Boolean(props.ruleChoice || props.blockChoice || props.manaChoice || props.libraryLook || props.myriadTapChoice || props.basicLandFetchSearch || props.inspectedCard || priorityStopsOpen);
  // Kernel mode: "Pass priority" (button + Space) exists only while something is on the stack; with an empty stack the forward button names where it leads (game/forwardButton.ts).
  const isKernelTable = props.kernelTurnNumber !== undefined;
  const kernelStackLen = (props.pendingAction && props.pendingAction.type !== "phase" ? 1 : 0) + (props.stackActions?.length ?? 0);
  const forward = isKernelTable ? forwardButton({ stackLen: kernelStackLen, phase: props.kernelStepId ?? props.session.phase, activeSeatId: props.session.activePlayerId, viewerSeatId: human.id }) : undefined;
  const [spaceHint, setSpaceHint] = useState<string | undefined>(undefined);
  const spaceHintAt = useRef(0);
  const runForward = () => { if (forward?.mode === "endTurn") props.onEndTurn?.(); else if (forward?.mode === "pass") props.onPassPriority?.(); else props.onAdvanceTurn?.(); };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = priorityShortcut(describeKeyEvent(event), {
        active: !props.spectator && (props.gameStage ?? "playing") === "playing",
        canPass: Boolean(props.pendingAction) && humanHasPriority && Boolean(props.onPassPriority),
        promptOpen: shortcutPromptOpen || Boolean(document.querySelector('[role="dialog"], dialog[open]'))
      });
      if (!action) return;
      if (action === "pass") {
        const gate = shouldSpacePass({ kernel: isKernelTable, stackLen: kernelStackLen, holdsPriority: true });
        event.preventDefault();
        if (gate === "pass") props.onPassPriority?.();
        else if (gate === "hint" && forward && Date.now() - spaceHintAt.current > 4000) {
          // empty stack: Space must not end a step by accident, so it only points at the real button (rate limited)
          spaceHintAt.current = Date.now();
          setSpaceHint(`Use "${forward.label}" to move on`);
          window.setTimeout(() => setSpaceHint(undefined), 3500);
        }
        return;
      }
      event.preventDefault();
      props.onToggleYield?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });
  const stackTopFirst = [...displayedStack].reverse();
  const mulliganSelectedCount = props.mulliganReturnCardIds?.length ?? 0;
  const mulliganRequired = props.mulliganReturnRequired ?? 0;
  // A battlefield card being dragged by the player: its mesh (and badges) follow the pointer directly (moveCardObjects) and its x/z are left out of the render key,
  // so a drag costs one cheap object move per frame instead of a full React render + scene rebuild per pointer move. The drop commits the final position once.
  const liveDragRef = useRef<{ cardId: string; pos: { x: number; z: number } } | undefined>(undefined);
  const perfRef = useRef<FramePerf | null>(null);
  if (!perfRef.current) perfRef.current = new FramePerf(readPerfPref());
  const [perfPref, setPerfPref] = useState<PerfPref>(() => perfRef.current?.low ? "on" : "auto");
  useEffect(() => { setPerfPref(readPerfPref()); }, []);
  const tableRenderKey = useMemo(() => buildTableRenderKey(props.session, props.selectedCardId, liveDragRef.current?.cardId), [props.session, props.selectedCardId]);
  const boardTargetingChoice = asBoardTargetingChoice(props.ruleChoice);
  // A plain string rather than the choice object itself, since ruleChoiceView derives a fresh
  // object every render — using the object as a dependency would rebuild the highlight rings every
  // render instead of only when the actual legal-target set changes.
  const boardTargetingKey = boardTargetingChoice ? `${boardTargetingChoice.kind}:${boardTargetingChoice.cards.map((entry) => entry.card.id).join(",")}` : "";

  const kernelPickKey = props.kernelPick ? `${props.kernelPick.legalCardIds.join(",")}|${props.kernelPick.legalSeatIds.join(",")}|${props.kernelPick.selectedCardIds.join(",")}|${props.kernelPick.selectedSeatIds.join(",")}` : "";

  propsRef.current = props;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0d100d");
    sceneRef.current = scene;

    const dynamicGroup = new THREE.Group();
    dynamicGroupRef.current = dynamicGroup;
    scene.add(dynamicGroup);

    // Landing-spot preview for a permanent being dragged from hand — lives outside dynamicGroup so
    // it survives rebuildDynamicScene's group.clear() and can be repositioned every dragover
    // without waiting on a session-driven re-render.
    const dropGhost = new THREE.Group();
    dropGhost.visible = false;
    dropGhost.rotation.x = -Math.PI / 2;
    dropGhost.position.y = 0.09;
    const dropGhostFill = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 1.02),
      new THREE.MeshBasicMaterial({ color: "#f4c95d", transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false })
    );
    const dropGhostOutline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.72, 1.02)),
      new THREE.LineBasicMaterial({ color: "#f4c95d", transparent: true, opacity: 0.85 })
    );
    dropGhost.add(dropGhostFill, dropGhostOutline);
    scene.add(dropGhost);
    dropGhostRef.current = dropGhost;

    // Legal-target rings for the active board-targeting choice (see asBoardTargetingChoice) — a
    // sibling of dynamicGroup, not a child of it, so rebuildDynamicScene's group.clear() (called on
    // every session change) can't wipe it out from under an in-progress choice; rebuilt by its own
    // effect below instead, keyed on both the scene and the choice's legal-target set.
    const targetHighlightGroup = new THREE.Group();
    scene.add(targetHighlightGroup);
    targetHighlightGroupRef.current = targetHighlightGroup;

    // Arrows from each stack item's source to its target(s) (see the stack-arrow effect). Same reasoning as above: a sibling of dynamicGroup so a
    // board rebuild can't wipe it, rebuilt by its own effect.
    const stackArrowGroup = new THREE.Group();
    scene.add(stackArrowGroup);
    stackArrowGroupRef.current = stackArrowGroup;

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(pixelRatioFor(window.devicePixelRatio, Boolean(perfRef.current?.low)));
    renderer.domElement.tabIndex = 0;
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight("#d8d0b7", 1.8));
    const directional = new THREE.DirectionalLight("#fff4d6", 2.5);
    directional.position.set(3, 8, 4);
    scene.add(directional);

    const table = new THREE.Mesh(
      new THREE.BoxGeometry(TABLE_WIDTH, 0.35, TABLE_DEPTH),
      new THREE.MeshStandardMaterial({ color: "#17301f", roughness: 0.88, metalness: 0.05 })
    );
    table.position.y = -0.22;
    scene.add(table);

    const resize = () => {
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
    };

    const updateCamera = () => {
      const state = cameraState.current;
      const x = state.target.x + Math.sin(state.yaw) * Math.cos(state.pitch) * state.distance;
      const y = state.target.y + Math.sin(-state.pitch) * state.distance + 2;
      const z = state.target.z + Math.cos(state.yaw) * Math.cos(state.pitch) * state.distance;
      camera.position.set(x, y, z);
      camera.lookAt(state.target);
    };

    let lastFrameTime = performance.now();

    const updateKeyboardMovement = (deltaSeconds: number) => {
      const keys = movementKeys.current;
      const forwardInput = Number(keys.forward) - Number(keys.back);
      const rightInput = Number(keys.right) - Number(keys.left);
      if (forwardInput === 0 && rightInput === 0) return;

      const state = cameraState.current;
      const forward = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
      const right = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
      const movement = forward.multiplyScalar(forwardInput).add(right.multiplyScalar(rightInput));
      if (movement.lengthSq() === 0) return;

      movement.normalize().multiplyScalar(7 * deltaSeconds);
      state.target.add(movement);
    };

    // Anchors each agent's hand overlay (a real DOM box, so it can have a real scrollbar) to that
    // agent's name-label position in the 3D scene, re-projected to screen space every frame so it
    // sits next to that player's own board as the camera orbits/pans/zooms — restored after a fully
    // static per-corner layout was tried instead (it stopped the drift but lost the actual
    // board-relative placement, reported live as "the hands should be by each player's board like
    // before"). The heavy smoothing below is specifically to tame the front-row/near-camera parallax
    // that made the original version feel like it was drifting.
    const projected = new THREE.Vector3();
    // Hand panels are a fixed 468px wide (see .agent-hand-anchor in globals.css). Perspective
    // foreshortens seats that sit far from the camera, so two agents' name-label anchors can
    // project close together on screen even though they're nowhere near each other on the table —
    // left uncorrected, their boxes draw on top of each other. Collect every visible anchor first,
    // then push overlapping ones apart left-to-right before writing any position to the DOM.
    const HAND_ANCHOR_MIN_GAP = 468 + 16;
    // Malik (back-right) and Sable (front-right) share the same table x-coordinate (see
    // PLAYER_AREAS), so their raw projected "left" values cross over repeatedly as the camera
    // orbits. Sorting by that raw value every frame let the overlap push-apart above flip which
    // seat it treats as "first", snapping the other one sideways by a full HAND_ANCHOR_MIN_GAP —
    // reported live as "Sable's hand jumping right for no reason" whenever the camera moved.
    // Sorting by each seat's fixed array index instead keeps a stable left-to-right order (Veyra,
    // Malik, Sable) regardless of camera angle, so the push-apart never flip-flops, and lerping
    // toward the target position below (rather than snapping straight to it) smooths out whatever
    // real parallax motion remains.
    const pendingHandAnchors: { el: HTMLElement; seatIndex: number; left: number; top: number }[] = [];
    const handAnchorRenderPositions = new Map<HTMLElement, { left: number; top: number }>();
    const updateAgentHandAnchors = (deltaSeconds: number) => {
      const currentSeats = propsRef.current.session.seats;
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      if (width === 0 || height === 0) return;
      pendingHandAnchors.length = 0;
      currentSeats.forEach((seat, index) => {
        if (seat.kind !== "agent") return;
        const el = agentHandAnchorRefs.current[seat.id];
        if (!el) return;
        const area = PLAYER_AREAS[index] ?? PLAYER_AREAS[0];
        const z = area.rot === 0 ? area.maxZ + 0.35 : area.minZ - 0.35;
        projected.set(area.x, 0.1, z).project(camera);
        if (projected.z > 1) {
          el.style.display = "none";
          return;
        }
        pendingHandAnchors.push({
          el,
          seatIndex: index,
          left: (projected.x * 0.5 + 0.5) * width,
          top: (-projected.y * 0.5 + 0.5) * height
        });
      });
      pendingHandAnchors.sort((a, b) => a.seatIndex - b.seatIndex);
      for (let i = 1; i < pendingHandAnchors.length; i += 1) {
        const minLeft = pendingHandAnchors[i - 1].left + HAND_ANCHOR_MIN_GAP;
        if (pendingHandAnchors[i].left < minLeft) pendingHandAnchors[i].left = minLeft;
      }
      // The push-apart above only ever pushes further RIGHT to resolve an overlap — nothing pulled
      // a box back once that push (or the raw projection itself, for a front-row seat like Sable
      // whose anchor point sits close to the camera and near a screen edge) carried it past the
      // viewport's own right or top edge. `left`/`top` mark the box's bottom-CENTER (see
      // .agent-hand-anchor's translate(-50%, -100%)), so half its 468px width must stay clear of
      // both edges, and its full height must stay clear of the top edge. Reported live as Sable's
      // hand box hanging half off the right side of the screen while Veyra/Malik's stayed in view.
      const HAND_ANCHOR_HALF_WIDTH = 234;
      const HAND_ANCHOR_EDGE_MARGIN = 8;
      const HAND_ANCHOR_MIN_TOP = 150;
      for (const anchor of pendingHandAnchors) {
        anchor.left = Math.min(Math.max(anchor.left, HAND_ANCHOR_HALF_WIDTH + HAND_ANCHOR_EDGE_MARGIN), width - HAND_ANCHOR_HALF_WIDTH - HAND_ANCHOR_EDGE_MARGIN);
        anchor.top = Math.max(anchor.top, HAND_ANCHOR_MIN_TOP);
      }
      // A much lower time-constant than a typical UI lerp (10 was the original value, before this
      // restoration) — front-row seats swing through a wide screen-space arc per degree of camera
      // orbit (basic motion parallax; see the comment above this function), and that raw swing read
      // as "drift"/"jumping" even once the ordering flip-flop was fixed. 3 makes the box glide well
      // behind the target position instead of chasing it exactly, trading a little responsiveness
      // for a lot less perceived jitter.
      const smoothing = 1 - Math.exp(-3 * deltaSeconds);
      pendingHandAnchors.forEach(({ el, left, top }) => {
        el.style.display = "grid";
        const previous = handAnchorRenderPositions.get(el) ?? { left, top };
        const nextLeft = previous.left + (left - previous.left) * smoothing;
        const nextTop = previous.top + (top - previous.top) * smoothing;
        handAnchorRenderPositions.set(el, { left: nextLeft, top: nextTop });
        el.style.left = `${nextLeft}px`;
        el.style.top = `${nextTop}px`;
      });
    };

    // The decision clock: pinned to the waited-for seat's life plate (addLifeTotalPlate sits it at x +-0.38, z +-0.27 of the table centre), pushed outward
    // sideways so it never covers the 2x2 cluster of plates. Positions only; the countdown itself ticks inside the clock component.
    const updateSeatClock = () => {
      const el = seatClockRef.current;
      const clock = propsRef.current.kernelSeatClock;
      if (!el || !clock) return;
      const index = propsRef.current.session.seats.findIndex((seat) => seat.id === clock.seatId);
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      if (index < 0 || width === 0 || height === 0) { el.style.display = "none"; return; }
      const area = PLAYER_AREAS[index] ?? PLAYER_AREAS[0];
      projected.set(area.x > 0 ? 0.38 : -0.38, 0.12, area.z > 0 ? 0.27 : -0.27).project(camera);
      if (projected.z > 1) { el.style.display = "none"; return; }
      el.style.display = "block";
      el.dataset.side = area.x > 0 ? "right" : "left";
      el.style.left = `${Math.min(Math.max((projected.x * 0.5 + 0.5) * width, 90), width - 90)}px`;
      el.style.top = `${Math.min(Math.max((-projected.y * 0.5 + 0.5) * height, 40), height - 40)}px`;
    };

    const animate = () => {
      const now = performance.now();
      const deltaSeconds = Math.min((now - lastFrameTime) / 1000, 0.05);
      if (perfRef.current?.frame(now - lastFrameTime)) { renderer.setPixelRatio(pixelRatioFor(window.devicePixelRatio, perfRef.current.low)); resize(); }
      lastFrameTime = now;
      updateKeyboardMovement(deltaSeconds);
      updateCamera();
      updateAgentHandAnchors(deltaSeconds);
      updateSeatClock();
      renderer.render(scene, camera);
      frameRef.current = requestAnimationFrame(animate);
    };

    const raycastCard = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const mouse = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, camera);
      return raycaster.intersectObjects(cardMeshesRef.current, true)[0];
    };

    const pickCard = (event: PointerEvent) => {
      const hit = raycastCard(event);
      const data = hit?.object.userData as Partial<InteractionUserData> | undefined;

      // While a board-targeting choice is open, every click is consumed by targeting — a legal hit
      // resolves the choice, an illegal one (or empty space) is simply ignored, rather than opening
      // the card inspector underneath. Cancel is a separate explicit button (see the targeting
      // banner in the JSX below), not a click-elsewhere gesture, since the camera pan/orbit already
      // uses empty-space drags.
      const kpick = propsRef.current.kernelPick;
      if (kpick) {
        if (data?.kind === "card" && data.card && kpick.legalCardIds.includes(data.card.id)) kpick.onToggleCard(data.card.id);
        else if (data?.kind === "player" && data.seatId && kpick.legalSeatIds.includes(data.seatId)) kpick.onToggleSeat(data.seatId);
        return;
      }
      const targeting = asBoardTargetingChoice(propsRef.current.ruleChoice);
      if (targeting) {
        if (data?.kind === "card" && data.card) {
          const entry = targeting.cards.find((candidate) => candidate.card.id === data.card!.id);
          if (entry) {
            if (targeting.kind === "choose_creature_on_battlefield") propsRef.current.onChooseBattlefieldCreatureTarget?.(entry.seatId, entry.card.id);
            else if (targeting.kind === "choose_aura_attach_target") propsRef.current.onChooseAuraRetarget?.(entry.seatId, entry.card.id);
            else if (targeting.kind === "choose_equip_target") propsRef.current.onChooseEquipTarget?.(entry.card.id);
            else propsRef.current.onChooseEffectTarget?.({ kind: "card", seatId: entry.seatId, cardId: entry.card.id });
          }
        }
        return;
      }

      if (data?.kind === "card" && data.card) {
        propsRef.current.onInspectCard?.(data.card);
        return;
      }
      if (data?.kind === "zone" && data.seatId && data.zone) {
        setZoneView({ seatId: data.seatId, zone: data.zone });
      }
      // The life plate of a player who has an emblem: show what their emblems do (public information, any seat).
      if (data?.kind === "player" && data.seatId && (propsRef.current.session.seats.find((seat) => seat.id === data.seatId)?.emblems?.length ?? 0) > 0) {
        setEmblemSeatId(data.seatId);
      }
    };

    // Left Alt held + pointer over a battlefield card = the same large preview a hand card gets (hoverPreviewCard); releasing Alt hides it.
    let altHeld = false;
    let altPreviewId: string | undefined;
    const syncAltPreview = () => {
      const hovered = hoveredCardRef.current;
      const card = altHeld ? battlefieldPreviewCard(hovered?.card, hovered?.location) : undefined;
      if (card) {
        altPreviewId = card.id;
        setHoverPreviewCard(card);
      } else if (altPreviewId !== undefined) {
        const gone = altPreviewId;
        altPreviewId = undefined;
        setHoverPreviewCard((current) => (current?.id === gone ? undefined : current));
      }
    };
    const onAltKey = (event: KeyboardEvent, down: boolean) => {
      if (!isLeftAlt(event)) return;
      // Alt alone would otherwise focus the browser menu bar on release; only swallow it while the pointer is on the table.
      if (pointerOnTable) event.preventDefault();
      if (down && event.repeat) return;
      altHeld = down;
      syncAltPreview();
    };
    let pointerOnTable = false;
    const onAltDown = (event: KeyboardEvent) => onAltKey(event, true);
    const onAltUp = (event: KeyboardEvent) => onAltKey(event, false);
    const onAltBlur = () => {
      altHeld = false;
      syncAltPreview();
    };

    const updateHoveredCard = (event: PointerEvent) => {
      const hit = raycastCard(event);
      const data = hit?.object.userData as Partial<InteractionUserData> | undefined;

      const kpick = propsRef.current.kernelPick;
      if (kpick) {
        // Left Alt still enlarges whatever card is under the pointer while picking on the board (the same public cards as without a pick)
        hoveredCardRef.current = data?.kind === "card" && data.card && data.seatId && data.location ? (data as CardUserData) : undefined;
        syncAltPreview();
        const legal = (data?.kind === "card" && !!data.card && kpick.legalCardIds.includes(data.card.id)) || (data?.kind === "player" && !!data.seatId && kpick.legalSeatIds.includes(data.seatId));
        renderer.domElement.style.cursor = legal ? "crosshair" : "not-allowed";
        return;
      }
      const targeting = asBoardTargetingChoice(propsRef.current.ruleChoice);
      if (targeting) {
        hoveredCardRef.current = undefined;
        const isLegalTarget = data?.kind === "card" && data.card && targeting.cards.some((candidate) => candidate.card.id === data.card!.id);
        renderer.domElement.style.cursor = isLegalTarget ? "crosshair" : "not-allowed";
        return;
      }

      hoveredCardRef.current = data?.kind === "card" && data.card && data.seatId && data.location ? (data as CardUserData) : undefined;
      const hovered = hoveredCardRef.current;
      syncAltPreview();
      renderer.domElement.style.cursor = (hovered?.location === "battlefield" || (hovered?.location === "command" && propsRef.current.kernelCommanderCast?.castable)) && hovered.seatId === hostHumanSeat(propsRef.current.session.seats)?.id ? "grab" : hovered || data?.kind === "zone" || (data?.kind === "player" && (propsRef.current.session.seats.find((seat) => seat.id === data.seatId)?.emblems?.length ?? 0) > 0) ? "pointer" : "";
    };

    const getTablePosition = (event: PointerEvent, seatId: string) => {
      const seatIndex = Math.max(0, propsRef.current.session.seats.findIndex((seat) => seat.id === seatId));
      const area = PLAYER_AREAS[seatIndex] ?? PLAYER_AREAS[0];
      const rect = renderer.domElement.getBoundingClientRect();
      const mouse = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, camera);
      const point = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.08), new THREE.Vector3());
      if (!point) return { x: area.x, z: area.z };
      return {
        x: THREE.MathUtils.clamp(point.x, area.minX + 0.45, area.maxX - 0.45),
        z: THREE.MathUtils.clamp(point.z, area.minZ + 0.6, area.maxZ - 0.6)
      };
    };

    const onPointerDown = (event: PointerEvent) => {
      boardInputActive.current = true;
      renderer.domElement.focus();
      pointer.current = { down: true, button: event.button, x: event.clientX, y: event.clientY, moved: false };
      updateHoveredCard(event);
      const hovered = hoveredCardRef.current;
      const humanId = hostHumanSeat(propsRef.current.session.seats)?.id;
      const targeting = asBoardTargetingChoice(propsRef.current.ruleChoice);
      draggedBattlefieldCardRef.current =
        !targeting && !propsRef.current.kernelPick && event.button === 0 && !event.shiftKey && hovered?.location === "battlefield" && hovered.seatId === humanId ? hovered : undefined;
      if (draggedBattlefieldCardRef.current) {
        renderer.domElement.style.cursor = "grabbing";
      }
      // The commander in the command zone is draggable onto the battlefield exactly when the kernel says it can be cast now (timing + cost incl. tax, pool counted)
      const cmdCast = propsRef.current.kernelCommanderCast;
      draggedCommanderRef.current =
        !targeting && !propsRef.current.kernelPick && event.button === 0 && !event.shiftKey && cmdCast?.castable && hovered?.location === "command" && hovered.seatId === humanId && (!cmdCast.cardId || cmdCast.cardId === hovered.card.id) ? hovered : undefined;
      if (draggedCommanderRef.current) renderer.domElement.style.cursor = "grabbing";
      renderer.domElement.setPointerCapture(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      updateHoveredCard(event);
      if (!pointer.current.down) return;
      const dx = event.clientX - pointer.current.x;
      const dy = event.clientY - pointer.current.y;
      pointer.current.x = event.clientX;
      pointer.current.y = event.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 3) pointer.current.moved = true;
      const draggedCard = draggedBattlefieldCardRef.current;
      if (draggedCard) {
        const dragPos = getTablePosition(event, draggedCard.seatId);
        liveDragRef.current = { cardId: draggedCard.card.id, pos: dragPos };
        moveCardObjects(draggedCard.card.id, dragPos);
        // no onMoveBattlefieldCard("drag") call: nothing consumes it (the host controller treats every call as final and re-derives the table, a friend's source would re-render
        // the whole table), the mesh already follows the pointer. Only the drop is reported.
        return;
      }
      const draggedCommander = draggedCommanderRef.current;
      if (draggedCommander) {
        // the same yellow landing preview a dragged hand card shows (permanents only: an instant/sorcery commander resolves straight to the graveyard)
        const ghost = dropGhostRef.current;
        if (ghost && pointer.current.moved && !/instant|sorcery/i.test(draggedCommander.card.typeLine)) {
          const pos = getTablePosition(event, draggedCommander.seatId);
          const seatIndex = Math.max(0, propsRef.current.session.seats.findIndex((seat) => seat.id === draggedCommander.seatId));
          ghost.position.x = pos.x;
          ghost.position.z = pos.z;
          ghost.rotation.z = PLAYER_AREAS[seatIndex]?.rot ?? 0;
          ghost.visible = true;
        }
        return;
      }
      if (pointer.current.button === 2 || event.shiftKey) {
        // Pan relative to the current camera yaw (rotateDelta), not raw world axes, so the drag feels the same at any rotation.
        const pan = rotateDelta(dx, dy, cameraState.current.yaw, 0.025);
        cameraState.current.target.x += pan.x;
        cameraState.current.target.z += pan.z;
      } else {
        cameraState.current.yaw -= dx * 0.006;
        cameraState.current.pitch = THREE.MathUtils.clamp(cameraState.current.pitch - dy * 0.004, -1.25, -0.25);
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const draggedCommander = draggedCommanderRef.current;
      if (draggedCommander) {
        draggedCommanderRef.current = undefined;
        if (dropGhostRef.current) dropGhostRef.current.visible = false;
        pointer.current.down = false;
        if (pointer.current.moved) {
          // dropped on the battlefield: cast it, and it enters where the ghost showed. Dropped on a zone strip (graveyard / exile / library / command): nothing happens.
          const pos = getTablePosition(event, draggedCommander.seatId);
          if (!tableZoneAtPosition(propsRef.current.session, draggedCommander.seatId, pos)) propsRef.current.onCastCommander?.(draggedCommander.seatId, pos);
          updateHoveredCard(event);
          return;
        }
        pickCard(event); // a plain click still opens the inspector (with its Cast Commander button)
        return;
      }
      const draggedCard = draggedBattlefieldCardRef.current;
      // A pointerdown on one of the human's own battlefield cards always arms drag-to-reposition
      // (see onPointerDown), even for what's really just a click with no intent to move anything —
      // real mice rarely report zero movement between down and up. Gate on pointer.current.moved so
      // a plain click still opens the inspector (attack targets, tap abilities, equip, ...) instead
      // of being swallowed as a no-op reposition every time.
      if (draggedCard && pointer.current.moved) {
        const dropPos = getTablePosition(event, draggedCard.seatId);
        moveCardObjects(draggedCard.card.id, dropPos);
        propsRef.current.onMoveBattlefieldCard?.(draggedCard.seatId, draggedCard.card.id, dropPos, "drop");
        liveDragRef.current = undefined; // the drop's state update renders after this handler: its position is now part of the key (one rebuild)
        draggedBattlefieldCardRef.current = undefined;
        updateHoveredCard(event);
      } else {
        liveDragRef.current = undefined;
        draggedBattlefieldCardRef.current = undefined;
        if (!pointer.current.moved) pickCard(event);
      }
      pointer.current.down = false;
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      cameraState.current.distance = THREE.MathUtils.clamp(cameraState.current.distance + event.deltaY * 0.015, 2.5, 50);
    };

    const onContextMenu = (event: MouseEvent) => event.preventDefault();

    const clearMovementKeys = () => {
      movementKeys.current = { forward: false, left: false, back: false, right: false };
    };

    const onPointerEnter = () => {
      boardInputActive.current = true;
      pointerOnTable = true;
    };

    const onPointerLeave = () => {
      pointerOnTable = false;
      hoveredCardRef.current = undefined;
      syncAltPreview();
      draggedBattlefieldCardRef.current = undefined;
      draggedCommanderRef.current = undefined;
      if (dropGhostRef.current) dropGhostRef.current.visible = false;
      renderer.domElement.style.cursor = "";
      boardInputActive.current = document.activeElement === renderer.domElement;
      if (!boardInputActive.current) clearMovementKeys();
    };

    const onCanvasBlur = () => {
      boardInputActive.current = false;
      clearMovementKeys();
    };

    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName);
    };

    const setMovementKey = (event: KeyboardEvent, active: boolean) => {
      if (!boardInputActive.current && document.activeElement !== renderer.domElement) return;
      if (isEditableTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === "t" && active) {
        const hovered = hoveredCardRef.current;
        if (!hovered || (propsRef.current.kernelPick && !propsRef.current.kernelPick.allowTapKey)) return;
        propsRef.current.onToggleTapCard?.(hovered.seatId, hovered.card.id, hovered.location);
      } else if (key === "w") movementKeys.current.forward = active;
      else if (key === "a") movementKeys.current.left = active;
      else if (key === "s") movementKeys.current.back = active;
      else if (key === "d") movementKeys.current.right = active;
      else return;
      event.preventDefault();
    };

    const onKeyDown = (event: KeyboardEvent) => setMovementKey(event, true);
    const onKeyUp = (event: KeyboardEvent) => setMovementKey(event, false);
    const onBlur = () => {
      boardInputActive.current = false;
      clearMovementKeys();
    };

    resize();
    animate();
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerenter", onPointerEnter);
    renderer.domElement.addEventListener("pointerleave", onPointerLeave);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("blur", onCanvasBlur);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    renderer.domElement.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onAltDown);
    window.addEventListener("keyup", onAltUp);
    window.addEventListener("blur", onAltBlur);

    return () => {
      window.removeEventListener("keydown", onAltDown);
      window.removeEventListener("keyup", onAltUp);
      window.removeEventListener("blur", onAltBlur);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerenter", onPointerEnter);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("blur", onCanvasBlur);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("contextmenu", onContextMenu);
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      mount.removeChild(renderer.domElement);
      renderer.dispose();
      // dispose() only frees the renderer's own caches/programs — it does NOT release the underlying
      // WebGL context itself, which otherwise lingers until garbage collection actually reclaims it.
      // React StrictMode's deliberate dev-mode double mount/unmount (and any remount from HMR or
      // switching views) creates a new context on every mount while old ones are still pending GC,
      // and browsers cap the number of live WebGL contexts (Chrome/ANGLE ~16) — exceeding it throws
      // "WebGL creation failed ... FEATURE_FAILURE_WEBGL_EXHAUSTED_DRIVERS". forceContextLoss()
      // (WEBGL_lose_context under the hood) makes the browser reclaim this context immediately
      // instead of waiting on GC, so remounting repeatedly can't exhaust the context budget.
      renderer.forceContextLoss();
    };
  }, []);

  useEffect(() => {
    const probeOn = latencyProbe.enabled;
    const t0 = probeOn ? latencyProbe.stamp() : 0;
    rebuildDynamicScene(dynamicGroupRef.current, propsRef.current.session, propsRef.current.selectedCardId, cardMeshesRef, showCommanderDamage);
    const live = liveDragRef.current;
    if (live) moveCardObjects(live.cardId, live.pos); // a rebuild during a drag (someone else's change) must not snap the dragged card back
    if (probeOn) latencyProbe.sceneRebuilt(latencyProbe.stamp() - t0);
  }, [tableRenderKey, showCommanderDamage]);

  // Legal-target ring meshes for the active board-targeting choice — runs after the scene rebuild
  // effect above (React fires same-commit effects in declaration order) so cardMeshesRef already
  // reflects the current session by the time this reads it. Kept as its own effect, and the group
  // itself kept outside dynamicGroup (see its creation in the mount effect), so opening/closing a
  // targeting choice doesn't force a full board rebuild.
  useEffect(() => {
    const group = targetHighlightGroupRef.current;
    if (!group) return;
    while (group.children.length > 0) group.remove(group.children[0]);
    const kpick = props.kernelPick;
    if (kpick) {
      // Kernel pick: gold ring = can be picked, green filled ring = picked; players get a larger ring around their life plate.
      const legal = new Set(kpick.legalCardIds);
      const chosen = new Set(kpick.selectedCardIds);
      const legalSeats = new Set(kpick.legalSeatIds);
      const chosenSeats = new Set(kpick.selectedSeatIds);
      for (const mesh of cardMeshesRef.current) {
        const data = mesh.userData as Partial<InteractionUserData>;
        const isCard = data.kind === "card" && !!data.card && legal.has(data.card.id);
        const isSeat = data.kind === "player" && !!data.seatId && legalSeats.has(data.seatId);
        if (!isCard && !isSeat) continue;
        const picked = isCard ? chosen.has((data as CardUserData).card.id) : chosenSeats.has((data as PlayerUserData).seatId);
        const big = isSeat ? 0.55 : 0;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.42 + big, 0.5 + big + (picked ? 0.08 : 0), 32),
          new THREE.MeshBasicMaterial({ color: picked ? "#5fd08a" : "#f4c95d", transparent: true, opacity: picked ? 1 : 0.9, side: THREE.DoubleSide, depthWrite: false })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.copy((mesh as THREE.Mesh).position);
        ring.position.y = Math.max(ring.position.y, 0.08) + 0.02;
        group.add(ring);
      }
      return;
    }
    if (!boardTargetingChoice) return;
    const legalCardIds = new Set(boardTargetingChoice.cards.map((entry) => entry.card.id));
    for (const mesh of cardMeshesRef.current) {
      const data = mesh.userData as Partial<InteractionUserData>;
      if (data.kind !== "card" || !data.card || !legalCardIds.has(data.card.id)) continue;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.5, 32),
        new THREE.MeshBasicMaterial({ color: "#f4c95d", transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy((mesh as THREE.Mesh).position);
      ring.position.y = Math.max(ring.position.y, 0.08) + 0.02;
      group.add(ring);
    }
  }, [tableRenderKey, boardTargetingKey, kernelPickKey]);

  // Stack arrows: for each stack item (top four) that has recorded targets, one arrow per target from the item's source to the target on the
  // board. A spell's source is its caster's life plate; an ability's is the permanent it came from. One target = one arrow, "X targets" = X
  // arrows from the same source. The top of the stack is gold, the items below it blue. Targets with no mesh on the board (a graveyard
  // card) are skipped.
  const stackArrowSpecs = useMemo(() => {
    const items = displayedAction && !stackTopFirst.some((item) => item.id === displayedAction.id) ? [displayedAction, ...stackTopFirst] : stackTopFirst;
    return items.slice(0, 4).flatMap((view, index) => {
      if (view.type === "phase" || !view.description || view.description.targets.length === 0) return [];
      return [
        {
          id: view.id,
          top: index === 0,
          fromCardId: view.type === "trigger" ? view.sourceCard?.id : undefined,
          fromSeatId: view.description.controllerSeatId,
          targets: view.description.targets.map((target) => ({ cardId: target.kind === "card" ? target.cardId : undefined, seatId: target.seatId }))
        }
      ];
    });
  }, [displayedAction, stackTopFirst]);
  const stackArrowKey = JSON.stringify(stackArrowSpecs);
  useEffect(() => {
    const group = stackArrowGroupRef.current;
    if (!group) return;
    disposeSceneChildren(group);
    group.clear();
    const findCardMesh = (cardId: string) =>
      cardMeshesRef.current.find((mesh) => {
        const data = mesh.userData as Partial<InteractionUserData>;
        return data.kind === "card" && (data.card?.id === cardId || Boolean(data.card?.stackIds?.includes(cardId)));
      });
    const findPlayerMesh = (seatId: string) =>
      cardMeshesRef.current.find((mesh) => {
        const data = mesh.userData as Partial<InteractionUserData>;
        return data.kind === "player" && data.seatId === seatId;
      });
    for (const spec of stackArrowSpecs) {
      const from = (spec.fromCardId ? findCardMesh(spec.fromCardId) : undefined) ?? findPlayerMesh(spec.fromSeatId);
      if (!from) continue;
      for (const target of spec.targets) {
        const to = target.cardId ? findCardMesh(target.cardId) : findPlayerMesh(target.seatId);
        if (!to || to === from) continue;
        const arrow = makeStackArrow(from.position, to.position, spec.top ? "#f4c95d" : "#8ab4f8");
        if (arrow) group.add(arrow);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableRenderKey, stackArrowKey]);

  const activeName = useMemo(
    () => props.session.seats.find((seat) => seat.id === props.session.activePlayerId)?.name ?? "Active player",
    [props.session]
  );

  function onCardDragStart(event: DragEvent<HTMLElement>, card: VisibleCard, zone: DraggedZone) {
    if (props.gameStage !== "playing") {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", card.id);
    event.dataTransfer.setData("application/x-mtg-card", JSON.stringify({ cardId: card.id, zone }));
    setDraggingHandCardId(card.id);
    setDraggingZone(zone);
    draggedHandCardRef.current = zone === "hand" ? card : undefined;
    if (zone === "hand") props.onSelectHandCard?.(card);
  }

  function beginActivityDrag(event: ReactPointerEvent<HTMLElement>) {
    const panel = event.currentTarget.closest<HTMLElement>(".activity-panel");
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    setActivityDragOffset({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveActivityPanel(event: ReactPointerEvent<HTMLElement>) {
    if (!activityDragOffset) return;
    const width = 360;
    const height = 260;
    setActivityPosition({
      x: Math.max(8, Math.min(window.innerWidth - width - 8, event.clientX - activityDragOffset.x)),
      y: Math.max(8, Math.min(window.innerHeight - height - 8, event.clientY - activityDragOffset.y))
    });
  }

  function endActivityDrag(event: ReactPointerEvent<HTMLElement>) {
    if (!activityDragOffset) return;
    setActivityDragOffset(undefined);
    event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function beginActionLogDrag(event: ReactPointerEvent<HTMLElement>) {
    const panel = event.currentTarget.closest<HTMLElement>(".activity-panel");
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    setActionLogDragOffset({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveActionLogPanel(event: ReactPointerEvent<HTMLElement>) {
    if (!actionLogDragOffset) return;
    const width = 360;
    const height = 260;
    setActionLogPosition({
      x: Math.max(8, Math.min(window.innerWidth - width - 8, event.clientX - actionLogDragOffset.x)),
      y: Math.max(8, Math.min(window.innerHeight - height - 8, event.clientY - actionLogDragOffset.y))
    });
  }

  function endActionLogDrag(event: ReactPointerEvent<HTMLElement>) {
    if (!actionLogDragOffset) return;
    setActionLogDragOffset(undefined);
    event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function onCardDragEnd() {
    setDraggingHandCardId(undefined);
    setDraggingZone(undefined);
    draggedHandCardRef.current = undefined;
    hideDropGhost();
  }

  function hideDropGhost() {
    if (dropGhostRef.current) dropGhostRef.current.visible = false;
  }

  function onBoardDragOver(event: DragEvent<HTMLDivElement>) {
    if (props.gameStage !== "playing") return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";

    const draggedCard = draggedHandCardRef.current;
    const ghost = dropGhostRef.current;
    // Only permanents (and lands, which aren't "spells" but land on the battlefield the same way)
    // have a landing spot worth previewing — instants/sorceries resolve straight to the graveyard.
    if (!draggedCard || !ghost || draggedCard.typeLine.includes("Instant") || draggedCard.typeLine.includes("Sorcery")) {
      hideDropGhost();
      return;
    }
    const position = getClampedDropPosition(event);
    const humanIndex = Math.max(0, props.session.seats.findIndex((seat) => seat.id === human.id));
    const rot = PLAYER_AREAS[humanIndex]?.rot ?? 0;
    ghost.position.x = position.x;
    ghost.position.z = position.z;
    ghost.rotation.z = rot;
    ghost.visible = true;
  }

  function onBoardDragLeave() {
    hideDropGhost();
  }

  function getClampedDropPosition(event: DragEvent<HTMLDivElement>) {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    const humanIndex = Math.max(0, props.session.seats.findIndex((seat) => seat.id === human.id));
    const area = PLAYER_AREAS[humanIndex] ?? PLAYER_AREAS[0];
    if (!renderer || !camera) return { x: area.x, z: area.z };

    const rect = renderer.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(mouse, camera);
    const point = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.08), new THREE.Vector3());
    if (!point) return { x: area.x, z: area.z };

    const clamp = (x: number, z: number) => ({
      x: THREE.MathUtils.clamp(x, area.minX + 0.45, area.maxX - 0.45),
      z: THREE.MathUtils.clamp(z, area.minZ + 0.6, area.maxZ - 0.6)
    });
    let spot = clamp(point.x, point.z);
    // Without the manual test tools a drop on the graveyard / exile pile has no meaning (it used to be silently ignored): the card lands just beside the pile instead,
    // and the yellow landing preview shows that real spot.
    if (!testTools) {
      for (const zone of ["graveyard", "exile"] as TableZone[]) {
        const pile = zonePilePosition(area, zone);
        const dx = spot.x - pile.x;
        const dz = spot.z - pile.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist > 1.0) continue;
        const ux = dist > 0.001 ? dx / dist : 1;
        const uz = dist > 0.001 ? dz / dist : 0;
        spot = clamp(pile.x + ux * 1.05, pile.z + uz * 1.05);
      }
    }
    return spot;
  }

  function onBoardDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const { cardId, zone } = getDraggedCard(event);
    setDraggingHandCardId(undefined);
    setDraggingZone(undefined);
    draggedHandCardRef.current = undefined;
    hideDropGhost();
    if (!cardId || props.gameStage !== "playing" || zone !== "hand") {
      if (cardId) props.onDropIgnored?.("Drop ignored: only a card from your hand can be dropped on the battlefield to play it.");
      return;
    }
    const position = getClampedDropPosition(event);
    const tableZone = tableZoneAtPosition(props.session, human.id, position);
    if (tableZone === "graveyard") {
      if (testTools) props.onMoveCardToGraveyard?.(human.id, cardId);
      else props.onDropIgnored?.("Drop ignored: that spot is your graveyard pile. Drop the card on an empty part of your battlefield to play it.");
      return;
    }
    if (tableZone === "exile") {
      if (testTools) props.onMoveCardToExile?.(human.id, cardId);
      else props.onDropIgnored?.("Drop ignored: that spot is your exile pile. Drop the card on an empty part of your battlefield to play it.");
      return;
    }
    props.onPlayCard?.(human.id, cardId, position);
  }

  function onHandDragOver(event: DragEvent<HTMLDivElement>) {
    if (props.gameStage !== "playing") return;
    const { zone } = getDraggedCard(event);
    if (zone !== "graveyard") return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }

  function onHandDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const { cardId, zone } = getDraggedCard(event);
    setDraggingHandCardId(undefined);
    setDraggingZone(undefined);
    if (!cardId || zone !== "graveyard" || !testTools) return;
    props.onMoveCardToHand?.(human.id, cardId);
  }

  const inspectedOwner = props.inspectedCard ? findCardOwner(props.session, props.inspectedCard.id) : undefined;
  // The inspector offers the table owner's actions (move/activate/cast ...) only to a viewer who may act; a spectator or not-yet-acting friend just reads the card.
  const inspectedActionOwner = props.spectator || props.guestReadOnly ? undefined : inspectedOwner;
  // The same owner, but only when the manual test tools (move a card to another zone, edit counters) are switched on.
  const testToolOwner = testTools ? inspectedActionOwner : undefined;

  // Minimize for the choice boxes. Every decision box shares the same full-viewport backdrop that blocks the board, so instead of editing
  // each one, the boxes are wrapped in two "choice layers" that are simply hidden (kept mounted, so picks made so far survive) while
  // minimized, and one button below minimizes/resumes. Board-click banners (no backdrop) don't need it.
  const modalChoiceOpen = Boolean(props.manaChoice || props.myriadTapChoice || props.libraryLook || (props.ruleChoice && !boardTargetingChoice));
  const choiceMinimized = Boolean(props.choiceMinimized) && modalChoiceOpen;
  const ruleChoiceText = props.ruleChoice as { sourceCardName?: string; prompt?: string } | undefined;
  const choiceLabel = ruleChoiceText?.prompt ?? ruleChoiceText?.sourceCardName ?? (props.manaChoice ? "Mana choice" : props.libraryLook ? "Library look" : "Choice");
  const setChoiceMinimized = props.onSetChoiceMinimized;
  useEffect(() => {
    if (!modalChoiceOpen || !setChoiceMinimized) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.repeat) return;
      // Esc belongs to the card inspector / zone viewer when one of them is open on top.
      if (props.inspectedCard || zoneView) return;
      setChoiceMinimized(!choiceMinimized);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalChoiceOpen, choiceMinimized, setChoiceMinimized, props.inspectedCard, zoneView]);
  // A click on the dark backdrop itself minimizes instead of reaching the box's own handler, which for several boxes (miracle, optional
  // trigger, commander zone, cancel-style pickers) would decline or cancel the decision by accident.
  const choiceLayerProps = {
    className: choiceMinimized ? "choice-layer is-minimized" : "choice-layer",
    onClickCapture: (event: React.MouseEvent<HTMLElement>) => {
      const target = event.target as HTMLElement;
      if (target.classList?.contains("card-inspector-backdrop") && setChoiceMinimized) {
        event.stopPropagation();
        setChoiceMinimized(true);
      }
    }
  };

  return (
    <section className={`three-game-shell${hudHidden ? " is-hud-hidden" : ""}`}>
      <div
        className={`three-board ${draggingHandCardId ? "is-drop-target" : ""}`}
        ref={mountRef}
        onDragOver={onBoardDragOver}
        onDragLeave={onBoardDragLeave}
        onDrop={onBoardDrop}
      />
      {phaseNotice ? (
        <div className="phase-popup" role="status" aria-live="polite">
          <span>Phase</span>
          <strong>{phaseNotice.message}</strong>
        </div>
      ) : null}
      {incomingAttack ? <IncomingAttackBanner view={incomingAttack} /> : null}
      {props.kernelSeatClock ? <div className="seat-clock-anchor" ref={seatClockRef}>{props.kernelSeatClock.node}</div> : null}
      <div className="three-hud top-left">
        {/* session.turn increments once per individual player's turn (a 4-player round spans
            turns 1-4), not once per round — divide it back down to the round number players
            actually mean by "turn N". */}
        <TurnIndicator
          seats={props.session.seats}
          humanSeatId={human.id}
          activeSeatId={props.session.activePlayerId}
          prioritySeatId={props.prioritySeatId}
          phase={props.kernelStepId ?? props.session.phase}
          turnNumber={displayTurnNumber(props.session.turn, props.session.seats.length)}
          globalTurn={props.kernelTurnNumber}
          stackSize={(props.pendingAction && props.pendingAction.type !== "phase" ? 1 : 0) + (props.stackActions?.length ?? 0)}
          pendingDecisionSeatId={props.kernelWaiting?.seatId}
          pendingKind={props.kernelWaiting?.kind}
          gameOver={props.session.status === "complete"}
          explainLine={props.kernelPriorityExplain ? explainLine(props.kernelPriorityExplain) : undefined}
          forwardLabel={forward?.label}
        />
        {props.kernelHudExtras}
      </div>
      <div className="three-hud top-right">
        <button
          type="button"
          className="hud-master-toggle"
          onClick={toggleHudHidden}
          aria-pressed={hudHidden}
          title="Hide or show this button menu (H). Open panels stay where they are."
        >
          {hudHidden ? "Show Menu" : "Hide Menu"}
        </button>
        {props.guestActing ? null : <button type="button" onClick={() => setActivityOpen((current) => !current)}>Agent Activity</button>}
        <button type="button" onClick={() => setActionLogOpen((current) => !current)}>Action Log</button>
        <button type="button" onClick={() => setPriorityStopsOpen(true)}>Stops</button>
        <button
          type="button"
          className={perfPref !== "auto" ? "is-active" : undefined}
          onClick={() => { const next = nextPerfPref(perfPref); writePerfPref(next); perfRef.current?.setPref(next); setPerfPref(next); rendererRef.current?.setPixelRatio(pixelRatioFor(window.devicePixelRatio, Boolean(perfRef.current?.low))); }}
          title="Performance mode lowers the 3D resolution on slow machines. Auto switches it on when the table runs below ~25 fps."
        >
          Performance: {perfPref === "auto" ? "Auto" : perfPref === "on" ? "On" : "Off"}
        </button>
        <button
          type="button"
          className={showCommanderDamage ? "is-active" : undefined}
          onClick={() => setShowCommanderDamage((current) => !current)}
          aria-pressed={showCommanderDamage}
        >
          {showCommanderDamage ? "Show Life Totals" : "Show Commander Damage"}
        </button>
        <button
          type="button"
          className={showAgentHands ? "is-active" : undefined}
          onClick={() => setShowAgentHands((current) => !current)}
          aria-pressed={showAgentHands}
        >
          {showAgentHands ? "Hide Agent Hands" : "Show Agent Hands"}
        </button>
      </div>
      {showAgentHands && agentSeats.map((seat) => (
        <div
          className="agent-hand-anchor"
          key={seat.id}
          ref={(el) => {
            agentHandAnchorRefs.current[seat.id] = el;
          }}
          aria-label={`${seat.name}'s hand (observer view)`}
        >
          <header>
            <strong>{seat.name}</strong>
            <span>{seat.board.hand.length} cards</span>
          </header>
          <div className="agent-hand-row">
            {seat.board.hand.length === 0 ? (
              <p className="agent-hand-empty">Empty hand</p>
            ) : (
              seat.board.hand.map((card) => (
                <article
                  className="agent-hand-card"
                  key={card.id}
                  title={`${card.name}\n${card.typeLine}\n${card.oracleText}`}
                  onClick={() => props.onInspectCard?.(card)}
                  onMouseEnter={() => setHoverPreviewCard(card)}
                  onMouseLeave={() => setHoverPreviewCard((current) => (current?.id === card.id ? undefined : current))}
                >
                  {card.imageUris?.normal ? <img src={card.imageUris.normal} alt="" draggable={false} /> : <FallbackHandCard card={card} />}
                </article>
              ))
            )}
          </div>
        </div>
      ))}
      <div className="three-hud agent-thinking-strip" aria-label="Agent thinking indicators">
        {agentSeats.map((seat) => {
          const thinking = Boolean(props.agentThinking?.[seat.id]);
          const reasoning = props.agentReasoning?.[seat.id];
          const stateClass = thinking ? "is-thinking" : reasoning ? "is-ready" : "is-empty";
          return (
            <button
              key={seat.id}
              type="button"
              className={`agent-thinking-badge ${stateClass}`}
              onClick={() => setReasoningSeatId(seat.id)}
              aria-label={`${seat.name} thinking indicator${thinking ? " (deciding)" : ""}`}
            >
              <span className="agent-thinking-icon" aria-hidden="true">🧠</span>
              <span className="agent-thinking-name">{seat.name}</span>
            </button>
          );
        })}
      </div>
      {activityOpen ? (
        <aside className={`activity-panel${activityCollapsed ? " is-collapsed" : ""}`} style={{ left: activityPosition.x, top: activityPosition.y }}>
          <header
            onPointerDown={beginActivityDrag}
            onPointerMove={moveActivityPanel}
            onPointerUp={endActivityDrag}
            onPointerCancel={endActivityDrag}
          >
            <span className="activity-panel-title">
              <strong>Agent Activity</strong>
              <small>Newest first</small>
            </span>
            <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => setActivityCollapsed((current) => !current)} aria-label={activityCollapsed ? "Expand panel" : "Collapse panel"}>{activityCollapsed ? "+" : "–"}</button>
            <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => setActivityOpen(false)}>x</button>
          </header>
          <div className="activity-feed">
            {recentEvents.map((event) => (
              <p key={event.id}>{event.message}</p>
            ))}
          </div>
        </aside>
      ) : null}
      {actionLogOpen ? (
        <aside className={`activity-panel${actionLogCollapsed ? " is-collapsed" : ""}`} style={{ left: actionLogPosition.x, top: actionLogPosition.y }}>
          <header
            onPointerDown={beginActionLogDrag}
            onPointerMove={moveActionLogPanel}
            onPointerUp={endActionLogDrag}
            onPointerCancel={endActionLogDrag}
          >
            <span className="activity-panel-title">
              <strong>Action Log</strong>
              <small>Newest first</small>
            </span>
            <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => setActionLogCollapsed((current) => !current)} aria-label={actionLogCollapsed ? "Expand panel" : "Collapse panel"}>{actionLogCollapsed ? "+" : "–"}</button>
            <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => setActionLogOpen(false)}>x</button>
          </header>
          {/* Newest first, matching session.events' own order (every addEvent call prepends) and
              Agent Activity's feed above — a reader watching live wants the newest line at the top
              without having to scroll down to it. This label exists because that ordering reads as
              a plausible-but-wrong chronology otherwise: e.g. a spell's "resolves" line sits above
              its own "casts ..." line, which looks like the permanent resolved before it was even
              cast unless the reader knows to read bottom-up. Reported live as exactly that
              confusion, over a real (and correctly ordered) cast-then-resolve sequence. */}
          <div className="activity-feed">
            {actionLogEvents.length === 0 ? (
              <p>No actions yet this game.</p>
            ) : (
              actionLogEvents.map((event) => <p key={event.id} className={event.detail === "Unresolved" || event.message.startsWith("Couldn't resolve") ? "log-unresolved" : event.detail === "Rules" ? "log-refused" : undefined}>{props.hoverLogCards ? <KernelLogLine message={event.message} session={props.session} /> : event.message}</p>)
            )}
          </div>
        </aside>
      ) : null}
      <div className="three-hud bottom-left">
        {props.spectator || (props.guestReadOnly && props.gameStage === "playing") ? (
          <div className="hud-actions">
            <div className="mana-pool" aria-label="Floating mana">
              {(["W", "U", "B", "R", "G", "C"] as ManaColor[]).map((color) => (
                <span className={`mana-symbol mana-${color.toLowerCase()} ${(props.manaPool?.[color] ?? 0) > 0 ? "has-mana" : "is-empty"}`} key={color}>
                  {color} {props.manaPool?.[color] ?? 0}
                </span>
              ))}
            </div>
            <strong>{human.life} life</strong>
          </div>
        ) : props.gameStage === "mulligan" ? (
          <div className="hud-actions">
            <strong>{human.board.hand.length} cards</strong>
            {props.mulliganKept ? (
              <small>Hand kept.</small>
            ) : (
              <>
                <small>
                  {mulliganRequired > 0
                    ? `Choose ${mulliganRequired} card${mulliganRequired === 1 ? "" : "s"} to shuffle into your library. Selected ${mulliganSelectedCount}/${mulliganRequired}.`
                    : "You may keep 7. First mulligan is free."}
                </small>
                <button type="button" disabled={mulliganSelectedCount !== mulliganRequired} onClick={props.onKeepHand}>Keep</button>
                <button type="button" onClick={props.onMulligan}>Mulligan</button>
              </>
            )}
            {props.mulliganWaitingFor && props.mulliganWaitingFor.length > 0 ? <small className="mulligan-waiting">Waiting for {props.mulliganWaitingFor.join(", ")} to decide</small> : null}
          </div>
        ) : (
          <div className="hud-actions">
            <div className="mana-pool" aria-label="Floating mana">
              {(["W", "U", "B", "R", "G", "C"] as ManaColor[]).map((color) => (
                <span className={`mana-symbol mana-${color.toLowerCase()} ${(props.manaPool?.[color] ?? 0) > 0 ? "has-mana" : "is-empty"}`} key={color}>
                  {color} {props.manaPool?.[color] ?? 0}
                </span>
              ))}
            </div>
            {testTools ? (
              <>
                <button type="button" onClick={() => props.onDrawCard?.(human.id)}>Draw</button>
                <button type="button" onClick={() => props.onShuffleLibrary?.(human.id)}>Shuffle</button>
                <button type="button" onClick={props.onOpenLibrarySearch}>Search Library</button>
              </>
            ) : null}
            <div className="life-adjuster" aria-label="Life total controls">
              {testTools ? <button type="button" onClick={() => props.onChangeLife?.(human.id, -1)}>-</button> : null}
              <strong>{human.life}</strong>
              {testTools ? <button type="button" onClick={() => props.onChangeLife?.(human.id, 1)}>+</button> : null}
            </div>
            {props.selectedCardFaceOptions && props.selectedCardFaceOptions.length > 0 ? (
              props.selectedCardFaceOptions.map((option) => (
                <button
                  key={option.faceIndex}
                  type="button"
                  disabled={!option.payable}
                  onClick={() => props.selectedCardId && props.onPlayCardFace?.(human.id, props.selectedCardId, option.faceIndex)}
                >
                  {option.label}
                </button>
              ))
            ) : (
              <button type="button" disabled={!props.selectedCardId} onClick={() => props.selectedCardId && props.onPlayCard?.(human.id, props.selectedCardId)}>
                Play Selected
              </button>
            )}
            {(() => {
              // Thundermane Dragon: the top card of the library can be cast while a permanent allows it.
              const top = (human.library ?? [])[0];
              const model = libraryTopModel(top, human.board.battlefield, props.kernelCastableIds);
              return top && model.visible ? (
                <LibraryTopControl card={top} castable={model.castable} hover={cardHoverHandlers(top)} onCast={() => props.onPlayCard?.(human.id, top.id, undefined, "library")} onInspect={props.onInspectCard ? () => props.onInspectCard?.(top) : undefined} />
              ) : null;
            })()}
            {props.selectedCardId && parseCycling(human.board.hand.find((card) => card.id === props.selectedCardId)?.oracleText ?? "") ? (
              <button type="button" onClick={() => props.selectedCardId && props.onCycleCard?.(human.id, props.selectedCardId)}>
                Cycle Selected
              </button>
            ) : null}
            <button
              type="button"
              className={props.priorityStopSettings?.fullControl ? "is-active" : undefined}
              aria-pressed={props.priorityStopSettings?.fullControl}
              title="Full Control: every priority window opens, nothing is skipped for you (also cancels a yield)."
              onClick={props.onToggleFullControl}
            >
              Full Control
            </button>
            <button
              type="button"
              className={props.holdPriorityOnce ? "is-active" : undefined}
              aria-pressed={props.holdPriorityOnce}
              disabled={props.holdPriorityOnce}
              title="Stop Next: you are asked at the very next priority window."
              onClick={props.onStopNext}
            >
              Stop Next
            </button>
            {props.onToggleYield ? (
              <button
                type="button"
                className={props.yielding ? "is-active" : undefined}
                aria-pressed={Boolean(props.yielding)}
                title="Yield until end of turn (Shift+Space): you are not asked to pass priority again this turn, unless an opponent targets you or attacks you. Click again to cancel."
                onClick={props.onToggleYield}
              >
                Yield to End of Turn{props.yielding ? <span style={{ marginLeft: 6, padding: "0 6px", borderRadius: 8, background: "rgba(255,255,255,0.22)", fontSize: "0.8em" }}>Yielding</span> : null}
              </button>
            ) : null}
            {props.kernelTurnNumber !== undefined ? (
              <>
                {/* kernel mode: three separate controls. Pass priority (Space, the dock) passes once; "Pass to next step" passes once and opens the very next window;
                    "End turn" hurries through the rest of YOUR turn. They stay usable at the empty-stack window the kernel opens at a stop. */}
                {/* the label comes from forwardButton (same as the dock): with an empty stack it names the destination; with a non-empty stack this is "pass once, stop next" */}
                <ForwardStepButton forward={forward} onStep={props.onAdvanceTurn} onEndTurn={props.onEndTurn}
                  passTitle="Pass priority once and stop at the very next window (the next step, or the next player's window). While you declare attackers it sends the attackers picked so far (none = no attack) and goes on to the next step."
                  disabled={!(humanHasPriority || (props.kernelWaiting?.kind === "attackers" && props.kernelWaiting.seatId === human.id)) || (Boolean(props.pendingAction) && props.pendingAction?.type !== "phase")} />
                {forward?.mode === "endTurn" ? null : <button type="button" title="Hurry to the end of your turn (stops at a question or a declaration; opponents' windows follow the usual stops)." disabled={!humanIsActive || (Boolean(props.pendingAction) && props.pendingAction?.type !== "phase")} onClick={props.onEndTurn}>End turn</button>}
              </>
            ) : (
              <>
                <button type="button" disabled={Boolean(props.pendingAction) || !humanIsActive} onClick={props.onAdvanceTurn}>
                  {humanIsActive && !props.pendingAction ? "Continue" : "Advance Phase"}
                </button>
                <button type="button" disabled={Boolean(props.pendingAction) || !humanIsActive} onClick={props.onEndTurn}>End Turn</button>
              </>
            )}
          </div>
        )}
      </div>
      <StackDock
        items={displayedAction && !stackTopFirst.some((item) => item.id === displayedAction.id) ? [displayedAction, ...stackTopFirst] : stackTopFirst}
        feed={props.stackFeed ?? []}
        events={props.session.events}
        seats={props.session.seats}
        requiredPasses={props.requiredPasses ?? []}
        passedSeatIds={props.priorityPasses ?? []}
        prioritySeatId={props.prioritySeatId}
        humanSeatId={human?.id}
        humanHasPriority={humanHasPriority}
        prompts={props.stackPrompts ?? {}}
        live={Boolean(props.pendingAction)}
        pendingType={props.pendingAction?.type}
        canRespondSelected={Boolean(props.selectedCardCanRespond)}
        onPass={props.onPassPriority}
        passLabel={props.kernelTurnNumber !== undefined ? "Pass priority (Space)" : undefined}
        forward={forward}
        onForward={runForward}
        spaceHint={spaceHint}
        explain={props.kernelPriorityExplain}
        onRespond={props.onRespond}
        onRespondSelected={props.onRespondWithSelectedCard}
        onResolveTrigger={props.onResolvePendingTrigger}
        onSetBatchMarker={props.onSetBatchMarker}
        onResolveRounds={props.onResolveRounds}
        onSetLoopMarker={props.onSetLoopMarker}
        loopMarker={props.loopMarker}
      />
      {props.inspectedCard ? (
        <CardInspector
          card={props.inspectedCard}
          owner={inspectedOwner}
          extraActions={inspectedActionOwner?.seat.kind === "human" ? props.kernelCardActions?.(props.inspectedCard.id) : undefined}
          onExtraAction={props.onKernelCardAction}
          onClose={props.onCloseInspectCard}
          onMoveToGraveyard={
            testToolOwner?.seat.kind === "human" && (testToolOwner.zone === "hand" || testToolOwner.zone === "battlefield" || testToolOwner.zone === "exile")
              ? () => props.onMoveCardToGraveyard?.(testToolOwner.seat.id, props.inspectedCard!.id)
              : undefined
          }
          onMoveToExile={
            testToolOwner?.seat.kind === "human" && (testToolOwner.zone === "hand" || testToolOwner.zone === "battlefield" || testToolOwner.zone === "graveyard")
              ? () => props.onMoveCardToExile?.(testToolOwner.seat.id, props.inspectedCard!.id)
              : undefined
          }
          onResolveMyriadLandscape={
            inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield" && props.inspectedCard.name === "Myriad Landscape"
              ? () => props.onResolveMyriadLandscape?.(inspectedActionOwner.seat.id, props.inspectedCard!.id)
              : undefined
          }
          onResolveBasicLandFetch={
            inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield" && isBasicLandFetchAbility(props.inspectedCard)
              ? () => props.onResolveBasicLandFetch?.(inspectedActionOwner.seat.id, props.inspectedCard!.id)
              : undefined
          }
          sacrificeAbilities={
            // kernel mode lists every legal activated ability itself (extraActions), whatever the legacy text parsers recognise
            !props.kernelCardActions && inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield"
              ? parseGenericSacrificeAbilities(abilityOracleText(props.inspectedCard))
              : []
          }
          onActivateSacrificeAbility={
            inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield"
              ? (abilityIndex) => props.onActivateSacrificeAbility?.(inspectedActionOwner.seat.id, props.inspectedCard!.id, abilityIndex)
              : undefined
          }
          tapAbilities={
            // kernel mode lists every legal activated ability itself (extraActions), whatever the legacy text parsers recognise
            !props.kernelCardActions && inspectedActionOwner?.seat.kind === "human" &&
            inspectedActionOwner.zone === "battlefield" &&
            // A tapped permanent can still have an ability that taps OTHER creatures instead (Cryptbreaker).
            (!props.inspectedCard.tapped || parseGenericTapAbilities(abilityOracleText(props.inspectedCard)).some((ability) => ability.costTapCreatures))
              ? parseGenericTapAbilities(abilityOracleText(props.inspectedCard))
              : []
          }
          onActivateTapAbility={
            inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield"
              ? (abilityIndex) => props.onActivateTapAbility?.(inspectedActionOwner.seat.id, props.inspectedCard!.id, abilityIndex)
              : undefined
          }
          scriptedAbilities={
            // kernel mode lists every legal activated ability itself (extraActions), whatever the legacy text parsers recognise
            !props.kernelCardActions && inspectedActionOwner?.seat.kind === "human" && (inspectedActionOwner.zone === "battlefield" || inspectedActionOwner.zone === "hand" || inspectedActionOwner.zone === "graveyard")
              ? scriptedAbilitiesFor(props.inspectedCard, inspectedActionOwner.zone).map((ability) => ({ id: ability.id, label: ability.label(props.inspectedCard!) }))
              : []
          }
          onActivateScripted={
            inspectedActionOwner?.seat.kind === "human"
              ? (abilityId) => props.onActivateScriptedAbility?.(inspectedActionOwner.seat.id, props.inspectedCard!.id, abilityId)
              : undefined
          }
          selfUntapAbilities={
            // kernel mode lists every legal activated ability itself (extraActions), whatever the legacy text parsers recognise
            !props.kernelCardActions && inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield" && props.inspectedCard.tapped
              ? parseSelfUntapAbilities(abilityOracleText(props.inspectedCard))
              : []
          }
          onActivateSelfUntap={
            inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield"
              ? (abilityIndex) => props.onActivateSelfUntap?.(inspectedActionOwner.seat.id, props.inspectedCard!.id, abilityIndex)
              : undefined
          }
          genericManaAbilities={
            // kernel mode lists every legal activated ability itself (extraActions), whatever the legacy text parsers recognise
            !props.kernelCardActions && inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield"
              ? parseGenericManaAbilities(abilityOracleText(props.inspectedCard))
              : []
          }
          onActivateGenericMana={
            inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield"
              ? (abilityIndex) => props.onActivateGenericMana?.(inspectedActionOwner.seat.id, props.inspectedCard!.id, abilityIndex)
              : undefined
          }
          onUnlockRoomDoor={
            inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield" && props.lockedRoomDoorFaceIndex !== undefined
              ? () => props.onUnlockRoomDoor?.(inspectedActionOwner.seat.id, props.inspectedCard!.id, props.lockedRoomDoorFaceIndex!)
              : undefined
          }
          onActivateEquip={
            // kernel mode lists every legal activated ability itself (extraActions), whatever the legacy text parsers recognise
            !props.kernelCardActions && inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield" && isEquipment(props.inspectedCard) && equipCost(props.inspectedCard.oracleText) !== undefined
              ? () => props.onActivateEquip?.(inspectedActionOwner.seat.id, props.inspectedCard!.id)
              : undefined
          }
          onActivateManlandAnimation={
            // kernel mode lists every legal activated ability itself (extraActions), whatever the legacy text parsers recognise
            !props.kernelCardActions && inspectedActionOwner?.seat.kind === "human" &&
            inspectedActionOwner.zone === "battlefield" &&
            !props.inspectedCard.temporaryAnimatedAsCreature &&
            parseManlandAnimation(abilityOracleText(props.inspectedCard)) !== undefined
              ? () => props.onActivateManlandAnimation?.(inspectedActionOwner.seat.id, props.inspectedCard!.id)
              : undefined
          }
          // A plain "{T}: Add ..." button for a permanent that ALSO has some other ability the
          // inspector is shown for (Mind Stone's sacrifice-draw, a generic tap ability, ...) — real
          // legality (including board-state-dependent producers like Reflecting Pool/Exotic Orchard)
          // is re-checked and enforced by AppFlow's tapPermanentForMana itself, so this is only a
          // display heuristic (producedMana + a literal "{T}:" clause) for whether to show the
          // button at all; a false positive here just no-ops on click rather than acting illegally.
          onTapForMana={
            inspectedActionOwner?.seat.kind === "human" &&
            inspectedActionOwner.zone === "battlefield" &&
            !props.inspectedCard.tapped &&
            (props.inspectedCard.producedMana?.length ?? 0) > 0 &&
            /\{t\}\s*:/i.test(props.inspectedCard.oracleText)
              ? () => props.onTapForMana?.(inspectedActionOwner.seat.id, props.inspectedCard!.id)
              : undefined
          }
          stack={inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield" ? props.inspectedStack : undefined}
          stackCount={props.inspectedCard.stackCount}
          attackTargets={
            inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield" && props.humanAttackTargets && props.humanAttackTargets.length > 0
              ? props.humanAttackTargets
              : undefined
          }
          onDeclareAttack={
            props.onDeclareAttack ? (targetId) => props.onDeclareAttack?.(props.inspectedCard!.id, targetId) : undefined
          }
          onCastCommander={
            inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "command"
              ? () => props.onCastCommander?.(inspectedActionOwner.seat.id)
              : undefined
          }
          onCastFromExile={
            inspectedActionOwner?.seat.kind === "human" &&
            inspectedActionOwner.zone === "exile" &&
            props.inspectedCard.exiledPlayableBySeatId === inspectedActionOwner.seat.id &&
            (props.inspectedCard.exiledPlayableUntilTurn === undefined || props.session.turn <= props.inspectedCard.exiledPlayableUntilTurn) &&
            // If a response window is open, only an instant/flash card is actually castable —
            // main-phase casting (no pendingAction) has no such restriction.
            (!kernelStackWindowOpen || canCastAtInstantSpeed(props.inspectedCard, seatHasFlashGrant(inspectedActionOwner.seat)))
              ? () => props.onCastFromExile?.(inspectedActionOwner.seat.id, props.inspectedCard!.id)
              : undefined
          }
          onChangeCounter={
            testToolOwner?.seat.kind === "human" && testToolOwner.zone === "battlefield" && props.inspectedCard.typeLine.includes("Creature")
              ? (delta) => props.onChangeCounter?.(testToolOwner.seat.id, props.inspectedCard!.id, "+1/+1", delta)
              : undefined
          }
          onChangeLoyalty={
            testToolOwner?.seat.kind === "human" && testToolOwner.zone === "battlefield" && props.inspectedCard.typeLine.includes("Planeswalker")
              ? (delta) => props.onChangeCounter?.(testToolOwner.seat.id, props.inspectedCard!.id, "loyalty", delta)
              : undefined
          }
          onActivateLoyalty={
            !props.kernelCardActions && inspectedActionOwner?.seat.kind === "human" && inspectedActionOwner.zone === "battlefield" && props.inspectedCard.typeLine.includes("Planeswalker")
              ? (cost, text) => props.onActivateLoyalty?.(inspectedActionOwner.seat.id, props.inspectedCard!.id, cost, text)
              : undefined
          }
        />
      ) : null}
      {modalChoiceOpen && setChoiceMinimized ? (
        <button
          type="button"
          className={`choice-minimize-toggle${choiceMinimized ? " is-minimized" : ""}`}
          onClick={() => setChoiceMinimized(!choiceMinimized)}
          title={choiceMinimized ? "Show the choice box again (Esc)" : "Hide the choice box to use the board; the choice stays pending (Esc)"}
        >
          {choiceMinimized ? `Resume choice: ${choiceLabel}` : "Minimize choice (Esc)"}
        </button>
      ) : null}
      <div {...choiceLayerProps}>
      {props.manaChoice ? <ManaChoiceModal choice={withPainHints(props.manaChoice, props.session)} onChoose={props.onChooseMana} onClose={props.onCancelManaChoice} /> : null}
      {props.myriadTapChoice ? (
        <MyriadTapChoiceModal
          choice={props.myriadTapChoice}
          onTapMana={props.onChooseMyriadTapMana}
          onSearch={props.onChooseMyriadTapSearch}
          onClose={props.onCancelMyriadTapChoice}
        />
      ) : null}
      {props.libraryLook ? (
        <LibraryLookModal
          look={props.libraryLook}
          onClose={props.onCloseLibraryLook}
          onKeepTop={props.onKeepLibraryLookCardOnTop}
          onOrderTop={props.onOrderLibraryLookCardOnTop}
          onBottom={props.onPutLibraryLookCardOnBottom}
          onGraveyard={props.onPutLibraryLookCardInGraveyard}
          onToHand={props.onSendLibraryLookCardToHand}
          onRepeatVaultLook={props.onRepeatVaultLook}
          onKeepVaultLookCards={props.onKeepVaultLookCards}
        />
      ) : null}
      {props.ruleChoice?.kind === "choose_card_from_library" ? (
        <LibrarySearchModal
          cards={props.ruleChoice.cards}
          destination={props.ruleChoice.destination}
          destinationChoices={props.ruleChoice.destinationChoices}
          prompt={props.ruleChoice.prompt}
          sourceCardName={props.ruleChoice.sourceCardName}
          allowedCardFilter={props.ruleChoice.allowedCardFilter}
          maxChoices={props.ruleChoice.maxChoices}
          chosenCount={props.ruleChoice.chosenCount}
          onFinish={props.onFinishLibrarySearch}
          onClose={props.onCloseLibrarySearch}
          onChoose={props.onSearchLibraryCardToHand}
        />
      ) : null}
      {props.ruleChoice?.kind === "choose_creature_from_graveyards" ? (
        <TargetPickerModal
          cards={props.ruleChoice.cards}
          prompt={props.ruleChoice.prompt}
          sourceCardName={props.ruleChoice.sourceCardName}
          actionLabel={props.ruleChoice.actionLabel}
          emptyLabel="No creature cards in any graveyard."
          onClose={props.onCloseLibrarySearch}
          onChoose={props.onChooseGraveyardReanimationTarget}
        />
      ) : null}
      {props.ruleChoice?.kind === "choose_creature_to_sacrifice" ? (
        <TargetPickerModal
          cards={props.ruleChoice.cards}
          prompt={props.ruleChoice.prompt}
          sourceCardName={props.ruleChoice.sourceCardName}
          actionLabel={props.ruleChoice.actionLabel}
          emptyLabel="No legal creature to sacrifice."
          onClose={props.onCloseLibrarySearch}
          onChoose={props.onChooseSacrificeCostTarget}
        />
      ) : null}
      {props.ruleChoice?.kind === "choose_each_player_sacrifice" ? (
        <TargetPickerModal
          cards={props.ruleChoice.cards}
          prompt={props.ruleChoice.prompt}
          sourceCardName={props.ruleChoice.sourceCardName}
          actionLabel={props.ruleChoice.actionLabel}
          emptyLabel="No legal creature or planeswalker to sacrifice."
          onClose={props.onCloseLibrarySearch}
          onChoose={props.onChooseEachPlayerSacrifice}
        />
      ) : null}
      {props.ruleChoice?.kind === "choose_creature_to_sacrifice_for_cast" ? (
        <TargetPickerModal
          cards={props.ruleChoice.cards}
          prompt={props.ruleChoice.prompt}
          sourceCardName={props.ruleChoice.sourceCardName}
          actionLabel={props.ruleChoice.actionLabel}
          emptyLabel="No legal creature to sacrifice."
          onClose={props.onCloseLibrarySearch}
          onChoose={props.onChooseCreatureToSacrificeForCast}
        />
      ) : null}
      {props.ruleChoice?.kind === "choose_modal_set" ? <ModalSetModal choice={props.ruleChoice} onConfirm={props.onChooseModalSet} /> : null}
      {props.ruleChoice?.kind === "choose_modal_option" ? (
        <ModalOptionModal
          prompt={props.ruleChoice.prompt}
          sourceCardName={props.ruleChoice.sourceCardName}
          options={props.ruleChoice.options}
          onChoose={props.onChooseModalOption}
        />
      ) : null}
      {props.ruleChoice?.kind === "choose_effect_target" && props.ruleChoice.zone === "graveyard" ? (
        // An optional ("you may") graveyard-zone effect (Eternal Witness's real wording) can be
        // closed/declined via the same X/backdrop every other cancelable modal uses; this phase
        // never produces a MANDATORY graveyard-zone choose_effect_target (see targetSpecs.ts), so
        // this is always safe to wire to Decline rather than the generic cancelRuleChoice.
        <TargetPickerModal
          cards={props.ruleChoice.cards}
          prompt={props.ruleChoice.prompt}
          sourceCardName={props.ruleChoice.sourceCardName}
          actionLabel="Choose"
          emptyLabel="No legal target."
          onClose={props.onDeclineEffectTarget}
          onChoose={(seatId, cardId) => props.onChooseEffectTarget?.({ kind: "card", seatId, cardId })}
        />
      ) : null}
      {props.ruleChoice?.kind === "choose_effect_target" && props.ruleChoice.zone === "player" ? (
        <PlayerTargetModal
          prompt={props.ruleChoice.prompt}
          sourceCardName={props.ruleChoice.sourceCardName}
          players={props.ruleChoice.players}
          onChoose={(seatId) => props.onChooseEffectTarget?.({ kind: "player", seatId })}
        />
      ) : null}
      {props.ruleChoice?.kind === "choose_proliferate_targets" ? (
        <ProliferateModal
          prompt={props.ruleChoice.prompt}
          sourceCardName={props.ruleChoice.sourceCardName}
          cards={props.ruleChoice.cards}
          players={props.ruleChoice.players}
          onClose={props.onCloseLibrarySearch}
          onConfirm={props.onConfirmProliferateTargets}
        />
      ) : null}
      </div>
      {props.kernelPick ? (
        <div className="targeting-banner kernel-pick-banner" role="status" aria-live="polite" data-testid="kernel-pick-banner">
          {props.kernelPick.sourceCard ? <VisualCard card={props.kernelPick.sourceCard} compact hover={cardHoverHandlers(props.kernelPick.sourceCard)} /> : null}
          <span>{props.kernelPick.title}</span>
          {props.kernelPick.instruction ? <strong>{props.kernelPick.instruction}</strong> : null}
          <p>{props.kernelPick.summary}</p>
          <div className="kernel-pick-actions">
            <button type="button" disabled={!props.kernelPick.canConfirm} onClick={props.kernelPick.onConfirm}>{props.kernelPick.confirmLabel}</button>
            {props.kernelPick.onCancel ? <button type="button" onClick={props.kernelPick.onCancel}>Cancel</button> : null}
            {props.kernelPick.onList ? <button type="button" onClick={props.kernelPick.onList}>Show list</button> : null}
          </div>
        </div>
      ) : null}
      {boardTargetingChoice ? (
        // choose_creature_on_battlefield, choose_aura_attach_target, and a battlefield-zone
        // choose_effect_target are answered by clicking a highlighted card directly on the board
        // (see asBoardTargetingChoice/pickCard) rather than a modal — this banner is just the
        // prompt + a cancel/decline affordance, the board stays visible and interactive underneath
        // it. A MANDATORY choose_effect_target (rule 601.2c: a legal target exists, so one must be
        // chosen — this banner only ever opens once maybeRequestTarget already confirmed one does)
        // gets no button at all, forcing a real click instead of silently dropping the effect;
        // Decline only ever appears for an optional ("you may") one.
        <div className="targeting-banner" role="status" aria-live="polite">
          <span>{boardTargetingChoice.sourceCardName}</span>
          <strong>{boardTargetingChoice.prompt}</strong>
          {boardTargetingChoice.cards.length === 0 ? <p>No legal target.</p> : null}
          {boardTargetingChoice.kind !== "choose_effect_target" ? (
            <button type="button" onClick={props.onCloseLibrarySearch}>Cancel</button>
          ) : boardTargetingChoice.optional ? (
            <button type="button" onClick={props.onDeclineEffectTarget}>Decline</button>
          ) : null}
        </div>
      ) : null}
      <ExilePlayableTray
        seat={hostHumanSeat(props.session.seats)}
        turn={props.session.turn}
        onCast={(cardId) => {
          const human = hostHumanSeat(props.session.seats);
          if (human) props.onCastFromExile?.(human.id, cardId);
        }}
        onInspect={props.onInspectCard}
      />
      <div {...choiceLayerProps}>
      {props.ruleChoice?.kind === "manual_review" ? (
        <ManualRuleChoiceModal
          choice={props.ruleChoice}
          onClose={props.onCloseLibrarySearch}
          onPayCumulativeUpkeep={props.onPayCumulativeUpkeep}
          onSacrificeSource={props.onSacrificeRuleSource}
        />
      ) : null}
      {props.ruleChoice?.kind === "order_triggers" ? (
        <OrderTriggersModal choice={props.ruleChoice} onChoose={props.onChooseNextTrigger} onClose={props.onCloseLibrarySearch} />
      ) : null}
      {props.ruleChoice?.kind === "miracle_offer" ? (
        <MiracleOfferModal choice={props.ruleChoice} onAccept={props.onAcceptMiracle} onDecline={props.onDeclineMiracle} />
      ) : null}
      {props.ruleChoice?.kind === "optional_trigger" ? (
        <OptionalTriggerModal choice={props.ruleChoice} onAccept={props.onAcceptOptionalTrigger} onDecline={props.onDeclineOptionalTrigger} />
      ) : null}
      {props.ruleChoice?.kind === "commander_zone_choice" ? (
        <CommanderZoneChoiceModal choice={props.ruleChoice} onAccept={props.onAcceptCommanderZoneChoice} onDecline={props.onDeclineCommanderZoneChoice} />
      ) : null}
      {props.ruleChoice?.kind === "discard_to_hand_size" ? (
        <DiscardToHandSizeModal choice={props.ruleChoice} onConfirm={props.onCompleteDiscardChoice} />
      ) : null}
      {props.ruleChoice?.kind === "put_cards_on_library" ? (
        <PutCardsOnLibraryModal choice={props.ruleChoice} onConfirm={props.onCompletePutCardsOnLibrary} />
      ) : null}
      {props.ruleChoice?.kind === "connive_discard" ? (
        <ConniveDiscardModal choice={props.ruleChoice} onConfirm={props.onCompleteConniveDiscard} />
      ) : null}
      {props.ruleChoice?.kind === "return_land_to_hand" ? (
        <ReturnLandToHandModal choice={props.ruleChoice} onConfirm={props.onCompleteReturnLandToHand} />
      ) : null}
      {props.ruleChoice?.kind === "choose_permanent_to_blink" ? (
        <ChoosePermanentToBlinkModal choice={props.ruleChoice} onConfirm={props.onCompleteChoosePermanentToBlink} />
      ) : null}
      {props.ruleChoice?.kind === "choose_creature_type" ? (
        <ChooseCreatureTypeModal choice={props.ruleChoice} onChoose={props.onChooseCreatureType} />
      ) : null}
      {props.ruleChoice?.kind === "choose_color" ? (
        <ChooseColorModal choice={props.ruleChoice} onChoose={props.onChooseColor} />
      ) : null}
      {props.ruleChoice?.kind === "distribute_attack_trigger_mana" ? (
        <DistributeManaModal choice={props.ruleChoice} onConfirm={props.onConfirmAttackTriggerManaColors} />
      ) : null}
      </div>
      {props.blockChoice ? (
        <BlockChoiceModal
          choice={props.blockChoice}
          selectedBlockerIds={props.selectedBlockerIds ?? []}
          onToggle={props.onToggleBlocker}
          onConfirm={props.onConfirmBlockers}
          onPass={props.onPassBlocks}
        />
      ) : null}
      {reasoningSeatId ? (
        <AgentReasoningModal
          seat={props.session.seats.find((seat) => seat.id === reasoningSeatId)}
          reasoning={props.agentReasoning?.[reasoningSeatId]}
          recentEvents={props.session.events.slice(0, 40).map((event) => taggedChatEvent(event, props.session.seats)).reverse()}
          otherSeatNames={props.session.seats.filter((item) => item.id !== reasoningSeatId).map((item) => item.name)}
          thinking={Boolean(props.agentThinking?.[reasoningSeatId])}
          onClose={() => setReasoningSeatId(undefined)}
        />
      ) : null}
      {props.myriadSearchCards ? (
        <MyriadSearchModal cards={props.myriadSearchCards} onClose={props.onCloseMyriadSearch} onChoose={props.onCompleteMyriadSearch} />
      ) : null}
      {props.basicLandFetchSearch ? (
        <BasicLandFetchModal
          sourceCardName={props.basicLandFetchSearch.sourceCardName}
          cards={props.basicLandFetchSearch.cards}
          onClose={props.onCloseBasicLandFetchSearch}
          onChoose={props.onCompleteBasicLandFetchSearch}
        />
      ) : null}
      {zoneView ? (
        <ZoneViewerModal
          seat={props.session.seats.find((seat) => seat.id === zoneView.seatId)}
          zone={zoneView.zone}
          turn={props.session.turn}
          hasOpenResponseWindow={kernelStackWindowOpen}
          onClose={() => setZoneView(undefined)}
          onInspect={(card) => {
            setZoneView(undefined);
            props.onInspectCard?.(card);
          }}
          onMoveToHand={
            testTools
              ? (cardId) => {
                  props.onMoveCardToHand?.(zoneView.seatId, cardId);
                  setZoneView(undefined);
                }
              : undefined
          }
          onCastFromExile={(cardId) => {
            props.onCastFromExile?.(zoneView.seatId, cardId);
            setZoneView(undefined);
          }}
          onActivateGraveyardAbility={(cardId) => props.onActivateGraveyardAbility?.(zoneView.seatId, cardId)}
          onCastFromGraveyard={(cardId) => {
            props.onCastFromGraveyard?.(zoneView.seatId, cardId);
            setZoneView(undefined);
          }}
        />
      ) : null}
      {emblemSeatId ? <EmblemInspector seat={props.session.seats.find((seat) => seat.id === emblemSeatId)} onClose={() => setEmblemSeatId(undefined)} /> : null}
      {priorityStopsOpen ? (
        <PriorityStopsModal
          settings={props.priorityStopSettings ?? DEFAULT_STOP_SETTINGS}
          seats={props.session.seats}
          meId={human.id}
          onClose={() => setPriorityStopsOpen(false)}
          onTogglePhaseStop={props.onTogglePhaseStop}
          onToggleStopOnStackResponse={props.onToggleStopOnStackResponse}
          onToggleStopOnAttacked={props.onToggleStopOnAttacked}
          onToggleStopOnTargeted={props.onToggleStopOnTargeted}
          onToggleStopOnChoicePrompt={props.onToggleStopOnChoicePrompt}
          onToggleStopOnOwnTrigger={props.onToggleStopOnOwnTrigger}
        />
      ) : null}
      {hoverPreviewCard && !props.inspectedCard ? (
        <div className="hand-hover-preview" aria-hidden="true">
          <RoomArt card={hoverPreviewCard}>{hoverPreviewCard.imageUris?.large || hoverPreviewCard.imageUris?.normal ? (
            <img src={hoverPreviewCard.imageUris.large ?? hoverPreviewCard.imageUris.normal} alt="" draggable={false} />
          ) : (
            <FallbackHandCard card={hoverPreviewCard} />
          )}</RoomArt>
          {hoverPreviewCard.token ? <span className="token-ribbon">TOKEN</span> : null}
          {hoverPreviewCard.phasedOut ? <span className="phased-ribbon">PHASED OUT</span> : null}
        </div>
      ) : null}
      <div className="three-hand-panel" aria-label="Your hand">
        <div className="three-zone-strip">
          <div className="three-hand-heading">
            <strong>{props.spectator ? props.spectatorHandLabel ?? "Host's hand" : "Your hand"}</strong>
            <span>{human.board.hand.length} cards</span>
          </div>
          <div className="three-hand-row" onDragOver={onHandDragOver} onDrop={onHandDrop}>
            {human.board.hand.map((card) => (
              <article
                className={`three-hand-card ${props.selectedCardId === card.id || props.mulliganReturnCardIds?.includes(card.id) ? "selected" : ""} ${draggingHandCardId === card.id ? "dragging" : ""}${props.kernelCastableIds?.includes(card.id) ? " kernel-castable" : ""}${props.kernelPick?.legalCardIds.includes(card.id) ? " kernel-pick-legal" : ""}${props.kernelPick?.selectedCardIds.includes(card.id) ? " kernel-pick-chosen" : ""}`}
                draggable={props.gameStage === "playing" && !props.guestReadOnly && !props.kernelPick}
                key={card.id}
                onClick={() => {
                  if (props.kernelPick) {
                    if (props.kernelPick.legalCardIds.includes(card.id)) props.kernelPick.onToggleCard(card.id);
                    return;
                  }
                  if (props.gameStage === "mulligan" && mulliganRequired > 0) {
                    props.onToggleMulliganReturnCard?.(card);
                    return;
                  }
                  props.onInspectCard?.(card);
                  props.onSelectHandCard?.(card);
                }}
                onDragStart={(event) => {
                  setHoverPreviewCard(undefined);
                  onCardDragStart(event, card, "hand");
                }}
                onDragEnd={onCardDragEnd}
                onMouseEnter={() => setHoverPreviewCard(card)}
                onMouseLeave={() => setHoverPreviewCard((current) => (current?.id === card.id ? undefined : current))}
                title={`${card.name}\n${card.typeLine}\n${card.oracleText}${props.kernelHandReasons?.[card.id] ? `\n\n${props.kernelHandReasons[card.id]}` : ""}`}
              >
                {card.imageUris?.normal ? <img src={card.imageUris.normal} alt="" draggable={false} /> : <FallbackHandCard card={card} />}
                <span className="sr-only">{card.name}</span>
              </article>
            ))}
            {draggingZone === "graveyard" ? <div className="zone-drop-hint">Drop here to return to hand</div> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function getDraggedCard(event: DragEvent<HTMLElement>) {
  const raw = event.dataTransfer.getData("application/x-mtg-card");
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<{ cardId: string; zone: DraggedZone }>;
      if (parsed.cardId && (parsed.zone === "hand" || parsed.zone === "graveyard" || parsed.zone === "exile")) return { cardId: parsed.cardId, zone: parsed.zone };
    } catch {
      return { cardId: "", zone: undefined };
    }
  }
  return { cardId: event.dataTransfer.getData("text/plain"), zone: undefined };
}

function findCardOwner(session: GameSession, cardId: string) {
  for (const seat of session.seats) {
    if (seat.board.commander?.id === cardId) return { seat, zone: "command" as const };
    if (seat.board.hand.some((card) => card.id === cardId)) return { seat, zone: "hand" as const };
    if (seat.board.battlefield.some((card) => card.id === cardId)) return { seat, zone: "battlefield" as const };
    if ((seat.board.graveyard ?? []).some((card) => card.id === cardId)) return { seat, zone: "graveyard" as const };
    if ((seat.board.exile ?? []).some((card) => card.id === cardId)) return { seat, zone: "exile" as const };
  }
  return undefined;
}

function CardInspector({
  card,
  owner,
  extraActions,
  onExtraAction,
  onClose,
  onMoveToGraveyard,
  onMoveToExile,
  onResolveMyriadLandscape,
  onResolveBasicLandFetch,
  onUnlockRoomDoor,
  sacrificeAbilities,
  onActivateSacrificeAbility,
  tapAbilities,
  onActivateTapAbility,
  scriptedAbilities,
  onActivateScripted,
  selfUntapAbilities,
  onActivateSelfUntap,
  genericManaAbilities,
  onActivateGenericMana,
  onActivateEquip,
  onActivateManlandAnimation,
  onTapForMana,
  stack,
  stackCount,
  attackTargets,
  onDeclareAttack,
  onCastCommander,
  onChangeCounter,
  onChangeLoyalty,
  onActivateLoyalty,
  onCastFromExile
}: {
  card: VisibleCard;
  owner?: ReturnType<typeof findCardOwner>;
  extraActions?: Array<{ id: string; label: string; title?: string }>;
  onExtraAction?: (actionId: string) => void;
  onClose?: () => void;
  onMoveToGraveyard?: () => void;
  onMoveToExile?: () => void;
  onResolveMyriadLandscape?: () => void;
  onResolveBasicLandFetch?: () => void;
  onUnlockRoomDoor?: () => void;
  sacrificeAbilities?: SacrificeAbility[];
  onActivateSacrificeAbility?: (abilityIndex: number) => void;
  tapAbilities?: GenericTapAbility[];
  onActivateTapAbility?: (abilityIndex: number) => void;
  scriptedAbilities?: Array<{ id: string; label: string }>;
  onActivateScripted?: (abilityId: string) => void;
  selfUntapAbilities?: SelfUntapAbility[];
  onActivateSelfUntap?: (abilityIndex: number) => void;
  genericManaAbilities?: GenericManaAbility[];
  onActivateGenericMana?: (abilityIndex: number) => void;
  onActivateEquip?: () => void;
  onActivateManlandAnimation?: () => void;
  onTapForMana?: () => void;
  attackTargets?: Array<{ targetId: string; label: string }>;
  stack?: { count: number; chosen: number | undefined; onChange: (n: number | undefined) => void };
  stackCount?: number;
  onDeclareAttack?: (targetId: string) => void;
  onCastCommander?: () => void;
  onChangeCounter?: (delta: number) => void;
  onChangeLoyalty?: (delta: number) => void;
  onActivateLoyalty?: (loyaltyCost: number, abilityText: string) => void;
  onCastFromExile?: () => void;
}) {
  const imageUrl = card.imageUris?.large ?? card.imageUris?.normal ?? card.imageUris?.png ?? card.faces?.[0]?.imageUris?.large ?? card.faces?.[0]?.imageUris?.normal;
  const colorText = card.colors.length > 0 ? card.colors.join("") : "Colorless";
  const identityText = card.colorIdentity && card.colorIdentity.length > 0 ? card.colorIdentity.join("") : colorText;
  const faces = card.faces?.filter((face) => face.name !== card.name) ?? [];
  const plusCounters = card.counters?.find((counter) => counter.kind === "+1/+1")?.count ?? 0;
  const loyaltyCounters = card.counters?.find((counter) => counter.kind === "loyalty")?.count ?? 0;
  const loyaltyAbilities = parseLoyaltyAbilities(card.oracleText);

  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`${card.name} card detail`} onClick={onClose}>
      <article className="card-inspector" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close card detail">
          x
        </button>
        <div className="card-inspector-image">
          <RoomArt card={card}>{imageUrl ? <img src={imageUrl} alt="" /> : <FallbackLargeCard card={card} />}</RoomArt>
          {card.token ? <span className="token-ribbon">TOKEN</span> : null}
          <SummoningSickBadge card={card} />
          {card.phasedOut ? <span className="phased-ribbon">PHASED OUT</span> : null}
        </div>
        <div className="card-inspector-detail">
          <div>
            <p className="eyebrow">{owner?.zone ?? card.zone}</p>
            <h2>{card.name}{stackCount && stackCount > 1 ? ` x${stackCount}` : ""}</h2>
            <span>{card.typeLine}</span>
            <RoomDoorStatus card={card} />
          </div>
          {extraActions?.map((action) => (
            <button key={action.id} className="inspector-action" type="button" title={action.title} onClick={() => onExtraAction?.(action.id)}>
              {action.label}
            </button>
          ))}
          {onMoveToGraveyard ? (
            <button className="inspector-action" type="button" onClick={onMoveToGraveyard}>
              Move To Graveyard
            </button>
          ) : null}
          {onMoveToExile ? (
            <button className="inspector-action" type="button" onClick={onMoveToExile}>
              Move To Exile
            </button>
          ) : null}
          {onResolveMyriadLandscape ? (
            <button className="inspector-action" type="button" onClick={onResolveMyriadLandscape}>
              Resolve Myriad Landscape
            </button>
          ) : null}
          {onResolveBasicLandFetch ? (
            <button className="inspector-action" type="button" onClick={onResolveBasicLandFetch}>
              Resolve {card.name}
            </button>
          ) : null}
          {onUnlockRoomDoor ? (
            <button className="inspector-action" type="button" onClick={onUnlockRoomDoor}>
              Unlock Other Door
            </button>
          ) : null}
          {onTapForMana ? (
            <button className="inspector-action" type="button" onClick={onTapForMana}>
              Tap for Mana
            </button>
          ) : null}
          {onActivateEquip ? (
            <button className="inspector-action" type="button" onClick={onActivateEquip}>
              Equip {card.name}
            </button>
          ) : null}
          {onActivateManlandAnimation ? (
            <button className="inspector-action" type="button" onClick={onActivateManlandAnimation}>
              Become a creature
            </button>
          ) : null}
          {sacrificeAbilities && sacrificeAbilities.length > 0 ? (
            <div className="modal-actions" aria-label="Sacrifice ability options">
              {sacrificeAbilities.map((ability, abilityIndex) => (
                <button key={abilityIndex} className="inspector-action" type="button" onClick={() => onActivateSacrificeAbility?.(abilityIndex)}>
                  {ability.clause}
                </button>
              ))}
            </div>
          ) : null}
          {tapAbilities && tapAbilities.length > 0 ? (
            <div className="modal-actions" aria-label="Tap ability options">
              {tapAbilities.map((ability, abilityIndex) => (
                <button key={abilityIndex} className="inspector-action" type="button" onClick={() => onActivateTapAbility?.(abilityIndex)}>
                  {ability.clause}
                </button>
              ))}
            </div>
          ) : null}
          {scriptedAbilities && scriptedAbilities.length > 0 ? (
            <div className="modal-actions" aria-label="Card ability options">
              {scriptedAbilities.map((ability) => (
                <button key={ability.id} className="inspector-action" type="button" onClick={() => onActivateScripted?.(ability.id)}>
                  {ability.label}
                </button>
              ))}
            </div>
          ) : null}
          {selfUntapAbilities && selfUntapAbilities.length > 0 ? (
            <div className="modal-actions" aria-label="Untap ability options">
              {selfUntapAbilities.map((ability, abilityIndex) => (
                <button key={abilityIndex} className="inspector-action" type="button" onClick={() => onActivateSelfUntap?.(abilityIndex)}>
                  {ability.clause}
                </button>
              ))}
            </div>
          ) : null}
          {genericManaAbilities && genericManaAbilities.length > 0 ? (
            <div className="modal-actions" aria-label="Activated ability options">
              {genericManaAbilities.map((ability, abilityIndex) => (
                <button key={abilityIndex} className="inspector-action" type="button" onClick={() => onActivateGenericMana?.(abilityIndex)}>
                  {ability.clause}
                </button>
              ))}
            </div>
          ) : null}
          {stack ? (
            <div className="modal-actions" aria-label="Token count">
              <span data-testid="stack-count-label">{stack.chosen === undefined ? `All ${stack.count} to attack, one for an ability` : `${stack.chosen} of ${stack.count} tokens`}</span>
              <button className="inspector-action" type="button" aria-label="Fewer tokens" onClick={() => stack.onChange(Math.max(1, (stack.chosen ?? stack.count) - 1))}>-</button>
              <button className="inspector-action" type="button" aria-label="More tokens" onClick={() => stack.onChange(Math.min(stack.count, (stack.chosen ?? 0) + 1))}>+</button>
              <button className="inspector-action" type="button" onClick={() => stack.onChange(1)}>One</button>
              <button className="inspector-action" type="button" onClick={() => stack.onChange(stack.count)}>All</button>
            </div>
          ) : null}
          {attackTargets && attackTargets.length > 0 ? (
            <div className="modal-actions" aria-label="Attack target options">
              {attackTargets.map((target) => (
                <button key={target.targetId} className="inspector-action" type="button" onClick={() => onDeclareAttack?.(target.targetId)}>
                  {target.label}
                </button>
              ))}
            </div>
          ) : null}
          {onCastCommander ? (
            <button className="inspector-action" type="button" onClick={onCastCommander}>
              Cast Commander{card.commanderTax ? ` (+${card.commanderTax})` : ""}
            </button>
          ) : null}
          {onCastFromExile ? (
            <button className="inspector-action" type="button" onClick={onCastFromExile}>
              Cast from Exile
            </button>
          ) : null}
          {onChangeCounter ? (
            <div className="counter-controls" aria-label="+1/+1 counter controls">
              <button className="inspector-action" type="button" onClick={() => onChangeCounter(-1)} disabled={plusCounters === 0}>
                Remove +1/+1
              </button>
              <strong>+1/+1: {plusCounters}</strong>
              <button className="inspector-action" type="button" onClick={() => onChangeCounter(1)}>
                +1/+1
              </button>
            </div>
          ) : null}
          {onChangeLoyalty ? (
            <div className="counter-controls" aria-label="loyalty counter controls">
              <button className="inspector-action" type="button" onClick={() => onChangeLoyalty(-1)} disabled={loyaltyCounters === 0}>
                Remove Loyalty
              </button>
              <strong>Loyalty: {loyaltyCounters}</strong>
              <button className="inspector-action" type="button" onClick={() => onChangeLoyalty(1)}>
                + Loyalty
              </button>
            </div>
          ) : null}
          {onActivateLoyalty && loyaltyAbilities.length > 0 ? (
            <div className="counter-controls" aria-label="loyalty ability controls">
              {loyaltyAbilities.map((ability) => (
                <button className="inspector-action" type="button" key={`${ability.cost}:${ability.text}`} onClick={() => onActivateLoyalty(ability.cost, ability.text)}>
                  {formatLoyaltyCost(ability.cost)}: {ability.text}
                </button>
              ))}
            </div>
          ) : null}
          <p>{card.oracleText}</p>
          {faces.length > 0 ? (
            <div className="card-inspector-faces">
              {faces.map((face) => (
                <section key={face.name}>
                  <strong>{face.name}</strong>
                  <span>{face.typeLine}</span>
                  <p>{face.oracleText}</p>
                </section>
              ))}
            </div>
          ) : null}
          <dl>
            <div>
              <dt>Mana Value</dt>
              <dd>{card.manaValue}</dd>
            </div>
            <div>
              <dt>Colors</dt>
              <dd>{colorText}</dd>
            </div>
            <div>
              <dt>Identity</dt>
              <dd>{identityText}</dd>
            </div>
            <div>
              <dt>Role</dt>
              <dd>{card.role}</dd>
            </div>
            {card.power && card.toughness ? (
              <div>
                <dt>Power / Toughness</dt>
                <dd>{effectivePower(card)}/{effectiveToughness(card)}</dd>
              </div>
            ) : null}
            {card.damage ? (
              <div>
                <dt>Damage marked</dt>
                <dd>{card.damage} ({Math.max(0, effectiveToughness(card) - card.damage)} toughness left this turn)</dd>
              </div>
            ) : null}
            {card.counters && card.counters.length > 0 ? (
              <div>
                <dt>Counters</dt>
                <dd>{card.counters.map((counter) => `${counter.count} ${counter.kind}`).join(", ")}</dd>
              </div>
            ) : null}
            {card.commander ? (
              <div>
                <dt>Commander</dt>
                <dd>Yes</dd>
              </div>
            ) : null}
            {card.typeLine.includes("Planeswalker") ? (
              <div>
                <dt>Loyalty</dt>
                <dd>{loyaltyCounters}</dd>
              </div>
            ) : null}
            {card.zone === "battlefield" ? (
              <div>
                <dt>Status</dt>
                <dd>{battlefieldStatusText(card) || "Ready"}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </article>
    </div>
  );
}

/** Pain lands and Talismans: the coloured choices say they cost life (the free {C} does not). Looks the card up by name on the table. */
function withPainHints(choice: NonNullable<ThreeGameTableProps["manaChoice"]>, session: GameSession): NonNullable<ThreeGameTableProps["manaChoice"]> {
  if (choice.hints) return choice;
  const card = session.seats.flatMap((seat) => seat.board.battlefield).find((item) => item.name === choice.cardName);
  if (!card) return choice;
  const hints: Record<string, string> = {};
  for (const color of choice.choices) {
    const damage = painDamageForTap(card, color);
    if (damage > 0) hints[color] = `${damage} damage to you`;
  }
  return Object.keys(hints).length ? { ...choice, hints } : choice;
}

function ManaChoiceModal({
  choice,
  onChoose,
  onClose
}: {
  choice: { cardName: string; choices: ManaColor[]; hints?: Partial<Record<string, string>> };
  onChoose?: (color: ManaColor) => void;
  onClose?: () => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`Choose mana for ${choice.cardName}`} onClick={onClose}>
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close mana choice">
          x
        </button>
        <header>
          <p className="eyebrow">Tap for mana</p>
          <h2>{choice.cardName}</h2>
        </header>
        <div className="mana-choice-grid">
          {choice.choices.map((color) => (
            <button className={`mana-choice-button mana-${color.toLowerCase()}`} type="button" key={color} onClick={() => onChoose?.(color)}>
              {color}
              {choice.hints?.[color] ? <small style={{ display: "block", fontSize: "0.7em", opacity: 0.85 }}>{choice.hints[color]}</small> : null}
            </button>
          ))}
        </div>
      </article>
    </div>
  );
}

function MyriadTapChoiceModal({
  choice,
  onTapMana,
  onSearch,
  onClose
}: {
  choice: { cardName: string };
  onTapMana?: () => void;
  onSearch?: () => void;
  onClose?: () => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`Choose ability for ${choice.cardName}`} onClick={onClose}>
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close ability choice">
          x
        </button>
        <header>
          <p className="eyebrow">Choose an ability</p>
          <h2>{choice.cardName}</h2>
        </header>
        <div className="mode-switch" role="group" aria-label="Myriad Landscape ability">
          <button className="inspector-action" type="button" onClick={onTapMana}>
            Tap for {"{C}"}
          </button>
          <button className="inspector-action" type="button" onClick={onSearch}>
            {"{2}"}, Sacrifice: Search two basic lands
          </button>
        </div>
      </article>
    </div>
  );
}

function LibraryLookModal({
  look,
  onClose,
  onKeepTop,
  onOrderTop,
  onBottom,
  onGraveyard,
  onToHand,
  onRepeatVaultLook,
  onKeepVaultLookCards
}: {
  look: LibraryLookState;
  onClose?: () => void;
  onKeepTop?: (cardId: string) => void;
  onOrderTop?: (cardId: string) => void;
  onBottom?: (cardId: string) => void;
  onGraveyard?: (cardId: string) => void;
  onToHand?: (cardId: string) => void;
  onRepeatVaultLook?: () => void;
  onKeepVaultLookCards?: () => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`${look.mode} library cards`} onClick={onClose}>
      <article className="library-look-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close library look">
          x
        </button>
        <header>
          <p className="eyebrow">{look.mode}</p>
          <h2>
            {look.mode === "scry"
              ? `Scry ${look.remaining}`
              : look.mode === "reorder"
                ? "Choose Order"
                : look.mode === "choose_one" || look.mode === "choose_one_bottom"
                  ? `Top ${look.cards.length}`
                  : look.mode === "vault_look"
                    ? `Top ${look.cards.length}`
                    : "Top of library"}
          </h2>
          <p>
            {look.mode === "surveil"
              ? "Choose each card for the top of your library or your graveyard. The last card you put on top will be the top card."
              : look.mode === "reorder"
                ? "Place the cards back in any order you like — the last one you place ends up on top of your library."
                : look.mode === "choose_one"
                  ? "Choose one card to put into your hand. The rest go back on top — you'll then order them."
                  : look.mode === "choose_one_bottom"
                    ? `You may reveal a ${look.allowedCardFilter ?? "matching"} card to put into your hand. The rest go ${
                      look.restDestination === "graveyard" ? "into your graveyard" : "to the bottom of your library"
                    }.`
                    : look.mode === "vault_look"
                      ? "Pay 1 life to put these on the bottom and look at the next 5, as many times as you like — or keep these and choose the order to put them back on top."
                      : "Choose Top to keep this card and finish scrying, or Bottom to look at the next card."}
          </p>
          {look.mode === "reorder" && look.orderedCards?.length ? (
            <span>Chosen: {look.orderedCards.map((card) => card.name).join(" -> ")}</span>
          ) : null}
          {look.mode === "vault_look" ? (
            <div className="modal-actions">
              <button type="button" onClick={onRepeatVaultLook} disabled={look.cards.length === 0}>
                Pay 1 life, look at next 5
              </button>
              <button type="button" onClick={onKeepVaultLookCards}>
                Keep these, choose order
              </button>
            </div>
          ) : null}
        </header>
        <div className="library-look-row">
          {look.cards.length === 0 ? <p>No cards to look at.</p> : null}
          {look.cards.map((card) => (
            <article className="library-look-card" key={card.id}>
              <div className="library-look-image" {...cardHoverHandlers(card)}>
                {card.imageUris?.normal ? <img src={card.imageUris.normal} alt="" /> : <FallbackLargeCard card={card} />}
              </div>
              <strong>{card.name}</strong>
              <span>{[card.manaCost, card.typeLine].filter(Boolean).join(" · ")}</span>
              {card.oracleText ? <span className="card-oracle">{card.oracleText}</span> : null}
              {look.mode === "vault_look" ? null : (
                <div className="library-look-actions">
                  {look.mode === "reorder" ? (
                    <button type="button" onClick={() => onOrderTop?.(card.id)}>Place Next</button>
                  ) : look.mode === "choose_one" ? (
                    <button type="button" onClick={() => onToHand?.(card.id)}>To Hand</button>
                  ) : look.mode === "choose_one_bottom" ? (
                    // Growing Rites of Itlimoc's real restriction ("a creature card") enforced here
                    // too, not just in the resolver — a non-matching card gets no action at all.
                    look.allowedCardFilter && !cardMatchesTypeFilter(card.typeLine, look.allowedCardFilter) ? (
                      <span>Doesn't match ({look.allowedCardFilter})</span>
                    ) : (
                      <button type="button" onClick={() => onToHand?.(card.id)}>To Hand</button>
                    )
                  ) : (
                    <button type="button" onClick={() => onKeepTop?.(card.id)}>Top</button>
                  )}
                  {look.mode === "scry" ? <button type="button" onClick={() => onBottom?.(card.id)}>Bottom</button> : null}
                  {look.mode === "surveil" ? <button type="button" onClick={() => onGraveyard?.(card.id)}>Graveyard</button> : null}
                </div>
              )}
            </article>
          ))}
        </div>
      </article>
    </div>
  );
}

function LibrarySearchModal({
  cards,
  destination,
  destinationChoices,
  prompt,
  sourceCardName,
  allowedCardFilter,
  maxChoices,
  chosenCount,
  onClose,
  onChoose,
  onFinish
}: {
  cards: VisibleCard[];
  destination: "hand" | "battlefield" | "graveyard" | "library";
  // "... put it into your hand or graveyard, then shuffle." (Dina's Guidance) — when set, each card
  // gets one action button per listed zone instead of a single destination-based button.
  destinationChoices?: Array<"hand" | "graveyard" | "battlefield">;
  prompt?: string;
  sourceCardName?: string;
  allowedCardFilter?: string;
  maxChoices?: number;
  chosenCount?: number;
  onClose?: () => void;
  onChoose?: (cardId: string, destination?: "hand" | "graveyard" | "battlefield") => void;
  onFinish?: () => void;
}) {
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const filteredCards = normalizedQuery
    ? cards.filter((card) => `${card.name} ${card.typeLine} ${card.oracleText}`.toLowerCase().includes(normalizedQuery))
    : cards;
  // "Up to N"/"N" (Archaeomancer's Map's "up to two basic Plains cards," ...) — only relevant once
  // there's actually more than one to pick; a plain single-card search (maxChoices undefined or 1)
  // keeps its old one-click-and-done behavior with no progress/Done UI at all.
  const isMultiPick = (maxChoices ?? 1) > 1;

  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label="Search library" onClick={onClose}>
      <article className="library-search-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close library search">
          x
        </button>
        <header>
          <p className="eyebrow">{sourceCardName ?? "Library"}</p>
          <h2>Search Library</h2>
          {prompt ? <p>{prompt}</p> : null}
          {allowedCardFilter ? <span>{allowedCardFilter}</span> : null}
          {isMultiPick ? (
            <p>
              Chosen {chosenCount ?? 0} of up to {maxChoices}.
              {(chosenCount ?? 0) > 0 ? (
                <button type="button" onClick={onFinish}>
                  Done
                </button>
              ) : null}
            </p>
          ) : null}
        </header>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by card name, type, or text" />
        <div className="library-search-results">
          {filteredCards.length === 0 ? <p>No matching cards.</p> : null}
          {filteredCards.map((card) => (
            <article className="library-search-card rich" key={card.id}>
              <CardThumb card={card} />
              <CardRowInfo card={card} />
              {destinationChoices?.length ? (
                <div className="library-search-destination-choices">
                  {destinationChoices.map((choice) => (
                    <button key={choice} type="button" onClick={() => onChoose?.(card.id, choice)}>
                      {choice === "graveyard" ? "To Graveyard" : choice === "battlefield" ? "To Battlefield" : "To Hand"}
                    </button>
                  ))}
                </div>
              ) : (
                <button type="button" onClick={() => onChoose?.(card.id)}>
                  {destination === "battlefield"
                    ? "To Battlefield"
                    : destination === "graveyard"
                      ? "To Graveyard"
                      : destination === "library"
                        ? "To Top of Library"
                        : "To Hand"}
                </button>
              )}
            </article>
          ))}
        </div>
      </article>
    </div>
  );
}

// Virtue of Persistence's "put target creature card from a graveyard onto the battlefield under
// your control" — pooled across every player's graveyard (see ruleChoiceView's own comment), so
// each card carries which seat it's actually sitting in, shown as an owner label since the same
// card name could otherwise appear from two different graveyards at once.
// Shared by both graveyard-sourced (Virtue of Persistence's "creature card from a graveyard") and
// battlefield-sourced (Athreos's "another target creature") target choices — same list-and-pick
// shape either way, just a different pool, zone label, and action-button wording.
// Card-art target picker for choices whose legal pool has no battlefield presence to click
// directly (graveyards and libraries aren't rendered per-card in the 3D scene — see
// asBoardTargetingChoice's comment). Reuses VisualCard (previously only wired to the legacy 2D
// board) instead of a plain name-and-button list, so the player can actually read the card they're
// picking the same way they can on the board.
function TargetPickerModal({
  cards,
  prompt,
  sourceCardName,
  actionLabel,
  emptyLabel,
  onClose,
  onChoose
}: {
  cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
  prompt?: string;
  sourceCardName?: string;
  actionLabel: string;
  emptyLabel: string;
  onClose?: () => void;
  onChoose?: (seatId: string, cardId: string) => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={sourceCardName ?? "Choose a target"} onClick={onClose}>
      <article className="library-search-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close target choice">
          x
        </button>
        <header>
          <p className="eyebrow">{sourceCardName ?? "Choose a target"}</p>
          <h2>Choose a Target</h2>
          {prompt ? <p>{prompt}</p> : null}
        </header>
        <div className="target-picker-row">
          {cards.length === 0 ? <p>{emptyLabel}</p> : null}
          {cards.map(({ card, seatId, seatName }) => (
            <div className="target-picker-entry" key={card.id}>
              <VisualCard card={card} compact onClick={() => onChoose?.(seatId, card.id)} />
              <span>{seatName}</span>
              <button type="button" onClick={() => onChoose?.(seatId, card.id)}>
                {actionLabel}
              </button>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}

// "Choose one —" mode picker (Cankerbloom's Destroy Artifact / Destroy Enchantment / Proliferate,
// and any other modal removal-shaped ability) — one button per currently-legal mode, same
// .card-inspector-backdrop + panel pattern as ManualRuleChoiceModal below.
function ModalOptionModal({
  prompt,
  sourceCardName,
  options,
  onChoose
}: {
  prompt?: string;
  sourceCardName?: string;
  options: Array<{ index: number; label: string; card?: VisibleCard }>;
  onChoose?: (index: number) => void;
}) {
  // Card targets get the same art + oracle text view TargetPickerModal uses, instead of a bare name button.
  if (options.some((option) => option.card)) {
    return (
      <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={sourceCardName ?? "Choose a target"}>
        <article className="library-search-modal" onClick={(event) => event.stopPropagation()}>
          <header>
            <p className="eyebrow">{sourceCardName ?? "Choose a target"}</p>
            <h2>Choose a Target</h2>
            {prompt ? <p>{prompt}</p> : null}
          </header>
          <div className="target-picker-row">
            {options.filter((option) => option.card).map((option) => (
              <div className="target-picker-entry" key={option.index}>
                <VisualCard card={option.card!} compact onClick={() => onChoose?.(option.index)} />
                <span>{option.label}</span>
                <button type="button" onClick={() => onChoose?.(option.index)}>
                  Choose
                </button>
              </div>
            ))}
          </div>
          <div className="modal-actions">
            {options.filter((option) => !option.card).map((option) => (
              <button key={option.index} className="inspector-action" type="button" onClick={() => onChoose?.(option.index)}>
                {option.label}
              </button>
            ))}
          </div>
        </article>
      </div>
    );
  }
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={sourceCardName ?? "Choose one"}>
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{sourceCardName ?? "Choose one"}</p>
          <h2>Choose One</h2>
          {prompt ? <p>{prompt}</p> : null}
        </header>
        <div className="modal-actions">
          {options.map((option) => (
            <button key={option.index} className="inspector-action" type="button" onClick={() => onChoose?.(option.index)}>
              {option.label}
            </button>
          ))}
        </div>
      </article>
    </div>
  );
}

// A single-target-player choice (choose_effect_target with spec.zone "player" — currently just a
// direct-damage spell's "target player" mode) — one button per legal player, same
// .card-inspector-backdrop + panel pattern as ModalOptionModal just above.
function PlayerTargetModal({
  prompt,
  sourceCardName,
  players,
  onChoose
}: {
  prompt?: string;
  sourceCardName?: string;
  players: Array<{ seatId: string; seatName: string }>;
  onChoose?: (seatId: string) => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={sourceCardName ?? "Choose a target"}>
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{sourceCardName ?? "Choose a target"}</p>
          <h2>Choose a Target</h2>
          {prompt ? <p>{prompt}</p> : null}
        </header>
        <div className="modal-actions">
          {players.map((player) => (
            <button key={player.seatId} className="inspector-action" type="button" onClick={() => onChoose?.(player.seatId)}>
              {player.seatName}
            </button>
          ))}
        </div>
      </article>
    </div>
  );
}

// "Choose any number of permanents and/or players that have a counter on them" (real Proliferate,
// rule 121.9) — unlike TargetPickerModal's single-click-to-choose interaction, this accumulates a
// selection (checkboxes) and applies it all at once via a Confirm button; choosing zero of anything
// is legal ("any number" includes none), so Confirm is never disabled.
function ProliferateModal({
  prompt,
  sourceCardName,
  cards,
  players,
  onClose,
  onConfirm
}: {
  prompt?: string;
  sourceCardName?: string;
  cards: Array<{ card: VisibleCard; seatId: string; seatName: string }>;
  players: Array<{ seatId: string; seatName: string; countersLabel: string }>;
  onClose?: () => void;
  onConfirm?: (cardIds: string[], playerSeatIds: string[]) => void;
}) {
  const [selectedCardIds, setSelectedCardIds] = useState<Set<string>>(new Set());
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<Set<string>>(new Set());
  const toggleCard = (cardId: string) =>
    setSelectedCardIds((current) => {
      const next = new Set(current);
      if (next.has(cardId)) next.delete(cardId);
      else next.add(cardId);
      return next;
    });
  const togglePlayer = (seatId: string) =>
    setSelectedPlayerIds((current) => {
      const next = new Set(current);
      if (next.has(seatId)) next.delete(seatId);
      else next.add(seatId);
      return next;
    });
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={sourceCardName ?? "Proliferate"} onClick={onClose}>
      <article className="library-look-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close proliferate choice">
          x
        </button>
        <header>
          <p className="eyebrow">{sourceCardName ?? "Proliferate"}</p>
          <h2>Proliferate</h2>
          {prompt ? <p>{prompt}</p> : null}
        </header>
        {players.length > 0 ? (
          <div className="modal-actions" aria-label="Players with counters">
            {players.map((player) => (
              <label key={player.seatId} className="inspector-action">
                <input type="checkbox" checked={selectedPlayerIds.has(player.seatId)} onChange={() => togglePlayer(player.seatId)} />
                {player.seatName} ({player.countersLabel})
              </label>
            ))}
          </div>
        ) : null}
        <div className="target-picker-row">
          {cards.length === 0 && players.length === 0 ? <p>No permanents or players have a counter.</p> : null}
          {cards.map(({ card, seatName }) => (
            <div className="target-picker-entry" key={card.id}>
              <VisualCard card={card} compact selected={selectedCardIds.has(card.id)} onClick={() => toggleCard(card.id)} />
              <span>{seatName}</span>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => onConfirm?.([...selectedCardIds], [...selectedPlayerIds])}>
          Proliferate Selected ({selectedCardIds.size + selectedPlayerIds.size})
        </button>
      </article>
    </div>
  );
}

function ManualRuleChoiceModal({
  choice,
  onClose,
  onPayCumulativeUpkeep,
  onSacrificeSource
}: {
  choice: Extract<RuleChoiceView, { kind: "manual_review" }>;
  onClose?: () => void;
  onPayCumulativeUpkeep?: () => void;
  onSacrificeSource?: () => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`Rules review for ${choice.sourceCardName}`} onClick={onClose}>
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close rules review">
          x
        </button>
        <header>
          <p className="eyebrow">Rules choice</p>
          <h2>{choice.sourceCardName}</h2>
        </header>
        <p>{choice.prompt}</p>
        {choice.isCumulativeUpkeep ? (
          <div className="modal-actions">
            <button className="inspector-action" type="button" onClick={onPayCumulativeUpkeep}>
              Pay {choice.cumulativeUpkeepCost ?? 1}
            </button>
            <button className="inspector-action" type="button" onClick={onSacrificeSource}>
              Sacrifice
            </button>
          </div>
        ) : null}
        <button type="button" onClick={onClose}>Acknowledge</button>
      </article>
    </div>
  );
}

function PriorityStopsModal({
  settings,
  seats,
  meId,
  onClose,
  onTogglePhaseStop,
  onToggleStopOnStackResponse,
  onToggleStopOnAttacked,
  onToggleStopOnTargeted,
  onToggleStopOnChoicePrompt,
  onToggleStopOnOwnTrigger
}: {
  settings: PriorityStopSettings;
  seats: PlayerSeat[];
  /** The viewer's own seat: only that column is "My turn" (a second human, i.e. a friend, is named). */
  meId?: string;
  onClose?: () => void;
  onTogglePhaseStop?: (phase: string, seatIndex: number) => void;
  onToggleStopOnStackResponse?: () => void;
  onToggleStopOnAttacked?: () => void;
  onToggleStopOnTargeted?: () => void;
  onToggleStopOnChoicePrompt?: () => void;
  onToggleStopOnOwnTrigger?: () => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label="Priority stops" onClick={onClose}>
      <article className="library-look-modal priority-stops-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close priority stops">
          x
        </button>
        <header>
          <p className="eyebrow">Priority</p>
          <h2>Priority Stops</h2>
        </header>
        <p>Tick a phase to always get priority there. Everything else auto-passes unless you have a real response to something.</p>
        <div className="priority-stops-grid-wrap">
          <table className="priority-stops-grid">
            <thead>
              <tr>
                <th scope="col">Phase</th>
                {seats.map((seat) => (
                  <th scope="col" key={seat.id}>
                    {isMyStopColumn(seat, meId) ? "My turn" : seat.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TURN_PHASES.map((phase) => (
                <tr key={phase}>
                  <th scope="row">{phase}</th>
                  {seats.map((seat, seatIndex) => (
                    <td key={seat.id}>
                      <input
                        type="checkbox"
                        aria-label={`Stop at ${phase} on ${isMyStopColumn(seat, meId) ? "my turn" : `${seat.name}'s turn`}`}
                        checked={Boolean(settings.phaseStops[stopKey(phase, seatIndex)])}
                        onChange={() => onTogglePhaseStop?.(phase, seatIndex)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="priority-stops-toggles">
          <label>
            <input type="checkbox" checked={settings.stopOnStackResponse} onChange={onToggleStopOnStackResponse} />
            Stop when I have a response to something on the stack
          </label>
          <label>
            <input type="checkbox" checked={settings.stopOnAttacked} onChange={onToggleStopOnAttacked} />
            Stop when I&apos;m attacked
          </label>
          <label>
            <input type="checkbox" checked={settings.stopOnTargeted} onChange={onToggleStopOnTargeted} />
            Stop when I or my permanents are targeted
          </label>
          <label>
            <input type="checkbox" checked={settings.stopOnChoicePrompt !== false} onChange={onToggleStopOnChoicePrompt} />
            Stop when something on the stack is about to ask me to choose (sacrifice, discard, &quot;you may&quot;), so I can respond first
          </label>
          {onToggleStopOnOwnTrigger ? (
            <label>
              <input type="checkbox" checked={Boolean(settings.stopOnOwnTrigger)} onChange={onToggleStopOnOwnTrigger} />
              Stop when one of my own triggered abilities is on the stack and I can respond (e.g. untap Mana Vault before its damage)
            </label>
          ) : null}
        </div>
        <button type="button" onClick={onClose}>Done</button>
      </article>
    </div>
  );
}

function MiracleOfferModal({
  choice,
  onAccept,
  onDecline
}: {
  choice: Extract<RuleChoiceView, { kind: "miracle_offer" }>;
  onAccept?: (faceIndex?: number) => void;
  onDecline?: () => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`Miracle offer for ${choice.sourceCardName}`} onClick={onDecline}>
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">Miracle</p>
          <h2>{choice.sourceCardName}</h2>
        </header>
        <p>{choice.prompt}</p>
        <div className="modal-actions">
          {choice.doorFaces ? (
            choice.doorFaces.map((doorName, faceIndex) => (
              <button key={doorName} className="inspector-action" type="button" onClick={() => onAccept?.(faceIndex)}>
                Cast {doorName} ({choice.miracleCost})
              </button>
            ))
          ) : (
            <button className="inspector-action" type="button" onClick={() => onAccept?.()}>
              Cast for Miracle Cost ({choice.miracleCost})
            </button>
          )}
          <button className="inspector-action" type="button" onClick={onDecline}>
            Decline
          </button>
        </div>
      </article>
    </div>
  );
}

const AGENT_REASONING_PURPOSE_LABELS: Record<string, string> = {
  main_phase: "Main phase",
  declare_attackers: "Declaring attackers",
  priority_response: "Responding to the stack",
  declare_blockers: "Declaring blockers"
};

// A game-log line for the agent chat prompt, tagged with the player it concerns so the model cannot mistake another seat's play for its own.
function taggedChatEvent(event: { message: string; seatId?: string }, seats: PlayerSeat[]): string {
  const name = event.seatId ? seats.find((seat) => seat.id === event.seatId)?.name : undefined;
  return name ? `[${name}] ${event.message}` : event.message;
}

function AgentReasoningModal({
  seat,
  reasoning,
  recentEvents,
  otherSeatNames,
  thinking,
  onClose
}: {
  seat?: PlayerSeat;
  reasoning?: AgentReasoning;
  recentEvents?: string[];
  otherSeatNames?: string[];
  thinking: boolean;
  onClose?: () => void;
}) {
  const seatName = seat?.name ?? "Agent";
  const agentName = seat?.agentName ?? seat?.name ?? "agent";
  // Debug chat: ask the agent why it did something, and tell it what you would have done. Messages marked as lessons are saved on disk and
  // fed back into every agent's prompt in later games.
  const [messages, setMessages] = useState<Array<{ role: "user" | "assistant"; content: string; saved?: boolean }>>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [lessons, setLessons] = useState<AgentLesson[]>([]);
  const [showLessons, setShowLessons] = useState(false);

  useEffect(() => {
    void fetch("/api/agents/lessons")
      .then((response) => response.json())
      .then((data: { lessons?: AgentLesson[] }) => setLessons(data.lessons ?? []))
      .catch(() => undefined);
  }, []);

  // A new decision starts a new conversation.
  useEffect(() => {
    setMessages([]);
    setError(undefined);
  }, [reasoning?.at, seat?.id]);

  async function ask() {
    const text = draft.trim();
    if (!text || !reasoning || busy) return;
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next);
    setDraft("");
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch("/api/agents/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentName,
          seatName,
          otherSeatNames: otherSeatNames ?? [],
          decision: {
            purpose: reasoning.purpose,
            turn: reasoning.turn,
            phase: reasoning.phase,
            situation: reasoning.situation ?? "(the board was not recorded for this decision)",
            options: reasoning.options ?? [],
            chosenId: reasoning.chosenId,
            chosenLabel: reasoning.label,
            reason: reasoning.reason,
            deliberation: reasoning.deliberation
          },
          history: reasoning.history ?? [],
          recentEvents: recentEvents ?? [],
          messages: next.map(({ role, content }) => ({ role, content }))
        })
      });
      const data = (await response.json()) as { reply?: string; error?: string };
      if (!response.ok || !data.reply) throw new Error(data.error ?? "The agent did not answer.");
      setMessages([...next, { role: "assistant", content: data.reply }]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The agent did not answer.");
    } finally {
      setBusy(false);
    }
  }

  async function saveLesson(index: number) {
    const message = messages[index];
    if (!message || !reasoning || message.role !== "user") return;
    try {
      const response = await fetch("/api/agents/lessons", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agentName, purpose: reasoning.purpose, situation: reasoning.situation ?? "", chose: reasoning.label, advice: message.content })
      });
      const data = (await response.json()) as { lessons?: AgentLesson[] };
      setLessons(data.lessons ?? lessons);
      setMessages((current) => current.map((entry, position) => (position === index ? { ...entry, saved: true } : entry)));
    } catch {
      setError("Could not save the lesson.");
    }
  }

  async function removeLesson(id: string) {
    const response = await fetch("/api/agents/lessons?id=" + encodeURIComponent(id), { method: "DELETE" });
    const data = (await response.json()) as { lessons?: AgentLesson[] };
    setLessons(data.lessons ?? []);
  }

  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`${seatName} thinking`} onClick={onClose}>
      <article className="mana-choice-modal" style={{ maxHeight: "90vh", overflowY: "auto", minWidth: "min(640px, 94vw)" }} onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">🧠 Thinking</p>
          <h2>{seatName}</h2>
        </header>
        {thinking ? (
          <p>{seatName} is deciding{reasoning ? " again" : ""}...</p>
        ) : reasoning ? (
          <>
            <p className="agent-reasoning-purpose">{AGENT_REASONING_PURPOSE_LABELS[reasoning.purpose] ?? reasoning.purpose}</p>
            {reasoning.deliberation ? (
              <div className="agent-reasoning-deliberation">
                <p className="agent-reasoning-deliberation-label">Arguing it out</p>
                <p className="agent-reasoning-deliberation-text">{reasoning.deliberation}</p>
              </div>
            ) : null}
            <p className="agent-reasoning-label">Chose: {reasoning.label}</p>
            <p>{reasoning.reason || "No reasoning was given for this decision."}</p>
            {reasoning.options && reasoning.options.length > 1 ? (
              <details>
                <summary>Options it was choosing between ({reasoning.options.length})</summary>
                <ul style={{ margin: "6px 0", paddingLeft: 18 }}>
                  {reasoning.options.map((option) => (
                    <li key={option.id} style={{ fontWeight: option.id === reasoning.chosenId ? 700 : 400 }}>
                      {option.label} — score {option.score}
                      {option.id === reasoning.chosenId ? " (chosen)" : ""}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            <section aria-label="Chat with this agent" style={{ marginTop: 12, borderTop: "1px solid rgba(215,179,90,0.35)", paddingTop: 10 }}>
              <p className="eyebrow">Ask {seatName} about this decision</p>
              {messages.length === 0 ? <p style={{ opacity: 0.75 }}>Ask why it did this, or say what you would have done. Use "Save as lesson" on your own messages to teach the agents for future games.</p> : null}
              {messages.map((message, index) => (
                <div key={index} style={{ margin: "6px 0", padding: "6px 8px", borderRadius: 8, background: message.role === "user" ? "rgba(86,140,214,0.18)" : "rgba(255,255,255,0.06)" }}>
                  <strong>{message.role === "user" ? "You" : seatName}:</strong> {message.content}
                  {message.role === "user" ? (
                    <div>
                      <button type="button" disabled={message.saved} onClick={() => void saveLesson(index)}>
                        {message.saved ? "Saved as lesson ✓" : "Save as lesson"}
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
              {busy ? <p>{seatName} is thinking…</p> : null}
              {error ? <p style={{ color: "#e07a6a" }}>{error}</p> : null}
              <textarea
                value={draft}
                rows={2}
                placeholder="Why did you…? / I would have… because…"
                style={{ width: "100%", boxSizing: "border-box" }}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void ask();
                  }
                }}
              />
              <div className="modal-actions">
                <button className="inspector-action" type="button" disabled={busy || !draft.trim()} onClick={() => void ask()}>
                  Send
                </button>
              </div>
            </section>
          </>
        ) : (
          <p>No decision yet this game.</p>
        )}
        <section aria-label="Saved lessons" style={{ marginTop: 10 }}>
          <button type="button" onClick={() => setShowLessons((current) => !current)}>
            {showLessons ? "Hide" : "Show"} saved lessons ({lessons.length})
          </button>
          {showLessons ? (
            <ul style={{ margin: "6px 0", paddingLeft: 18 }}>
              {lessons.length === 0 ? <li>No lessons saved yet.</li> : null}
              {lessons.map((lesson) => (
                <li key={lesson.id} style={{ marginBottom: 6 }}>
                  <em>{lesson.agentName} · {lesson.chose}:</em> {lesson.advice}{" "}
                  <button type="button" onClick={() => void removeLesson(lesson.id)}>Delete</button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
        <div className="modal-actions">
          <button className="inspector-action" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </article>
    </div>
  );
}

function OptionalTriggerModal({
  choice,
  onAccept,
  onDecline
}: {
  choice: Extract<RuleChoiceView, { kind: "optional_trigger" }>;
  onAccept?: () => void;
  onDecline?: () => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`Optional trigger for ${choice.sourceCardName}`} onClick={onDecline}>
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">You may</p>
          <h2>{choice.sourceCardName}</h2>
        </header>
        <p>{choice.prompt}</p>
        <div className="modal-actions">
          <button className="inspector-action" type="button" onClick={onAccept}>
            Yes
          </button>
          <button className="inspector-action" type="button" onClick={onDecline}>
            No
          </button>
        </div>
      </article>
    </div>
  );
}

// Rule 903.9a: a commander that would go to the graveyard may be put into the command zone
// instead — owner's choice, not automatic. Same shape as OptionalTriggerModal above, just its own
// component since RuleChoiceView keys the two kinds separately.
function CommanderZoneChoiceModal({
  choice,
  onAccept,
  onDecline
}: {
  choice: Extract<RuleChoiceView, { kind: "commander_zone_choice" }>;
  onAccept?: () => void;
  onDecline?: () => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`Command zone choice for ${choice.sourceCardName}`} onClick={onDecline}>
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">Commander in {choice.fromZone ?? "graveyard"}</p>
          <h2>{choice.sourceCardName}</h2>
        </header>
        <p>{choice.prompt}</p>
        <div className="modal-actions">
          <button className="inspector-action" type="button" onClick={onAccept}>
            Move to command zone
          </button>
          <button className="inspector-action" type="button" onClick={onDecline}>
            Leave in {choice.fromZone ?? "graveyard"}
          </button>
        </div>
      </article>
    </div>
  );
}

function DiscardToHandSizeModal({
  choice,
  onConfirm
}: {
  choice: Extract<RuleChoiceView, { kind: "discard_to_hand_size" }>;
  onConfirm?: (cardIds: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);

  function toggle(cardId: string) {
    setSelected((current) => toggleCardSelection(current, cardId, choice.requiredDiscards));
  }

  // No backdrop-dismiss: this discard is a required action (rule 514.2 for the real cleanup-step
  // case; equally mandatory for a reused trigger like Plaguecrafter's discard fallback), not an
  // optional review, so unlike the other rule-choice modals this one has nothing for onClick to call.
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label="Discard a card">
      <article className="mana-choice-modal card-pick-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{choice.sourceCardName ?? "Cleanup step"}</p>
          <h2>{choice.sourceCardName ? "Discard a card" : "Discard to hand size"}</h2>
        </header>
        <p>{choice.prompt}</p>
        <p>
          Selected {selected.length}/{choice.requiredDiscards}
        </p>
        <CardPickGrid cards={choice.hand} selectedIds={selected} onToggle={toggle} label="Cards in your hand" />
        <div className="modal-actions">
          <button
            className="inspector-action"
            type="button"
            disabled={selected.length !== choice.requiredDiscards}
            onClick={() => onConfirm?.(selected)}
          >
            Discard {choice.requiredDiscards} card{choice.requiredDiscards === 1 ? "" : "s"}
          </button>
        </div>
      </article>
    </div>
  );
}

function PutCardsOnLibraryModal({
  choice,
  onConfirm
}: {
  choice: Extract<RuleChoiceView, { kind: "put_cards_on_library" }>;
  onConfirm?: (cardIds: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);

  function toggle(cardId: string) {
    setSelected((current) => toggleCardSelection(current, cardId, choice.requiredCount));
  }

  // No backdrop-dismiss: this is a mandatory part of resolving the source ability (e.g. Aminatou,
  // the Fateshifter's +1), not an optional review — same reasoning as DiscardToHandSizeModal.
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`Put cards on top of library for ${choice.sourceCardName}`}>
      <article className="mana-choice-modal card-pick-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{choice.sourceCardName}</p>
          <h2>Put cards on top of library</h2>
        </header>
        <p>{choice.prompt}</p>
        <p>
          Selected {selected.length}/{choice.requiredCount}
        </p>
        <CardPickGrid cards={choice.hand} selectedIds={selected} onToggle={toggle} label="Cards in your hand" />
        <div className="modal-actions">
          <button
            className="inspector-action"
            type="button"
            disabled={selected.length !== choice.requiredCount}
            onClick={() => onConfirm?.(selected)}
          >
            Put {choice.requiredCount} card{choice.requiredCount === 1 ? "" : "s"} on top
          </button>
        </div>
      </article>
    </div>
  );
}

function ConniveDiscardModal({
  choice,
  onConfirm
}: {
  choice: Extract<RuleChoiceView, { kind: "connive_discard" }>;
  onConfirm?: (cardIds: string[]) => void;
}) {
  const [selected, setSelected] = useState<string | undefined>(undefined);

  // No backdrop-dismiss: connive's discard is a mandatory part of resolving the source ability,
  // not an optional review — same reasoning as PutCardsOnLibraryModal/DiscardToHandSizeModal.
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`${choice.sourceCardName} connives`}>
      <article className="mana-choice-modal card-pick-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{choice.sourceCardName}</p>
          <h2>Connive: choose a card to discard</h2>
        </header>
        <p>{choice.prompt}</p>
        <CardPickGrid cards={choice.hand} selectedIds={selected ? [selected] : []} onToggle={(cardId) => setSelected(cardId)} label="Cards in your hand" />
        <div className="modal-actions">
          <button className="inspector-action" type="button" disabled={!selected} onClick={() => onConfirm?.(selected ? [selected] : [])}>
            Discard
          </button>
        </div>
      </article>
    </div>
  );
}

function ReturnLandToHandModal({
  choice,
  onConfirm
}: {
  choice: Extract<RuleChoiceView, { kind: "return_land_to_hand" }>;
  onConfirm?: (cardIds: string[]) => void;
}) {
  const [selected, setSelected] = useState<string | undefined>(undefined);

  // No backdrop-dismiss: this bounce is a mandatory part of resolving the source land, not an
  // optional review — same reasoning as ConniveDiscardModal.
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`${choice.sourceCardName}: return a land`}>
      <article className="mana-choice-modal card-pick-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{choice.sourceCardName}</p>
          <h2>Return a land to your hand</h2>
        </header>
        <p>{choice.prompt}</p>
        <CardPickGrid cards={choice.lands} selectedIds={selected ? [selected] : []} onToggle={(cardId) => setSelected(cardId)} label="Lands you control" />
        <div className="modal-actions">
          <button className="inspector-action" type="button" disabled={!selected} onClick={() => onConfirm?.(selected ? [selected] : [])}>
            Return to hand
          </button>
        </div>
      </article>
    </div>
  );
}

// The mode checklist of a "choose one or more" spell. Each mode has a count: 0/1 (a checkbox) normally, 0..max when the same mode may be chosen more than once.
// Confirm is enabled only when the total is within [min, max]; the answer is the list of option positions (a repeated mode appears once per pick).
function ModalSetModal({ choice, onConfirm }: { choice: Extract<RuleChoiceView, { kind: "choose_modal_set" }>; onConfirm?: (positions: number[]) => void }) {
  const [counts, setCounts] = useState<number[]>(() => choice.options.map(() => 0));
  const total = counts.reduce((sum, count) => sum + count, 0);
  const valid = total >= choice.min && total <= choice.max;
  const bump = (position: number, delta: number) =>
    setCounts((current) =>
      current.map((count, at) => {
        if (at !== position) return count;
        const next = count + delta;
        const cap = choice.repeatable ? choice.max : 1;
        return next < 0 || next > cap || (delta > 0 && total >= choice.max) ? count : next;
      })
    );
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`${choice.sourceCardName}: choose modes`}>
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{choice.sourceCardName}</p>
          <h2>Choose modes</h2>
        </header>
        <p>{choice.prompt}</p>
        <div className="modal-actions discard-hand-list">
          {choice.options.map((option, position) =>
            choice.repeatable ? (
              <div key={option.index} className="mode-count-row">
                <button type="button" className="inspector-action" aria-label={`Fewer: ${option.label}`} disabled={counts[position] === 0} onClick={() => bump(position, -1)}>-</button>
                <span aria-live="polite">{counts[position]}x</span>
                <button type="button" className="inspector-action" aria-label={`More: ${option.label}`} disabled={total >= choice.max} onClick={() => bump(position, 1)}>+</button>
                <span>{option.label}</span>
              </div>
            ) : (
              <label key={option.index} className="mode-check-row">
                <input type="checkbox" checked={counts[position] === 1} disabled={counts[position] === 0 && total >= choice.max} onChange={() => bump(position, counts[position] === 1 ? -1 : 1)} />
                <span>{option.label}</span>
              </label>
            )
          )}
        </div>
        <p className="muted">
          {total} chosen ({choice.repeatable ? `exactly ${choice.max}` : choice.min === choice.max ? `exactly ${choice.max}` : `at least ${choice.min}, at most ${choice.max}`})
        </p>
        <div className="modal-actions">
          <button className="inspector-action" type="button" disabled={!valid} onClick={() => onConfirm?.(counts.flatMap((count, position) => Array.from({ length: count }, () => position)))}>
            Confirm modes
          </button>
        </div>
      </article>
    </div>
  );
}

function ChoosePermanentToBlinkModal({
  choice,
  onConfirm
}: {
  choice: Extract<RuleChoiceView, { kind: "choose_permanent_to_blink" }>;
  onConfirm?: (cardIds: string[]) => void;
}) {
  const [selected, setSelected] = useState<string | undefined>(undefined);

  // No backdrop-dismiss: this exile-and-return is a mandatory part of resolving the source ability,
  // not an optional review — same reasoning as ReturnLandToHandModal just above.
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`${choice.sourceCardName}: choose a permanent`}>
      <article className="mana-choice-modal card-pick-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{choice.sourceCardName}</p>
          <h2>Exile and return a permanent you own</h2>
        </header>
        <p>{choice.prompt}</p>
        <CardPickGrid cards={choice.permanents} selectedIds={selected ? [selected] : []} onToggle={(cardId) => setSelected(cardId)} label="Permanents you own" />
        <div className="modal-actions">
          <button className="inspector-action" type="button" disabled={!selected} onClick={() => onConfirm?.(selected ? [selected] : [])}>
            Exile and return
          </button>
        </div>
      </article>
    </div>
  );
}

function ChooseCreatureTypeModal({
  choice,
  onChoose
}: {
  choice: Extract<RuleChoiceView, { kind: "choose_creature_type" }>;
  onChoose?: (creatureType: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState(choice.currentChoice ?? "");
  const options = useMemo(
    () => (filter.trim() ? CREATURE_TYPES.filter((type) => type.toLowerCase().includes(filter.trim().toLowerCase())) : CREATURE_TYPES),
    [filter]
  );

  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label="Choose a creature type">
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{choice.sourceCardName}</p>
          <h2>Choose a creature type</h2>
        </header>
        <p>{choice.prompt}</p>
        <input
          type="text"
          placeholder="Search creature types..."
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          autoFocus
        />
        <div className="modal-actions discard-hand-list creature-type-list">
          {options.map((type) => (
            <button
              key={type}
              type="button"
              className="inspector-action"
              aria-pressed={selected === type}
              onClick={() => setSelected(type)}
            >
              {selected === type ? "✓ " : ""}
              {type}
            </button>
          ))}
        </div>
        <div className="modal-actions">
          <button className="inspector-action" type="button" disabled={!selected} onClick={() => onChoose?.(selected)}>
            Confirm {selected || "creature type"}
          </button>
        </div>
      </article>
    </div>
  );
}

const MANA_COLORS: ManaColor[] = ["W", "U", "B", "R", "G"];
const MANA_COLOR_LABELS: Record<ManaColor, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colorless" };

function ChooseColorModal({
  choice,
  onChoose
}: {
  choice: Extract<RuleChoiceView, { kind: "choose_color" }>;
  onChoose?: (color: ManaColor) => void;
}) {
  const options = MANA_COLORS.filter((color) => color !== choice.excludedColor);

  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label="Choose a color">
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{choice.sourceCardName}</p>
          <h2>Choose a color</h2>
        </header>
        <p>{choice.prompt}</p>
        <div className="modal-actions">
          {options.map((color) => (
            <button
              key={color}
              type="button"
              className="inspector-action"
              aria-pressed={choice.currentChoice === color}
              onClick={() => onChoose?.(color)}
            >
              {choice.currentChoice === color ? "✓ " : ""}
              {MANA_COLOR_LABELS[color]}
            </button>
          ))}
        </div>
      </article>
    </div>
  );
}

// Klauth, Unrivaled Ancient's "add X mana in any combination of colors" — a running-total, tap-to-
// add-one-per-color picker (unlike ChooseColorModal's pick-exactly-one), since the whole point is a
// free split across as many colors as the player wants. No cancel/decline — this is a mandatory
// trigger with a fixed X, not a "may" effect (see the targeting banner's own mandatory-gets-no-
// button convention for choose_effect_target).
type DistributableColor = Exclude<ManaColor, "C">;
const DISTRIBUTABLE_COLORS = MANA_COLORS as DistributableColor[];

function DistributeManaModal({
  choice,
  onConfirm
}: {
  choice: Extract<RuleChoiceView, { kind: "distribute_attack_trigger_mana" }>;
  onConfirm?: (distribution: Partial<Record<DistributableColor, number>>) => void;
}) {
  const [distribution, setDistribution] = useState<Partial<Record<DistributableColor, number>>>({});
  const total = DISTRIBUTABLE_COLORS.reduce((sum, color) => sum + (distribution[color] ?? 0), 0);
  const remaining = choice.amount - total;

  const add = (color: DistributableColor) => {
    if (remaining <= 0) return;
    setDistribution((current) => ({ ...current, [color]: (current[color] ?? 0) + 1 }));
  };
  const subtract = (color: DistributableColor) => {
    setDistribution((current) => (current[color] ? { ...current, [color]: current[color]! - 1 } : current));
  };

  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label="Distribute mana">
      <article className="mana-choice-modal" onClick={(event) => event.stopPropagation()}>
        <header>
          <p className="eyebrow">{choice.sourceCardName}</p>
          <h2>Distribute {choice.amount} mana</h2>
        </header>
        <p>{choice.prompt}</p>
        <p>{remaining} remaining</p>
        <div className="modal-actions">
          {DISTRIBUTABLE_COLORS.map((color) => (
            <button key={color} type="button" className="inspector-action" onClick={() => add(color)} disabled={remaining <= 0}>
              +1 {MANA_COLOR_LABELS[color]} ({distribution[color] ?? 0})
            </button>
          ))}
        </div>
        <div className="modal-actions">
          {DISTRIBUTABLE_COLORS.filter((color) => distribution[color]).map((color) => (
            <button key={color} type="button" className="inspector-action" onClick={() => subtract(color)}>
              -1 {MANA_COLOR_LABELS[color]}
            </button>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" className="inspector-action" disabled={remaining !== 0} onClick={() => onConfirm?.(distribution)}>
            Confirm
          </button>
        </div>
      </article>
    </div>
  );
}

function OrderTriggersModal({
  choice,
  onChoose,
  onClose
}: {
  choice: Extract<RuleChoiceView, { kind: "order_triggers" }>;
  onChoose?: (sourceCardId: string) => void;
  onClose?: () => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label="Order phase triggers" onClick={onClose}>
      <article className="library-search-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close trigger order">
          x
        </button>
        <header>
          <p className="eyebrow">Phase triggers</p>
          <h2>Choose Order</h2>
          <p>{choice.prompt}</p>
          {choice.orderedTriggers.length > 0 ? <span>Chosen: {choice.orderedTriggers.map((trigger) => trigger.sourceCardName).join(" -> ")}</span> : null}
        </header>
        <div className="library-search-results">
          {choice.triggers.map((trigger) => (
            <article className="library-search-card" key={trigger.sourceCardId}>
              <div>
                <strong>{trigger.sourceCardName}</strong>
                <span>{trigger.text}</span>
              </div>
              <button type="button" onClick={() => onChoose?.(trigger.sourceCardId)}>Next</button>
            </article>
          ))}
        </div>
      </article>
    </div>
  );
}

function MyriadSearchModal({
  cards,
  onClose,
  onChoose
}: {
  cards: VisibleCard[];
  onClose?: () => void;
  onChoose?: (cardIds: string[]) => void;
}) {
  const availableTypes = basicLandTypeOrder.filter((type) => cards.some((card) => cardBasicLandTypes(card).includes(type)));
  const [selectedType, setSelectedType] = useState(availableTypes[0] ?? "Plains");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const filteredCards = cards.filter((card) => cardBasicLandTypes(card).includes(selectedType));
  const canConfirm = selectedIds.length > 0 && selectedIds.length <= 2;

  function toggleCard(cardId: string) {
    setSelectedIds((current) => {
      if (current.includes(cardId)) return current.filter((id) => id !== cardId);
      if (current.length >= 2) return current;
      return [...current, cardId];
    });
  }

  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label="Resolve Myriad Landscape" onClick={onClose}>
      <article className="library-search-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close Myriad Landscape search">
          x
        </button>
        <header>
          <p className="eyebrow">Myriad Landscape</p>
          <h2>Choose Basic Lands</h2>
        </header>
        <div className="mode-switch" role="group" aria-label="Basic land type">
          {availableTypes.map((type) => (
            <button
              className={selectedType === type ? "selected" : ""}
              key={type}
              type="button"
              onClick={() => {
                setSelectedType(type);
                setSelectedIds([]);
              }}
            >
              {type}
            </button>
          ))}
        </div>
        <div className="library-search-results">
          {filteredCards.length === 0 ? <p>No matching basic lands.</p> : null}
          {filteredCards.map((card) => (
            <article className={`library-search-card rich ${selectedIds.includes(card.id) ? "selected" : ""}`} key={card.id}>
              <CardThumb card={card} />
              <div>
                <strong>{card.name}</strong>
                <span>{card.typeLine}</span>
              </div>
              <button type="button" onClick={() => toggleCard(card.id)}>
                {selectedIds.includes(card.id) ? "Selected" : "Select"}
              </button>
            </article>
          ))}
        </div>
        <button type="button" disabled={!canConfirm} onClick={() => onChoose?.(selectedIds)}>
          Put Selected Onto Battlefield Tapped
        </button>
      </article>
    </div>
  );
}

function BasicLandFetchModal({
  sourceCardName,
  cards,
  onClose,
  onChoose
}: {
  sourceCardName: string;
  cards: VisibleCard[];
  onClose?: () => void;
  onChoose?: (cardId: string) => void;
}) {
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`Resolve ${sourceCardName}`} onClick={onClose}>
      <article className="library-search-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label={`Close ${sourceCardName} search`}>
          x
        </button>
        <header>
          <p className="eyebrow">{sourceCardName}</p>
          <h2>Choose Basic Land</h2>
        </header>
        <div className="library-search-results">
          {cards.length === 0 ? <p>No basic lands found.</p> : null}
          {cards.map((card) => (
            <article className="library-search-card rich" key={card.id}>
              <CardThumb card={card} />
              <div>
                <strong>{card.name}</strong>
                <span>{card.typeLine}</span>
              </div>
              <button type="button" onClick={() => onChoose?.(card.id)}>
                Put Onto Battlefield Tapped
              </button>
            </article>
          ))}
        </div>
      </article>
    </div>
  );
}

const basicLandTypeOrder = ["Plains", "Island", "Swamp", "Mountain", "Forest", "Wastes"];

function cardBasicLandTypes(card: VisibleCard) {
  return basicLandTypeOrder.filter((type) => card.name === type || card.typeLine.includes(type));
}

function parseLoyaltyAbilities(oracleText: string) {
  return oracleText
    .split("\n")
    .map((line) => line.trim())
    .map((line) => {
      const match = line.match(/^([+\u2212-]?\d+):\s*(.+)$/);
      if (!match) return undefined;
      return {
        cost: Number.parseInt(match[1].replace("\u2212", "-"), 10),
        text: match[2]
      };
    })
    .filter((ability): ability is { cost: number; text: string } => Boolean(ability && Number.isFinite(ability.cost) && ability.text));
}

function formatLoyaltyCost(cost: number) {
  return cost > 0 ? `+${cost}` : `${cost}`;
}

// Mirrors AppFlow.tsx's canCastAtInstantSpeed — used only to decide whether to show a "Cast from
// Exile" button during an open response window (a sorcery sitting in exile still isn't castable
// there, only an instant/flash card is). flashGranted mirrors AppFlow's seatHasFlashGrant (a
// battlefield Vedalken Orrery/Leyline of Anticipation) — without it this button would stay hidden
// for a card AppFlow's own respondWithCard would actually allow.
function canCastAtInstantSpeed(card: VisibleCard, flashGranted = false) {
  return card.typeLine.includes("Instant") || /\bflash\b/i.test(card.oracleText) || flashGranted;
}

function seatHasFlashGrant(seat: PlayerSeat | undefined) {
  if (!seat) return false;
  return seat.board.battlefield.some(
    (card) => /as though (it|they) had flash/i.test(card.oracleText) || /any time you could cast an instant/i.test(card.oracleText)
  );
}

function FallbackLargeCard({ card }: { card: VisibleCard }) {
  return (
    <div className="card-inspector-fallback">
      <strong>{card.name}</strong>
      <span>{card.typeLine}</span>
      <p>{card.oracleText}</p>
      {card.power && card.toughness ? <em>{effectivePower(card)}/{effectiveToughness(card)}</em> : null}
    </div>
  );
}

function BlockChoiceModal({
  choice,
  selectedBlockerIds,
  onToggle,
  onConfirm,
  onPass
}: {
  choice: BlockChoiceView;
  selectedBlockerIds: string[];
  onToggle?: (blockerCardId: string) => void;
  onConfirm?: () => void;
  onPass?: () => void;
}) {
  const selectedCount = selectedBlockerIds.length;
  return (
    <aside className="block-assign-panel" role="dialog" aria-label="Choose blockers">
      <header>
        <p className="eyebrow">Blockers</p>
        <h2>
          {choice.attackerName} attacks with {choice.attackingCard.name} ({effectivePowerText(choice.attackingCard)})
        </h2>
      </header>
      <div className="block-assign-actions">
        <button className="inspector-action block-confirm" type="button" onClick={onConfirm} disabled={selectedCount === 0}>
          {selectedCount === 0 ? "Confirm (no blocks)" : `Confirm ${selectedCount} Blocker${selectedCount === 1 ? "" : "s"}`}
        </button>
        <button className="inspector-action" type="button" onClick={onPass}>
          Do Not Block
        </button>
      </div>
      {choice.blockers.length > 0 ? (
        <>
          <p className="block-assign-hint">
            Tap creatures to add them as blockers{selectedCount > 1 ? " — first tapped takes damage first" : ""}.
          </p>
          <div className="block-assign-list">
            {choice.blockers.map((card) => {
              const order = selectedBlockerIds.indexOf(card.id);
              const selected = order >= 0;
              return (
                <button
                  key={card.id}
                  type="button"
                  className={`block-assign-card ${selected ? "selected" : ""}`}
                  onClick={() => onToggle?.(card.id)}
                >
                  {selected ? <span className="block-assign-order">{order + 1}</span> : null}
                  <span className="block-assign-name">{card.name}{card.stackCount && card.stackCount > 1 ? ` x${card.stackCount}${card.stackSelected ? ` (${card.stackSelected} picked)` : ""}` : ""}</span>
                  <span className="block-assign-stats">{effectivePowerText(card)}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <p className="block-assign-hint">No legal blockers are available.</p>
      )}
    </aside>
  );
}

// Surfaces why a creature can't currently attack/tap — the engine itself always enforces this
// correctly (see canAttack/legalAttackActions in AppFlow.tsx), but nothing in the UI ever told a
// human *why* a just-played creature was sitting idle, which reads as the game "not knowing" about
// summoning sickness even though it's tracked and enforced under the hood.
export interface IncomingAttackView {
  attackers: Array<{ card: VisibleCard; attackerName: string; targetName: string; count: number }>;
  creatureCount: number;
  totalPower: number;
}

/** Everything currently attacking the local player or one of their permanents. */
export function incomingAttackView(session: GameSession): IncomingAttackView | undefined {
  const human = hostHumanSeat(session.seats);
  if (!human) return undefined;
  const protectedTargets = new Map<string, string>([[human.id, "you"]]);
  for (const card of human.board.battlefield) protectedTargets.set(card.id, card.name);
  const attackers = session.seats.flatMap((seat) => seat.id === human.id ? [] : seat.board.battlefield.flatMap((card) => {
    const targetName = card.attacking && card.attackTargetId ? protectedTargets.get(card.attackTargetId) : undefined;
    return targetName ? [{ card, attackerName: seat.name, targetName, count: Math.max(1, card.stackCount ?? 1) }] : [];
  }));
  if (attackers.length === 0) return undefined;
  return {
    attackers,
    creatureCount: attackers.reduce((sum, attack) => sum + attack.count, 0),
    totalPower: attackers.reduce((sum, attack) => sum + Math.max(0, effectivePower(attack.card)) * attack.count, 0)
  };
}

function IncomingAttackBanner({ view }: { view: IncomingAttackView }) {
  const names = view.attackers.map(({ card, targetName, count }) => `${card.name}${count > 1 ? ` x${count}` : ""} → ${targetName}`);
  return (
    <aside className="incoming-attack-banner" role="status" aria-live="assertive" aria-label="Incoming attack">
      <strong>Incoming attack: {view.creatureCount} creature{view.creatureCount === 1 ? "" : "s"} ({view.totalPower} power)</strong>
      <span>{names.join(" · ")}</span>
    </aside>
  );
}

function battlefieldStatusText(card: VisibleCard): string {
  const parts: string[] = [];
  if (card.tapped) parts.push("Tapped");
  if (isSummoningSick(card)) parts.push("Summoning sick");
  if (card.attacking) parts.push("Attacking");
  if (card.blocking) parts.push("Blocking");
  if (card.chosenCreatureType) parts.push(`Chosen type: ${card.chosenCreatureType}`);
  if (card.chosenColor) parts.push(`Chosen color: ${card.chosenColor}`);
  return parts.join(", ");
}

function effectivePowerText(card: VisibleCard) {
  return card.power !== undefined && card.toughness !== undefined ? `${effectivePower(card)}/${effectiveToughness(card)}` : card.typeLine;
}

function ZoneViewerModal({
  seat,
  zone,
  turn,
  hasOpenResponseWindow,
  onClose,
  onInspect,
  onMoveToHand,
  onCastFromExile,
  onCastFromGraveyard,
  onActivateGraveyardAbility
}: {
  seat?: PlayerSeat;
  zone: TableZone;
  turn: number;
  hasOpenResponseWindow: boolean;
  onClose?: () => void;
  onInspect?: (card: VisibleCard) => void;
  onMoveToHand?: (cardId: string) => void;
  onCastFromExile?: (cardId: string) => void;
  onCastFromGraveyard?: (cardId: string) => void;
  onActivateGraveyardAbility?: (cardId: string) => void;
}) {
  // Cards in your own graveyard you may cast from there right now (flashback, Gravecrawler's standing
  // permission, a Zul Ashur grant). Sorcery-speed casts only while no response window is open; the cast itself
  // re-checks timing and mana.
  const graveyardCastFor = (card: VisibleCard) =>
    seat?.kind === "human" && zone === "graveyard" && !hasOpenResponseWindow
      ? graveyardCastPermission(card, { seatId: seat.id, turn, controllerBattlefield: seat.board.battlefield })
      : undefined;
  const cards = zone === "graveyard" ? (seat?.board.graveyard ?? []) : (seat?.board.exile ?? []);
  const title = zone === "graveyard" ? "Graveyard" : "Exile";
  const canReturnToHand = seat?.kind === "human" && zone === "graveyard" && Boolean(onMoveToHand);
  // Impulse-draw/steal-and-play effects (see zoneEffects.ts) grant temporary or indefinite
  // permission to cast a card straight out of exile — only the seat that was granted it, only
  // while any time limit hasn't expired, and only an instant/flash card if a response window is
  // currently open (main-phase casting has no speed restriction).
  const canCastFromExile = (card: VisibleCard) =>
    seat?.kind === "human" &&
    zone === "exile" &&
    card.exiledPlayableBySeatId === seat.id &&
    (card.exiledPlayableUntilTurn === undefined || turn <= card.exiledPlayableUntilTurn) &&
    (!hasOpenResponseWindow || canCastAtInstantSpeed(card, seatHasFlashGrant(seat)));

  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`${seat?.name ?? "Player"} ${title}`} onClick={onClose}>
      <article className="library-search-modal" onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label={`Close ${title}`}>
          x
        </button>
        <header>
          <p className="eyebrow">{seat?.name ?? "Player"}</p>
          <h2>{title}</h2>
          <p>{cards.length} card{cards.length === 1 ? "" : "s"}</p>
        </header>
        <div className="library-search-results">
          {cards.length === 0 ? <p>No cards in {title.toLowerCase()}.</p> : null}
          {cards.map((card) => (
            <article className={`library-search-card rich ${canCastFromExile(card) ? "castable" : ""}`} key={card.id}>
              <CardThumb card={card} />
              <CardRowInfo card={card} playableNote={zone === "exile" && card.exiledPlayableBySeatId === seat?.id ? exilePlayableNote(card, turn) : undefined} />
              <button type="button" onClick={() => onInspect?.(card)}>Inspect</button>
              {canReturnToHand ? <button type="button" onClick={() => onMoveToHand?.(card.id)}>To Hand</button> : null}
              {canCastFromExile(card) ? <button type="button" onClick={() => onCastFromExile?.(card.id)}>Cast</button> : null}
              {title.toLowerCase().includes("graveyard") && parseGraveyardReturnAbility(card.oracleText) ? (
                <button type="button" onClick={() => onActivateGraveyardAbility?.(card.id)}>
                  Return {parseGraveyardReturnAbility(card.oracleText)?.costManaText}
                </button>
              ) : null}
              {graveyardCastFor(card) ? (
                <button type="button" onClick={() => onCastFromGraveyard?.(card.id)}>
                  {graveyardCastFor(card)?.kind === "flashback" ? `Flashback ${graveyardCastFor(card)?.costText ?? ""}`.trim() : "Cast"}
                </button>
              ) : null}
            </article>
          ))}
        </div>
      </article>
    </div>
  );
}

// Shared pieces of a "pick a card from a list" row: a card-art thumbnail (hover to enlarge) and the cost,
// type line and full rules text, so a search/exile list shows what each card does, not only its name.
function CardThumb({ card }: { card: VisibleCard }) {
  const hover = cardHoverHandlers(card);
  return card.imageUris?.normal ? <img className="card-thumb" src={card.imageUris.normal} alt={card.name} {...hover} /> : <div className="card-thumb-fallback" {...hover}><FallbackHandCard card={card} /></div>;
}

// The enlarged hand-card preview (the .hand-hover-preview popup rendered by ThreeGameTable) is driven by a window event so ANY card list — graveyard,
// exile, library search, scry/look-at-top, choice prompts — can show it with the same component, size and position as the hand.
export const CARD_HOVER_EVENT = "mtg-card-hover";
export function cardHoverHandlers(card: VisibleCard) {
  return {
    onMouseEnter: () => {
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(CARD_HOVER_EVENT, { detail: { card } }));
    },
    onMouseLeave: () => {
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(CARD_HOVER_EVENT, { detail: { leaveId: card.id } }));
    }
  };
}

// A grid of card-art tiles for "choose cards" prompts (hand discards, put back, bounce, blink): each tile is a button with the same selection semantics the
// old name-only buttons had (aria-pressed), the shared hover preview (mouse and keyboard focus), and the card name always printed under the art.
function CardPickGrid({ cards, selectedIds, onToggle, label }: { cards: VisibleCard[]; selectedIds: string[]; onToggle: (cardId: string) => void; label: string }) {
  const options = cardPickOptions(cards, selectedIds);
  return (
    <div className="card-pick-grid" role="group" aria-label={label}>
      {cards.map((card, index) => {
        const option = options[index];
        const hover = cardHoverHandlers(card);
        return (
          <button key={card.id} type="button" className={`card-pick${option.selected ? " selected" : ""}`} aria-pressed={option.selected} aria-label={option.ariaLabel} title={option.detail || option.name} onClick={() => onToggle(card.id)} onFocus={hover.onMouseEnter} onBlur={hover.onMouseLeave}>
            <CardThumb card={card} />
            <span className="card-pick-name">{option.selected ? "✓ " : ""}{option.name}</span>
          </button>
        );
      })}
    </div>
  );
}

function CardRowInfo({ card, playableNote }: { card: VisibleCard; playableNote?: string }) {
  return (
    <div>
      <strong>{card.name}</strong>
      <span>{[card.manaCost, card.typeLine].filter(Boolean).join(" · ")}</span>
      {card.power !== undefined ? <span>{card.power}/{card.toughness}</span> : null}
      {card.oracleText ? <span className="card-oracle">{card.oracleText}</span> : null}
      {playableNote ? <span className="exile-playable-note">{playableNote}</span> : null}
    </div>
  );
}

function exilePlayableNote(card: VisibleCard, turn: number) {
  if (card.exiledPlayableUntilTurn !== undefined && turn > card.exiledPlayableUntilTurn) return undefined;
  return card.exiledPlayableUntilTurn === undefined ? "You may cast this from exile." : card.exiledPlayableUntilTurn === turn ? "You may cast this from exile until end of turn." : `You may cast this from exile through turn ${card.exiledPlayableUntilTurn}.`;
}

// Always-visible reminder of cards the human can currently cast or play from exile (Count on Luck, impulse draw,
// "exile ... you may cast it"): without it they just vanish into the exile pile and are easy to forget.
function ExilePlayableTray({ seat, turn, onCast, onInspect }: { seat?: PlayerSeat; turn: number; onCast?: (cardId: string) => void; onInspect?: (card: VisibleCard) => void }) {
  if (!seat || seat.kind !== "human") return null;
  const playable = (seat.board.exile ?? []).filter(
    (card) => card.exiledPlayableBySeatId === seat.id && (card.exiledPlayableUntilTurn === undefined || turn <= card.exiledPlayableUntilTurn)
  );
  if (playable.length === 0) return null;
  return (
    <aside className="exile-tray" aria-label="Playable from exile">
      <h3>Playable from exile</h3>
      {playable.map((card) => (
        <div className="exile-tray-card" key={card.id}>
          <button className="exile-tray-thumb" type="button" onClick={() => onInspect?.(card)} title="Inspect">
            <CardThumb card={card} />
          </button>
          <div>
            <strong>{card.name}</strong>
            <span>{[card.manaCost, card.typeLine].filter(Boolean).join(" · ")}</span>
            <span>{exilePlayableNote(card, turn)}</span>
          </div>
          <button type="button" onClick={() => onCast?.(card.id)}>Cast</button>
        </div>
      ))}
    </aside>
  );
}

// Rule 111.7-111.9: emblems are public and last the rest of the game, so every player can read every seat's: which planeswalker made it and what
// each of its abilities says (an emblem with several abilities keeps one per line).
function EmblemInspector({ seat, onClose }: { seat: PlayerSeat | undefined; onClose: () => void }) {
  const emblems = seat?.emblems ?? [];
  return (
    <div className="card-inspector-backdrop" role="dialog" aria-modal="true" aria-label={`${seat?.name ?? "Player"}'s emblems`} onClick={onClose}>
      <article className="card-inspector" style={{ gridTemplateColumns: "1fr", maxWidth: 560 }} onClick={(event) => event.stopPropagation()}>
        <button className="card-inspector-close" type="button" onClick={onClose} aria-label="Close emblems">
          x
        </button>
        <div className="card-inspector-detail">
          <p className="eyebrow">Emblems</p>
          <h2>{seat?.name ?? "Player"}</h2>
          <span>An emblem lasts for the rest of the game and cannot be removed.</span>
          {emblems.length === 0 ? <p>No emblems.</p> : null}
          {emblems.map((emblem) => (
            <section key={emblem.id} aria-label={`Emblem from ${emblem.sourceName}`} style={{ marginTop: "0.8rem" }}>
              <strong>Emblem from {emblem.sourceName}</strong>
              {emblem.oracleText.split("\n").map((line, index) => (
                <p key={index}>{line}</p>
              ))}
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}

function FallbackHandCard({ card }: { card: VisibleCard }) {
  return (
    <div className="three-hand-fallback">
      <strong>{card.name}</strong>
      <span>{card.typeLine}</span>
    </div>
  );
}

function rebuildDynamicScene(
  group: THREE.Group | null,
  session: GameSession,
  selectedCardId: string | undefined,
  cardMeshesRef: MutableRefObject<THREE.Object3D[]>,
  showCommanderDamage: boolean
) {
  if (!group) return;
  disposeSceneChildren(group);
  group.clear();
  cardMeshesRef.current = [];
  cardObjectsById.clear();

  // Where every NON-attached permanent on the table lands, across all seats, computed up front: an Aura
  // or Equipment is tucked against the permanent it's attached to, and that permanent can belong to a
  // different seat than the attachment's own controller (Kenrith's Transformation on an opponent's
  // creature) — a per-seat map can't see across seats.
  const isTuckedAttachment = (card: VisibleCard) => (isEquipment(card) || isAura(card)) && Boolean(card.attachedToId);
  const resolvedBattlefieldPositions = new Map<string, { x: number; z: number }>();
  // Facing (the host's seat rotation) and tapped state of each host, so an attachment sits the same way up as what it's on —
  // an Aura on an opponent's creature used to render upside down (controller's rotation, not the host's).
  const hostOrientation = new Map<string, { rot: number; tapped: boolean }>();
  const human = hostHumanSeat(session.seats);
  const humanAttackTargets = new Set(human ? [human.id, ...human.board.battlefield.map((card) => card.id)] : []);
  session.seats.forEach((seat, seatIndex) => {
    const seatArea = PLAYER_AREAS[seatIndex] ?? PLAYER_AREAS[0];
    for (const card of seat.board.battlefield) {
      if (isTuckedAttachment(card)) continue;
      resolvedBattlefieldPositions.set(card.id, card.battlefieldPosition ?? defaultBattlefieldPosition(seatArea, card, seat.board.battlefield));
      hostOrientation.set(card.id, { rot: seatArea.rot, tapped: Boolean(card.tapped) });
    }
  });

  session.seats.forEach((seat, index) => {
    const area = PLAYER_AREAS[index] ?? PLAYER_AREAS[0];
    addBattlefieldArea(group, area, seat.kind === "human");
    const commanderSlot = zoneStripPosition(area, 0);
    const librarySlot = zoneStripPosition(area, 1);
    const graveyardSlot = zoneStripPosition(area, 2);
    const exileSlot = zoneStripPosition(area, 3);
    addZonePile(group, "Deck", seat.zones.library, librarySlot.x, librarySlot.z, area.rot);
    addZonePile(group, "Grave", seat.zones.graveyard, graveyardSlot.x, graveyardSlot.z, area.rot, cardMeshesRef, seat.id, "graveyard");
    addZonePile(group, "Exile", seat.zones.exile, exileSlot.x, exileSlot.z, area.rot, cardMeshesRef, seat.id, "exile");

    if (seat.board.commander) {
      addCard(group, seat.board.commander, seat.id, "command", commanderSlot.x, commanderSlot.z, area.rot, selectedCardId, cardMeshesRef);
    }

    // An attached Equipment or Aura is tucked against the permanent it's attached to instead of getting
    // its own independent grid slot, so it's obvious what it's on (reported live for Kenrith's
    // Transformation, an Aura that previously sat in a separate slot with nothing linking it to the
    // enchanted creature). Everything else is rendered first at its position from
    // resolvedBattlefieldPositions; attachments then render at a small fixed offset from their target's
    // spot — Equipment to its right, Auras to its left so the two never overlap. Falls back to the
    // normal independent slot if the target's position wasn't found (shouldn't happen — attachedToId is
    // already cleared once its target leaves the battlefield).
    const attachedEquipmentByTarget = new Map<string, VisibleCard[]>();
    const unattachedCards: VisibleCard[] = [];
    for (const card of seat.board.battlefield) {
      const attachedTo = isTuckedAttachment(card) ? card.attachedToId : undefined;
      if (attachedTo) {
        const siblings = attachedEquipmentByTarget.get(attachedTo) ?? [];
        siblings.push(card);
        attachedEquipmentByTarget.set(attachedTo, siblings);
      } else {
        unattachedCards.push(card);
      }
    }

    unattachedCards.forEach((card) => {
      const point = resolvedBattlefieldPositions.get(card.id) ?? card.battlefieldPosition ?? defaultBattlefieldPosition(area, card, seat.board.battlefield);
      const incoming = seat.id !== human?.id && Boolean(card.attacking && card.attackTargetId && humanAttackTargets.has(card.attackTargetId));
      addCard(group, card, seat.id, "battlefield", point.x, point.z, area.rot, selectedCardId, cardMeshesRef, undefined, undefined, incoming);
    });

    attachedEquipmentByTarget.forEach((equipmentCards, targetId) => {
      const targetPoint = resolvedBattlefieldPositions.get(targetId);
      // Attachments lie BEHIND their host (lower height, peeking out sideways: Auras left, Equipment right) so they never cut through it or flicker against it (attachmentLayout.ts)
      const sideCount = { left: equipmentCards.filter((c) => isAura(c)).length, right: equipmentCards.filter((c) => !isAura(c)).length };
      const sideSeen = { left: 0, right: 0 };
      equipmentCards.forEach((card) => {
        const side = isAura(card) ? "left" : "right";
        const place = attachmentLayout(sideCount[side], sideSeen[side]++, side);
        const point = targetPoint
          ? { x: targetPoint.x + place.dx, z: targetPoint.z + place.dz }
          : card.battlefieldPosition ?? defaultBattlefieldPosition(area, card, seat.board.battlefield);
        const host = card.attachedToId ? hostOrientation.get(card.attachedToId) : undefined;
        const incoming = seat.id !== human?.id && Boolean(card.attacking && card.attackTargetId && humanAttackTargets.has(card.attackTargetId));
        addCard(group, card, seat.id, "battlefield", point.x, point.z, host?.rot ?? area.rot, selectedCardId, cardMeshesRef, host?.tapped, targetPoint ? { y: place.y, renderOrder: place.renderOrder } : undefined, incoming);
      });
    });

    // Life total (plus hand count) as a small 3D plate near the table's center, in this seat's own
    // quadrant direction — explicitly requested as "a 3D object like the card counter for the
    // library, graveyard and exile pile" (addLifeTotalPlate's own comment covers the tradeoff this
    // reintroduces relative to a screen-space overlay). A full-width per-seat plate on the table
    // surface was tried and removed once already for a similar "bothered by the camera" report; kept
    // small and clustered at center this time to keep any perspective skew as minor as possible.
    addLifeTotalPlate(group, seat, area.x > 0 ? 0.38 : -0.38, area.z > 0 ? 0.27 : -0.27, showCommanderDamage, cardMeshesRef, {
      monarch: session.monarchSeatId === seat.id,
      initiative: session.initiativeSeatId === seat.id,
      emblems: seat.emblems?.length ?? 0
    }, area.rot);
  });
}

function addBattlefieldArea(
  group: THREE.Group,
  area: (typeof PLAYER_AREAS)[number],
  active: boolean
) {
  const width = area.maxX - area.minX;
  const depth = area.maxZ - area.minZ;
  const geometry = new THREE.PlaneGeometry(width, depth);
  const material = new THREE.MeshBasicMaterial({
    color: active ? "#24452e" : "#1a3523",
    transparent: true,
    opacity: active ? 0.34 : 0.22,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((area.minX + area.maxX) / 2, 0.015, (area.minZ + area.maxZ) / 2);
  group.add(mesh);

  const border = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(width, depth)),
    new THREE.LineBasicMaterial({ color: active ? "#f4c95d" : "#61745c", transparent: true, opacity: active ? 0.9 : 0.55 })
  );
  border.rotation.x = -Math.PI / 2;
  border.position.copy(mesh.position);
  border.position.y = 0.025;
  group.add(border);
}

// Groups a permanent into one of three rendering bands: lands read as "mana base" and creatures/
// planeswalkers read as "board state," which is what a player actually scans for at a glance — see
// defaultBattlefieldPosition for how each band is laid out.
function battlefieldCardCategory(card: VisibleCard): "land" | "creature" | "other" {
  if (card.typeLine.includes("Land")) return "land";
  if (card.typeLine.includes("Creature") || card.typeLine.includes("Planeswalker")) return "creature";
  return "other";
}

// A Commander board routinely grows past what a static 5-wide/2-row grid can hold without overlap —
// this used to be papered over by hard-capping rendering at 12 permanents (see git history), which
// made anything beyond that literally invisible and unclickable rather than just cramped. Instead,
// grow the column count (and shrink row spacing) with the actual permanent count so everything still
// gets a mesh and a screen position, even if cards sit closer together once a board gets very wide.
// minX/maxX/edgeZ/dir/depth describe an arbitrary sub-rectangle (a "band") rather than the whole
// player area, so defaultBattlefieldPosition can carve the area into per-role bands below.
// spreadWide (the land band's own bandGridPosition call below) skips the sqrt clustering formula
// and just uses every column the available width allows before wrapping to a second row — the
// square-ish cluster the sqrt formula produces makes sense for the creature/artifact bands sitting
// in a comparatively deep area, but the land strip is shallow and wide (landDepth is only 40% of a
// player's total depth) and was piling lands up 3-4 to a column, with mostly-empty width beside
// them, well before it needed to (reported live as lands "clipping through" other permanents).
function bandGridPosition(minX: number, maxX: number, edgeZ: number, dir: 1 | -1, depth: number, cardIndex: number, totalCards: number, spreadWide = false) {
  const availableWidth = Math.max(0.1, maxX - minX);
  const availableDepth = Math.max(0.1, depth);
  const maxColumnsByWidth = Math.max(1, Math.floor(availableWidth / 0.85) + 1);
  const columns = spreadWide ? Math.min(maxColumnsByWidth, Math.max(1, totalCards)) : Math.min(maxColumnsByWidth, Math.max(2, Math.ceil(Math.sqrt(Math.max(1, totalCards) * 2.2))));
  const rows = Math.max(1, Math.ceil(totalCards / columns));
  const xStep = columns > 1 ? Math.min(1.15, availableWidth / (columns - 1)) : 0;
  const zStep = rows > 1 ? Math.min(1.25, availableDepth / (rows - 1)) : 0;

  const col = cardIndex % columns;
  const row = Math.floor(cardIndex / columns);
  const x = THREE.MathUtils.clamp(minX + col * xStep, minX, maxX);
  const farZ = edgeZ + dir * availableDepth;
  const z = THREE.MathUtils.clamp(edgeZ + row * dir * zStep, Math.min(edgeZ, farZ), Math.max(edgeZ, farZ));
  return { x, z };
}

// Auto-arranges a player's permanents by role instead of raw play order, so lands sit as a strip
// along this player's own near edge (their mana base — least urgent to track), creatures and
// planeswalkers sit front-and-center toward the table's middle (the board state a player actually
// needs to read at a glance), and artifacts/enchantments flank them on the left/right rather than
// mixing into either — mirroring how a player organizes a real tabletop board. Only used for
// permanents that have never been manually dragged (battlefieldPosition undefined); once a player
// drags a card, that explicit position always wins over this, for every seat including agents.
function defaultBattlefieldPosition(area: (typeof PLAYER_AREAS)[number], card: VisibleCard, battlefield: VisibleCard[]) {
  const category = battlefieldCardCategory(card);
  const sameCategory = battlefield.filter((item) => battlefieldCardCategory(item) === category);
  const cardIndex = Math.max(0, sameCategory.findIndex((item) => item.id === card.id));
  const totalInCategory = sameCategory.length;

  // outerZ is this player's own near edge (where lands live); innerZ is the far edge toward the
  // table's middle (where creatures/planeswalkers live) — rot flips which raw Z value that is.
  const outerZ = area.rot === 0 ? area.maxZ - 0.55 : area.minZ + 0.55;
  const innerZ = area.rot === 0 ? area.minZ + 0.55 : area.maxZ - 0.55;
  const dir: 1 | -1 = innerZ >= outerZ ? 1 : -1;
  const totalDepth = Math.abs(innerZ - outerZ);
  const landDepth = totalDepth * 0.4;
  const frontDepth = totalDepth - landDepth;
  const frontEdgeZ = outerZ + dir * landDepth;

  if (category === "land") {
    return bandGridPosition(area.minX + 0.55, area.maxX - 0.55, outerZ, dir, landDepth, cardIndex, totalInCategory, true);
  }

  const width = area.maxX - area.minX;
  const sideWidth = width * 0.22;
  if (category === "other") {
    // Alternate left/right so artifacts and enchantments split evenly across both flanks instead of
    // piling onto one side.
    const onLeft = cardIndex % 2 === 0;
    const minX = onLeft ? area.minX + 0.5 : area.maxX - sideWidth + 0.15;
    const maxX = onLeft ? area.minX + sideWidth - 0.15 : area.maxX - 0.5;
    const sideIndex = Math.floor(cardIndex / 2);
    const sideTotal = Math.max(1, Math.ceil(totalInCategory / 2));
    return bandGridPosition(minX, maxX, frontEdgeZ, dir, frontDepth, sideIndex, sideTotal);
  }

  return bandGridPosition(area.minX + sideWidth, area.maxX - sideWidth, frontEdgeZ, dir, frontDepth, cardIndex, totalInCategory);
}

// Just past the outer (away-from-center) edge of this player's battlefield rectangle — left of
// minX for a left-side player, right of maxX for a right-side player — so the non-battlefield
// zones (see zoneStripPosition) never sit on top of, or compete for space with, actual permanents.
function zoneStripX(area: (typeof PLAYER_AREAS)[number]) {
  return area.x < 0 ? area.minX - 1.3 : area.maxX + 1.3;
}

// Stacks the four non-battlefield zones (commander, library, graveyard, exile — slots 0-3) along
// this player's own near/far axis, at a single x just outside their battlefield rectangle. Order is
// arbitrary (any consistent order works) but keeps command zone nearest the table's center and
// exile nearest the player, roughly mirroring where they used to sit before both were moved out of
// the battlefield rectangle itself.
function zoneStripPosition(area: (typeof PLAYER_AREAS)[number], slot: 0 | 1 | 2 | 3) {
  const depth = area.maxZ - area.minZ;
  return { x: zoneStripX(area), z: area.minZ + depth * ((slot + 0.5) / 4) };
}

function zonePilePosition(area: (typeof PLAYER_AREAS)[number], zone: TableZone) {
  return zoneStripPosition(area, zone === "graveyard" ? 2 : 3);
}

function tableZoneAtPosition(session: GameSession, seatId: string, position: { x: number; z: number }): TableZone | undefined {
  const seatIndex = session.seats.findIndex((seat) => seat.id === seatId);
  const area = PLAYER_AREAS[seatIndex] ?? PLAYER_AREAS[0];
  for (const zone of ["graveyard", "exile"] as TableZone[]) {
    const pile = zonePilePosition(area, zone);
    const dx = position.x - pile.x;
    const dz = position.z - pile.z;
    if (Math.sqrt(dx * dx + dz * dz) <= 0.9) return zone;
  }
  return undefined;
}

function addCard(
  group: THREE.Group,
  card: VisibleCard,
  seatId: string,
  location: CardUserData["location"],
  x: number,
  z: number,
  rot: number,
  selectedCardId: string | undefined,
  cardMeshesRef: MutableRefObject<THREE.Object3D[]>,
  tappedOverride?: boolean,
  depth?: { y: number; renderOrder: number },
  incomingAttack = false
) {
  const imageUrls = battlefieldImageUrls(card);
  // the drawn placeholder face is only shown until the real image is there: when it is already cached (every rebuild after the first), skip drawing it (a 256x360 canvas per card per rebuild)
  const readyImage = imageUrls.find((u) => !failedCardImageUrls.has(u));
  const texture = (readyImage ? cardImageTextureCache.get(readyImage) : undefined) ?? makeCardTexture(card, selectedCardId === card.id);
  const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 1.02), material);
  if (imageUrls.length > 0) {
    applyImageTexture(imageUrls, material);
  }
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = rot + ((tappedOverride ?? card.tapped) ? Math.PI / 2 : 0);
  mesh.position.set(x, depth?.y ?? 0.08, z);
  if (depth) mesh.renderOrder = depth.renderOrder;
  mesh.userData = { kind: "card", card, seatId, location } satisfies CardUserData;
  const firstObject = group.children.length;
  group.add(mesh);
  cardMeshesRef.current.push(mesh);
  addCounterBadges(group, card, x, z);
  addTokenBadge(group, card, x, z);
  if (location === "battlefield" && card.stackCount && card.stackCount > 1) {
    addStackLayers(group, mesh, material, card.stackCount);
    addStackBadge(group, card, x, z);
  } else if (location === "battlefield") addSummoningSickBadge(group, card, x, z);
  addPhaseVisual(group, mesh, material, card, x, z);
  if (incomingAttack) addIncomingAttackMarker(group, mesh, x, z);
  if (location === "battlefield") addRoomLockOverlays(mesh, card);
  if (location === "battlefield") cardObjectsById.set(card.id, { mesh, objects: group.children.slice(firstObject) });
}

// Every object addCard put in the group for a battlefield card (the card, its counter / token / stack / sick badges, halos), by card id; rebuilt with the scene.
// moveCardObjects shifts them together so a dragged card follows the pointer without a rebuild.
const cardObjectsById = new Map<string, { mesh: THREE.Mesh; objects: THREE.Object3D[] }>();
function moveCardObjects(cardId: string, pos: { x: number; z: number }): void {
  const entry = cardObjectsById.get(cardId);
  if (!entry) return;
  const dx = pos.x - entry.mesh.position.x;
  const dz = pos.z - entry.mesh.position.z;
  if (dx === 0 && dz === 0) return;
  for (const object of entry.objects) { object.position.x += dx; object.position.z += dz; }
}

let incomingAttackTexture: THREE.Texture | undefined;
function addIncomingAttackMarker(group: THREE.Group, mesh: THREE.Mesh, x: number, z: number) {
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 1.12),
    new THREE.MeshBasicMaterial({ color: "#ff3b30", transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false })
  );
  halo.rotation.copy(mesh.rotation);
  halo.position.copy(mesh.position);
  halo.position.y -= 0.012;
  halo.renderOrder = 1;
  halo.raycast = () => undefined;
  group.add(halo);

  if (!incomingAttackTexture) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    roundRect(ctx, 4, 4, 504, 88, 28);
    ctx.fillStyle = "rgba(145, 12, 18, 0.96)";
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#ffdf7e";
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 44px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ATTACKING YOU", 256, 52);
    incomingAttackTexture = new THREE.CanvasTexture(canvas);
  }
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: incomingAttackTexture, transparent: true, depthTest: false }));
  label.scale.set(0.86, 0.16, 1);
  label.position.set(x, 0.43, z);
  label.renderOrder = 14;
  group.add(label);
}

// Rooms (kernel mode): each LOCKED half gets a dimmed panel with a padlock. Upright Room scans put Scryfall face 0 at the bottom and face 1 at the top.
// The overlay is not part of the pick list (its raycast is disabled) so clicking a locked half still selects the card.
let roomLockTexture: THREE.Texture | undefined;
function addRoomLockOverlays(mesh: THREE.Mesh, card: VisibleCard) {
  const locked = lockedDoors(card);
  if (locked.length === 0) return;
  if (!roomLockTexture) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 180;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "rgba(8,10,18,0.62)";
    roundRect(ctx, 0, 0, 256, 180, 14);
    ctx.fill();
    ctx.translate(128, 90);
    ctx.lineWidth = 15; ctx.lineCap = "round"; ctx.strokeStyle = "#ffd76a";
    ctx.beginPath(); ctx.arc(0, -14, 26, Math.PI, 0); ctx.lineTo(26, -4); ctx.moveTo(-26, -14); ctx.lineTo(-26, -4); ctx.stroke();
    ctx.fillStyle = "#ffd76a"; ctx.strokeStyle = "rgba(0,0,0,0.75)"; ctx.lineWidth = 4;
    roundRect(ctx, -42, -6, 84, 60, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "rgba(20,20,20,0.85)";
    ctx.beginPath(); ctx.arc(0, 18, 9, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(-4, 20, 8, 20);
    roomLockTexture = new THREE.CanvasTexture(canvas);
  }
  for (const door of locked) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.46), new THREE.MeshBasicMaterial({ map: roomLockTexture, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    panel.position.set(0, door.artPosition === "top" ? 0.25 : -0.25, 0.004);
    panel.name = door.ariaLabel;
    panel.renderOrder = 11;
    panel.raycast = () => undefined;
    mesh.add(panel);
  }
}

// The scene is rebuilt on every state change, so a card's phase tween lives here (by card id) and survives the rebuild: when `phasedOut` flips, the
// freshly built mesh starts from where the previous one was and runs to the new state over PHASE_ANIM_MS.
const phaseTweens = new Map<string, PhaseTween>();
const PHASE_GHOST_TINT = new THREE.Color("#8fb4d9");
const phaseLabelTexture = (() => {
  let cached: THREE.Texture | undefined;
  return () => {
    if (cached) return cached;
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 72;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      roundRect(ctx, 4, 4, 248, 64, 18);
      ctx.fillStyle = "rgba(30,60,100,0.88)";
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(160,200,255,0.9)";
      ctx.stroke();
      ctx.fillStyle = "#dcecff";
      ctx.font = "bold 34px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("PHASED OUT", 128, 38);
    }
    cached = new THREE.CanvasTexture(ctx ? canvas : document.createElement("canvas"));
    return cached;
  };
})();

// A phased-out permanent stays on the table but is clearly inert: a translucent, blue-grey ghost with a "PHASED OUT" tag. Flipping the flag shimmers
// it out (or back in) instead of snapping.
function addPhaseVisual(group: THREE.Group, mesh: THREE.Mesh, material: THREE.MeshBasicMaterial, card: VisibleCard, x: number, z: number) {
  const target = card.phasedOut ? 1 : 0;
  const now = performance.now();
  const previous = phaseTweens.get(card.id);
  if (!previous && target === 0) return; // the common case: never phased, nothing to do
  const tween = nextPhaseTween(previous, now, target);
  phaseTweens.set(card.id, tween);
  const labelMaterial = new THREE.SpriteMaterial({ map: phaseLabelTexture(), transparent: true, depthTest: false, opacity: 0 });
  const label = new THREE.Sprite(labelMaterial);
  label.scale.set(0.62, 0.18, 1);
  label.position.set(x, 0.4, z);
  label.renderOrder = 13;
  group.add(label);
  material.transparent = true;
  const apply = (time: number) => {
    const v = phaseProgress(tween, time, target);
    const moving = time - tween.start < PHASE_ANIM_MS;
    const shimmer = moving ? 0.08 * Math.sin(time / 45) : 0; // a flicker while it is changing state
    material.opacity = Math.min(1, Math.max(0.1, 1 - 0.68 * v + shimmer));
    material.depthWrite = v < 0.5;
    material.color.copy(new THREE.Color("#ffffff").lerp(PHASE_GHOST_TINT, v * 0.85));
    labelMaterial.opacity = Math.min(1, v * 1.2);
    label.visible = v > 0.02;
    return moving;
  };
  if (!apply(now)) return;
  const tick = (time: number) => {
    if (!mesh.parent) return; // this mesh was rebuilt away; the next one carries on from the shared tween
    if (apply(time)) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// A clear "TOKEN" tag on every token permanent (copies of creatures included), so the real card and its copy are never confused.
function addTokenBadge(group: THREE.Group, card: VisibleCard, x: number, z: number) {
  if (!card.token) return;
  const key = "token-badge";
  let texture = counterBadgeTextureCache.get(key);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = 192;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    roundRect(ctx, 3, 3, 186, 58, 14);
    ctx.fillStyle = "rgba(214,120,20,0.94)";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 38px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TOKEN", 96, 34);
    texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    counterBadgeTextureCache.set(key, texture);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(0.34, 0.113, 1);
  sprite.position.set(x + 0.2, 0.36, z - 0.44);
  sprite.renderOrder = 12;
  group.add(sprite);
}

// Kernel token stacks: one card stands for stackCount identical tokens. Two dimmed copies peek out behind it (never more, so a hundred tokens do not clog the board);
// they are not in the pick list, so every click / hover / drag hits the one real card.
function addStackLayers(group: THREE.Group, mesh: THREE.Mesh, material: THREE.MeshBasicMaterial, count: number) {
  for (let layer = Math.min(2, count - 1); layer >= 1; layer--) {
    const back = new THREE.Mesh(mesh.geometry, material.clone());
    (back.material as THREE.MeshBasicMaterial).color.set("#7d8294");
    back.rotation.copy(mesh.rotation);
    back.position.set(mesh.position.x + 0.06 * layer, mesh.position.y - 0.012 * layer, mesh.position.z + 0.05 * layer);
    back.raycast = () => undefined;
    group.add(back);
  }
}

// "x5" pill under a stack's card; an hourglass in front of it when the stack is summoning sick (same predicate), and "2/5" while some of it is picked (targets, blockers, sacrifices).
function addStackBadge(group: THREE.Group, card: VisibleCard, x: number, z: number) {
  const sick = isSummoningSick(card);
  const label = card.stackSelected ? `${card.stackSelected}/${card.stackCount}` : `x${card.stackCount}`;
  const key = `stack-badge:${label}:${sick ? 1 : 0}`;
  let texture = counterBadgeTextureCache.get(key);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    roundRect(ctx, 4, 4, 248, 88, 40);
    ctx.fillStyle = "rgba(20,24,38,0.94)";
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = card.stackSelected ? "rgba(95,208,138,0.98)" : "rgba(255,255,255,0.95)";
    ctx.stroke();
    let textX = 128;
    if (sick) {
      ctx.save();
      ctx.translate(26, 14);
      ctx.scale(3.2, 3.2);
      const path = new Path2D(HOURGLASS_PATH);
      ctx.fillStyle = "#ffd76a";
      ctx.fill(path);
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.stroke(path);
      ctx.restore();
      textX = 158;
    }
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 60px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, textX, 52);
    texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    counterBadgeTextureCache.set(key, texture);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.name = sick ? `${card.stackCount} tokens. ${SUMMONING_SICK_TOOLTIP}` : `${card.stackCount} tokens`;
  sprite.scale.set(0.5, 0.1875, 1);
  sprite.position.set(x, 0.36, z + 0.5);
  sprite.renderOrder = 12;
  group.add(sprite);
}

// Hourglass on every summoning-sick creature (same predicate as the engine's attack/{T} legality: lib/summoningSickness).
function addSummoningSickBadge(group: THREE.Group, card: VisibleCard, x: number, z: number) {
  if (!isSummoningSick(card)) return;
  const key = "summoning-sick-badge";
  let texture = counterBadgeTextureCache.get(key);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(20,24,38,0.92)";
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.stroke();
    ctx.save();
    ctx.translate(32, 32);
    ctx.scale(2.67, 2.67);
    const path = new Path2D(HOURGLASS_PATH);
    ctx.fillStyle = "#ffd76a";
    ctx.fill(path);
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.stroke(path);
    ctx.restore();
    texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    counterBadgeTextureCache.set(key, texture);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.name = SUMMONING_SICK_TOOLTIP;
  sprite.scale.set(0.2, 0.2, 1);
  sprite.position.set(x - 0.24, 0.36, z + 0.12);
  sprite.renderOrder = 12;
  group.add(sprite);
}

interface CounterBadge {
  text: string;
  color: string;
}

// +1/+1 and -1/-1 net into a single "+N"/"-N" badge (they always move together — a permanent never
// visibly carries both), loyalty gets its own badge since it's the primary stat to track for a
// planeswalker, and every other counter kind (charge, age, ice, ...) gets a plain count badge —
// this is a glance-level readout, not a full breakdown; the exact kind names are still in the
// card inspector.
function describeCounterBadges(card: VisibleCard): CounterBadge[] {
  const counters = card.counters ?? [];
  const badges: CounterBadge[] = [];
  const plusMinus = (counters.find((counter) => counter.kind === "+1/+1")?.count ?? 0) - (counters.find((counter) => counter.kind === "-1/-1")?.count ?? 0);
  if (plusMinus !== 0) badges.push({ text: plusMinus > 0 ? `+${plusMinus}` : `${plusMinus}`, color: plusMinus > 0 ? "#2f9e44" : "#c92a2a" });
  const loyalty = counters.find((counter) => counter.kind === "loyalty")?.count;
  if (loyalty !== undefined) badges.push({ text: `${loyalty}`, color: "#4263eb" });
  for (const counter of counters) {
    if (counter.kind === "+1/+1" || counter.kind === "-1/-1" || counter.kind === "loyalty" || counter.count <= 0) continue;
    badges.push({ text: `${counter.count}`, color: "#c98a2b" });
  }
  return badges;
}

// Billboard sprites (always face the camera) rather than flat card-aligned planes, since this
// camera can orbit and a flat badge would go edge-on and unreadable from a low angle.
// A creature whose power/toughness differs from the printed numbers (counters, pumps, Auras) gets a live P/T plate on its lower corner: green when
// it is bigger than printed, red when smaller. Without it the table kept showing the printed numbers until you opened the card.
function addPowerToughnessPlate(group: THREE.Group, card: VisibleCard, x: number, z: number) {
  if (!card.typeLine.includes("Creature")) return;
  const printedPower = Number.parseInt(card.power ?? "", 10);
  const printedToughness = Number.parseInt(card.toughness ?? "", 10);
  // A "*"/"*" creature (Dungrove Elder, Tarmogoyf...) has no printed number to compare with: always show its live P/T, in a neutral blue.
  const starred = !Number.isFinite(printedPower) || !Number.isFinite(printedToughness);
  if (starred && card.power === undefined) return;
  const power = effectivePower(card);
  const toughness = effectiveToughness(card);
  if (!starred && power === printedPower && toughness === printedToughness) return;
  const bigger = starred || (power >= printedPower && toughness >= printedToughness);
  const text = `${power}/${toughness}`;
  const key = `pt|${text}|${bigger}|${starred}`;
  let texture = counterBadgeTextureCache.get(key);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = 192;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    roundRect(ctx, 4, 4, 184, 88, 18);
    ctx.fillStyle = starred ? "#1c7ed6" : bigger ? "#2f9e44" : "#c92a2a";
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.7)";
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 52px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 96, 52);
    texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    counterBadgeTextureCache.set(key, texture);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(0.42, 0.21, 1);
  sprite.position.set(x + 0.22, 0.34, z + 0.44);
  sprite.renderOrder = 11;
  group.add(sprite);
}

// Damage marked on a creature this turn: a red "-3" on its upper corner (wears off at cleanup), so a hit that didn't kill it is still visible.
function addDamageBadge(group: THREE.Group, card: VisibleCard, x: number, z: number) {
  const damage = card.damage ?? 0;
  if (damage <= 0 || !card.typeLine.includes("Creature")) return;
  const text = `-${damage}`;
  const key = `dmg|${text}`;
  let texture = counterBadgeTextureCache.get(key);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    roundRect(ctx, 4, 4, 152, 88, 44);
    ctx.fillStyle = "#e03131";
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 56px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 80, 52);
    texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    counterBadgeTextureCache.set(key, texture);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(0.36, 0.22, 1);
  sprite.position.set(x - 0.22, 0.36, z - 0.44);
  sprite.renderOrder = 12;
  group.add(sprite);
}

function addCounterBadges(group: THREE.Group, card: VisibleCard, x: number, z: number) {
  addPowerToughnessPlate(group, card, x, z);
  addDamageBadge(group, card, x, z);
  const badges = describeCounterBadges(card);
  if (badges.length === 0) return;
  badges.forEach((badge, index) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: counterBadgeTexture(badge), transparent: true, depthTest: false }));
    sprite.scale.set(0.26, 0.26, 1);
    sprite.position.set(x + (index - (badges.length - 1) / 2) * 0.28, 0.32, z);
    sprite.renderOrder = 10;
    group.add(sprite);
  });
}

function counterBadgeTexture(badge: CounterBadge): THREE.Texture {
  const key = `${badge.text}|${badge.color}`;
  const cached = counterBadgeTextureCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.Texture();

  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fillStyle = badge.color;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(0, 0, 0, 0.65)";
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 52px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badge.text, 64, 68);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  counterBadgeTextureCache.set(key, texture);
  return texture;
}

function applyImageTexture(urls: string[], material: THREE.MeshBasicMaterial) {
  const [url, ...fallbacks] = urls.filter((item) => !failedCardImageUrls.has(item));
  if (!url) return;
  const cached = cardImageTextureCache.get(url);
  if (cached) {
    material.map = cached;
    material.needsUpdate = true;
    return;
  }

  loadCardImageTexture(url)
    .then((texture) => {
      material.map = texture;
      material.needsUpdate = true;
    })
    .catch(() => {
      if (fallbacks.length > 0) applyImageTexture(fallbacks, material);
    });
}

function loadCardImageTexture(url: string) {
  const cached = cardImageTextureCache.get(url);
  if (cached) return Promise.resolve(cached);

  const pending = cardImageTexturePending.get(url);
  if (pending) return pending;

  const request = new Promise<THREE.Texture>((resolve, reject) => {
    imageTextureLoader.load(
      url,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        cardImageTextureCache.set(url, texture);
        cardImageTexturePending.delete(url);
        resolve(texture);
      },
      undefined,
      () => {
        failedCardImageUrls.add(url);
        cardImageTextureCache.delete(url);
        cardImageTexturePending.delete(url);
        reject(new Error(`Card image failed to load: ${url}`));
      }
    );
  });

  cardImageTexturePending.set(url, request);
  return request;
}

function addZonePile(
  group: THREE.Group,
  label: string,
  count: number,
  x: number,
  z: number,
  rot: number,
  interactionMeshesRef?: MutableRefObject<THREE.Object3D[]>,
  seatId?: string,
  zone?: TableZone
) {
  const pile = new THREE.Group();
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.08, 1.2),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 })
  );
  hitbox.position.y = 0.05;
  if (seatId && zone) {
    hitbox.userData = { kind: "zone", seatId, zone } satisfies ZoneUserData;
    interactionMeshesRef?.current.push(hitbox);
  }
  pile.add(hitbox);
  for (let index = 0; index < Math.min(4, count); index += 1) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.035, 1),
      new THREE.MeshStandardMaterial({ color: "#263b57", roughness: 0.75 })
    );
    mesh.position.y = 0.04 + index * 0.035;
    if (seatId && zone) {
      mesh.userData = { kind: "zone", seatId, zone } satisfies ZoneUserData;
      interactionMeshesRef?.current.push(mesh);
    }
    pile.add(mesh);
  }
  pile.position.set(x, 0.05, z);
  pile.rotation.y = rot;
  group.add(pile);
  addTextPlane(group, `${label} ${count}`, x, z + 0.75, rot, 0.42);
}

// A flat arrow lying above the table from one position to another (x/z only), stopping short of the target so the head does not sink into the
// card. Returns undefined when the two points are nearly the same.
function makeStackArrow(from: THREE.Vector3, to: THREE.Vector3, color: string): THREE.Group | undefined {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  const startGap = 0.45;
  const endGap = 0.55;
  const headLength = 0.3;
  const shaftLength = length - startGap - endGap - headLength;
  if (shaftLength < 0.1) return undefined;
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false });
  const arrow = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(shaftLength, 0.02, 0.07), material);
  shaft.position.x = startGap + shaftLength / 2;
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.14, headLength, 14), material);
  head.rotation.z = -Math.PI / 2; // the cone's tip points along +x
  head.position.x = startGap + shaftLength + headLength / 2;
  shaft.renderOrder = 20;
  head.renderOrder = 20;
  arrow.add(shaft, head);
  arrow.position.set(from.x, 0.55, from.z);
  arrow.rotation.y = -Math.atan2(dz, dx);
  return arrow;
}

// group.clear() only detaches children: their geometries, materials and canvas textures stay allocated on the GPU, so a long game
// leaked memory on every rebuild. Frees them, except the textures held in the shared caches (card images, counter badges), which are
// reused by the next rebuild; only textures flagged userData.perRebuild (created fresh per rebuild) are disposed.
function disposeSceneChildren(group: THREE.Object3D) {
  group.traverse((object) => {
    const renderable = object as THREE.Mesh;
    if (renderable.geometry && !(object as THREE.Sprite).isSprite) renderable.geometry.dispose();
    const materials = Array.isArray(renderable.material) ? renderable.material : renderable.material ? [renderable.material] : [];
    for (const material of materials) {
      const map = (material as THREE.MeshBasicMaterial).map;
      if (map && map.userData?.perRebuild) map.dispose();
      material.dispose();
    }
  });
}

function makeCardTexture(card: VisibleCard, selected: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 360;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas context unavailable.");
  const color = card.colors[0] ?? "C";
  const bg = ({ W: "#d9d0ad", U: "#7ca6c9", B: "#6b5a70", R: "#b36b58", G: "#6e9b68", C: "#8a8678" } as Record<string, string>)[color];
  context.fillStyle = bg;
  roundRect(context, 0, 0, canvas.width, canvas.height, 18);
  context.fill();
  context.strokeStyle = selected ? "#f4c95d" : "#1b1b1b";
  context.lineWidth = selected ? 12 : 7;
  context.stroke();
  context.fillStyle = "rgba(0,0,0,0.72)";
  roundRect(context, 14, 14, 228, 56, 10);
  context.fill();
  context.fillStyle = "#fff8df";
  context.font = "bold 20px Arial";
  wrapText(context, card.name, 24, 38, 188, 21, 2);
  context.fillStyle = "#111";
  context.font = "16px Arial";
  wrapText(context, card.typeLine, 20, 102, 216, 18, 2);
  context.fillStyle = "rgba(255,255,255,0.72)";
  roundRect(context, 18, 140, 220, 128, 8);
  context.fill();
  context.fillStyle = "#111";
  context.font = "15px Arial";
  wrapText(context, card.oracleText, 28, 164, 200, 18, 5);
  context.fillStyle = "#111";
  context.font = "bold 18px Arial";
  context.fillText(card.role, 22, 324);
  if (card.power && card.toughness) context.fillText(`${effectivePower(card)}/${effectiveToughness(card)}`, 186, 324);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.perRebuild = true;
  return texture;
}

function addTextPlane(group: THREE.Group, text: string, x: number, z: number, rot: number, width: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.fillStyle = "rgba(0,0,0,0.58)";
  roundRect(context, 0, 0, canvas.width, canvas.height, 18);
  context.fill();
  context.fillStyle = "#f2f0e8";
  context.font = "bold 34px Arial";
  context.textAlign = "center";
  context.fillText(text, canvas.width / 2, 60);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.perRebuild = true;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width * 4, width * 0.75), new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = rot;
  mesh.position.set(x, 0.1, z);
  group.add(mesh);
}

// The single number that actually matters for rule 704.5j (a player loses if they've taken 21+
// combat damage from the same commander): the largest amount recorded against any one source in
// commanderDamage, not the sum across sources (that could hide someone sitting at 20 from one
// commander and 3 from another — neither individually lethal — behind a scarier-looking total).
function maxCommanderDamage(seat: PlayerSeat): number {
  const amounts = Object.values(seat.commanderDamage);
  return amounts.length > 0 ? Math.max(...amounts) : 0;
}

// One player's life total (or, toggled via the Commander Damage button, the worst commander damage
// they've taken from any single source) as a real 3D plate lying flat on the table, next to Deck/
// Grave/Exile's own pile labels rather than a screen-space DOM overlay — explicitly requested this
// way ("I want it to be a 3D object like the card counter for the library, graveyard and exile
// pile"), after a screen-anchored version (immune to camera movement, but never quite lined up with
// the board the way a real 3D object does) went back and forth several times. Worth flagging even
// though this is the version that shipped: unlike a Deck/Grave/Exile label, which sits right next to
// the actual pile it's tagging, this doesn't tag a physical object — the exact tradeoff called out
// where the old per-seat hand/life plates were removed from this same loop (see the comment on this
// function's caller): a flat table-surface mesh reads fine face-on but foreshortens/skews at other
// camera angles, unlike a screen-space overlay. Sized (and, via the caller's x/z offsets, spaced) so
// adjacent plates never overlap regardless of camera angle: all four sit flat at the same Y with
// non-overlapping x/z footprints, which a perspective projection can't turn into an overlap no
// matter where the camera is — see the caller for the actual footprint math.
function addLifeTotalPlate(
  group: THREE.Group,
  seat: PlayerSeat,
  x: number,
  z: number,
  showCommanderDamage: boolean,
  cardMeshesRef: MutableRefObject<THREE.Object3D[]>,
  tokens: { monarch: boolean; initiative: boolean; emblems?: number } = { monarch: false, initiative: false },
  // The seat's own orientation (PLAYER_AREAS rot, same as its cards): the plate reads upright from ITS side of the table, so seats across the table
  // from the viewer (whose camera starts behind their own seat) see it turned 180 degrees, like a real life counter.
  seatRot = 0
) {
  const canvas = document.createElement("canvas");
  canvas.width = 220;
  canvas.height = 150;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.fillStyle = "rgba(10,12,9,0.92)";
  roundRect(context, 0, 0, canvas.width, canvas.height, 16);
  context.fill();
  context.strokeStyle = "rgba(215,179,90,0.55)";
  context.lineWidth = 3;
  context.stroke();
  context.textAlign = "center";
  context.fillStyle = showCommanderDamage ? "#d96d5f" : "#73b47a";
  context.font = "bold 58px Arial";
  context.fillText(String(showCommanderDamage ? maxCommanderDamage(seat) : seat.life), canvas.width / 2, 72);
  context.fillStyle = "#f2f0e8";
  context.font = "bold 18px Arial";
  context.fillText(seat.name.toUpperCase(), canvas.width / 2, 104);
  context.fillStyle = "#b8b7ad";
  context.font = "16px Arial";
  context.fillText(showCommanderDamage ? "Cmdr Dmg" : `Hand ${seat.zones.hand}`, canvas.width / 2, 130);
  // Experience counters (Meren of Clan Nel Toth, ...) are a PLAYER-level counter with no permanent
  // to sit on and — unlike +1/+1 or age counters — can never be removed, so once a player has any
  // they hold that count for the rest of the game. Nothing on the board displayed this at all
  // before, even though it silently gated things like Meren's own reanimation mana-value cap;
  // reported live as wanting to actually see whose commander has handed out how many. A small
  // corner badge, shown only when the count is nonzero, keeps it out of the way for the far more
  // common case of a deck that never grants any.
  // The monarch and initiative tokens: whoever holds them wears the badge; it moves when someone steals it.
  let badgeY = 8;
  if (tokens.monarch) {
    context.fillStyle = "rgba(215,179,90,0.95)";
    roundRect(context, 8, badgeY, 92, 26, 8);
    context.fill();
    context.fillStyle = "#2a2108";
    context.font = "bold 15px Arial";
    context.textAlign = "left";
    context.fillText("♛ MONARCH", 14, badgeY + 19);
    context.textAlign = "center";
    badgeY += 30;
  }
  if (tokens.initiative) {
    context.fillStyle = "rgba(86,140,214,0.95)";
    roundRect(context, 8, badgeY, 104, 26, 8);
    context.fill();
    context.fillStyle = "#f2f0e8";
    context.font = "bold 15px Arial";
    context.textAlign = "left";
    context.fillText("INITIATIVE", 14, badgeY + 19);
    context.textAlign = "center";
  }
  // Emblems (planeswalker ultimates) are public and permanent: a purple badge in the bottom-right corner (the top-left stack is monarch/initiative,
  // the top-right is experience); clicking the plate opens the list of what each emblem does (EmblemInspector).
  if ((tokens.emblems ?? 0) > 0) {
    context.fillStyle = "rgba(142,84,214,0.95)";
    roundRect(context, canvas.width - 76, canvas.height - 32, 68, 24, 8);
    context.fill();
    context.fillStyle = "#f2f0e8";
    context.font = "bold 12px Arial";
    context.fillText(`EMBLEM x${tokens.emblems}`, canvas.width - 42, canvas.height - 16);
  }
  const experienceCounters = seat.experienceCounters ?? 0;
  if (experienceCounters > 0) {
    context.fillStyle = "rgba(122,74,184,0.92)";
    roundRect(context, canvas.width - 62, 8, 54, 28, 8);
    context.fill();
    context.fillStyle = "#f2f0e8";
    context.font = "bold 16px Arial";
    context.fillText(`XP ${experienceCounters}`, canvas.width - 35, 27);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.perRebuild = true;
  // 0.72 wide, not the 0.92 an earlier version used — at the x/z offsets the caller places these four
  // plates on (±0.38/±0.27), 0.92-wide plates overlapped their neighbors by a real, measurable margin
  // (visible in life3.jpg as the plates' corners overlapping instead of meeting edge-to-edge); 0.72
  // leaves a small gap on every side at those same offsets instead.
  const planeWidth = 0.72;
  const planeHeight = (planeWidth * canvas.height) / canvas.width;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(planeWidth, planeHeight),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = seatRot; // in-plane turn about the table's up axis (Euler XYZ: z is applied in the plate's own plane)
  mesh.position.set(x, 0.12, z);
  mesh.userData = { kind: "player", seatId: seat.id } satisfies PlayerUserData;
  group.add(mesh);
  cardMeshesRef.current.push(mesh);
}

function roundRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

function wrapText(context: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines: number) {
  const words = text.split(" ");
  let line = "";
  let lineCount = 0;
  for (const word of words) {
    const test = `${line}${word} `;
    if (context.measureText(test).width > maxWidth && line) {
      context.fillText(line.trim(), x, y);
      line = `${word} `;
      y += lineHeight;
      lineCount += 1;
      if (lineCount >= maxLines) return;
    } else {
      line = test;
    }
  }
  context.fillText(line.trim(), x, y);
}
