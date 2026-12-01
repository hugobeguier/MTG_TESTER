import type { DelayedPhaseTrigger } from "./phaseTriggers";
import type { AttackBan } from "./lockdown";

type SeatKind = "human" | "agent";

type ZoneName =
  | "library"
  | "hand"
  | "battlefield"
  | "graveyard"
  | "exile"
  | "command";

type AgentName = "Veyra" | "Malik" | "Sable";

export type ManaColor = "W" | "U" | "B" | "R" | "G" | "C";
export type ColoredMana = Exclude<ManaColor, "C">;
export type ManaPool = Record<ManaColor, number>;

export interface ManaContribution {
  cardId: string;
  color: ManaColor;
  amount: number;
}

// Klauth, Unrivaled Ancient's "add X mana in any combination of colors ... spend this mana only to
// cast spells ... you don't lose this mana as steps and phases end" — two real exceptions to how
// mana normally works here, deliberately its own parallel structure rather than a field bolted onto
// ManaPool, so every existing ManaPool consumer (payment/cost logic, the mana-pool UI) is untouched
// by default and only the sites that need to opt into restricted mana do (see payCastingCost in
// AppFlow.tsx). clearAllManaPools/clearManaPool never touch this, so a batch survives every phase/
// step change on its own; it's only ever cleared explicitly, at the cleanup step of the turn it was
// created. Moved here (from AppFlow.tsx) alongside ManaPool/ManaContribution so a saved-game
// snapshot (src/lib/saveGame.ts) can reference all four without a component -> lib import.
export interface RestrictedManaBatch {
  id: string;
  sourceCardName: string;
  remaining: ManaPool;
  restriction: "cast_spells_only";
  // "Spend this mana only to cast Dragon spells" (Desolation of Smaug): only a spell with this type/subtype may use it.
  spellType?: string;
}

export interface CardRecord {
  id: string;
  oracleId?: string;
  name: string;
  typeLine: string;
  oracleText: string;
  manaCost?: string;
  manaValue: number;
  colors: string[];
  colorIdentity: string[];
  producedMana?: string[];
  rarity?: string;
  set?: string;
  collectorNumber?: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  imageUris?: CardImageUris;
  faces?: CardFaceRecord[];
  legalities?: Record<string, string>;
  isGameChanger?: boolean;
}

export interface CardImageUris {
  small?: string;
  normal?: string;
  large?: string;
  png?: string;
  artCrop?: string;
  borderCrop?: string;
}

export interface CardFaceRecord {
  name: string;
  typeLine: string;
  oracleText: string;
  colors: string[];
  manaCost?: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  imageUris?: CardImageUris;
}

export interface DeckCard {
  name: string;
  count: number;
  role?: string;
  cardId?: string;
  card?: CardRecord;
}

// A deck's game plan, inferred once from its final card composition at build time (see
// bracketPolicy.ts' inferDeckArchetype) and stored here rather than recomputed on demand, so every
// consumer (mulligan scoring, future play-pattern heuristics, ...) agrees on the same answer for a
// given deck. "midrange" is the default/catch-all for a deck with no single dominant game plan —
// most Commander goodstuff piles land here, not in one of the other three.
export type DeckArchetype = "aggro" | "control" | "combo" | "midrange";

export interface CommanderDeck {
  id: string;
  name: string;
  commander: string;
  bracket: 3;
  colors: string[];
  commanderCard?: CardRecord;
  cards: DeckCard[];
  createdBy: string;
  createdAt: string;
  validation: DeckValidationReport;
  score: DeckScore;
  archetype?: DeckArchetype;
  // A short, deterministic strategy summary (archetype + which role categories the deck leans on +
  // one tactical line), composed once at build time by bracketPolicy.ts' buildDeckGamePlan and
  // handed to an agent's own decisions (see AppFlow.tsx's agentSeatSnapshot) so it has a standing
  // reminder of its own game plan instead of re-deriving one from scratch every decision. Doesn't
  // repeat the commander's oracle text — that's already sent separately as commander.oracleText.
  gamePlan?: string;
}

export interface DeckValidationReport {
  legal: boolean;
  errors: string[];
  warnings: string[];
  cardCount: number;
  uniqueNonBasicCount: number;
  gameChangerCount: number;
}

interface DeckScore {
  total: number;
  curve: number;
  mana: number;
  interaction: number;
  synergy: number;
  resilience: number;
  bracketFit: number;
  notes: string[];
}

export interface PlayerSeat {
  id: string;
  name: string;
  // How many cards this player has drawn so far in the given turn (Heliod, the Warped Eclipse counts what opponents drew).
  // miracleCandidateId: the FIRST card drawn this turn (CR 702.94a), kept until the miracle trigger is put on the stack (the next time a player
  // would get priority, after the whole draw effect and any put-back finished) and then cleared. Written by drawForSeat, read by takeMiracleOffer.
  drawnThisTurn?: { turn: number; count: number; miracleCandidateId?: string };
  // True once this player has created a token this turn (Idol of Oblivion's "activate only if you created a token this turn"); cleared when the turn changes.
  createdTokenThisTurn?: boolean;
  // This player's life when the current turn began (written at each turn change). "Gained life this turn" is read as life now above this; a gain
  // followed by an equal loss in the same turn is missed (no per-event life-gain log exists).
  lifeAtTurnStart?: number;
  // Archway of Innovation: "The next spell you cast this turn has improvise."
  nextSpellHasImprovise?: boolean;
  // Mana floating for an AGENT seat (a ritual's {B}{B}{B}); a human's floating mana lives in the table's manaPools. Spent first by the next spell the agent casts, emptied at the end of the phase.
  floatingMana?: ManaPool;
  // Finale of Revelation (X >= 10): "you have no maximum hand size for the rest of the game".
  noMaximumHandSize?: boolean;
  // Bans on ALL of this player's creatures attacking a given player ('creatures that player controls can't attack you ... until your next turn': Orzhov Advokist).
  creatureAttackBans?: AttackBan[];
  // Perch Protection: until the start of this seat's next turn the player has protection from everything (damage to them is prevented) and their life total can't change.
  lockedUntilSeatTurn?: boolean;
  kind: SeatKind;
  // Multiplayer: a relay slot id like "guest-1" on a seat played by a remote friend. The seat stays kind "human" (no agentName); the HOST's own
  // human seat is the one without this marker (see lib/multiplayer/seatMap.ts).
  remoteSlot?: string;
  agentName?: AgentName;
  life: number;
  commanderDamage: Record<string, number>;
  poison?: number;
  // A player-level reward counter (Meren of Clan Nel Toth's "you get an experience counter," and
  // the same shape on several other commanders) — never removed once gained, unlike poison, and
  // with no loss-condition threshold of its own; some commanders' own abilities scale off the count
  // (Meren's end step reanimate is gated by it).
  experienceCounters?: number;
  hasLost?: boolean;
  lossReason?: string;
  deck?: CommanderDeck;
  library?: VisibleCard[];
  zones: Record<ZoneName, number>;
  board: PlayerBoardState;
  // "The next spell you cast this turn has affinity for artifacts" (Saheeli, the Gifted's second
  // +1) — a boolean rather than a locked-in number because the reduction is "for each artifact you
  // control as you cast it" (reminder text), i.e. evaluated at cast time, not activation time.
  nextSpellHasArtifactAffinity?: boolean;
  // Rule 111.7-111.9: an emblem has no physical card, so it can't live in board.battlefield (which
  // every other system in this engine assumes only holds real permanents — mana sources, attackers/
  // blockers, sacrifice fodder, ...). It exists only for its own rules text (a phase-triggered
  // ability, almost always), which is scanned for the same way as a permanent's (see
  // phaseTriggeredCards/applyDeterministicPhaseTrigger in AppFlow.tsx) but from this separate list.
  emblems?: EmblemState[];
}

export interface EmblemState {
  id: string;
  sourceName: string;
  oracleText: string;
}

export interface InterpretedEffect {
  kind: "attack_tax";
  amountPerAttacker: number;
  formula?: "enchantment_count";
  appliesTo: "controller" | "planeswalkers" | "both";
  sourceCardId: string;
  sourceCardName: string;
  interpretedBy: "deterministic";
}

export interface DamageShield {
  id: string;
  turn: number;
  sourceId: string;
  sourceName: string;
  controllerSeatId: string;
  /** What is protected: a player, one permanent, all creatures a player controls, or "damage dealt BY this permanent". */
  protect: { kind: "player"; seatId: string } | { kind: "permanent"; cardId: string } | { kind: "controlled_creatures"; seatId: string } | { kind: "from_source"; cardId: string };
  combatOnly?: boolean;
  /** Points still preventable ("prevent the next N"); undefined = all damage. */
  amount?: number;
  /** "For each 1 damage prevented this way, create ..." (Inkshield): created for the shield controller. */
  tokenClause?: string;
  preventedTotal?: number;
}

export interface VisibleCard {
  id: string;
  name: string;
  typeLine: string;
  oracleText: string;
  manaCost?: string;
  manaValue: number;
  colors: string[];
  colorIdentity?: string[];
  producedMana?: string[];
  imageUris?: CardImageUris;
  faces?: CardFaceRecord[];
  unlockedFaceIndices?: number[];
  interpretedEffects?: InterpretedEffect[];
  temporaryPowerBonus?: number;
  temporaryToughnessBonus?: number;
  // "Creatures your opponents control lose all abilities and have base power and toughness N/N
  // until end of turn." (Vedalken Humiliator's Metalcraft attack trigger, and the same board-wide
  // temporary debuff shape on similar cards) — a REPLACEMENT of base P/T (layer 7b), not an
  // additive bonus like temporaryPowerBonus/temporaryToughnessBonus above, and paired with losing
  // all abilities for the same duration. Set directly on the affected cards (not derived from an
  // attachment/lock-aura the way abilitiesStripped and the attachment-based P/T overrides are, since
  // there's no permanent object representing this effect once it resolves), and cleared by
  // clearTemporaryBuffs at the next turn change, same timing as temporaryPowerBonus.
  temporaryBasePower?: number;
  temporaryBaseToughness?: number;
  temporaryAbilitiesStripped?: boolean;
  // Man-land animation ("{cost}: Until end of turn, this land becomes a N/M ... creature ... It's
  // still a land.") — deliberately its own flag rather than reusing animatedAsCreature (Zur/Starfield's
  // "becomes a creature" marker): that one persists until the permanent changes zones, which is wrong
  // for an until-end-of-turn effect, so it needs its own clearTemporaryBuffs-cleared lifetime instead.
  temporaryAnimatedAsCreature?: boolean;
  // Keywords granted by the same until-end-of-turn animation (flying, vigilance, ...) — distinct
  // from grantedKeywords, which the static-ability recompute pass fully overwrites every pass from
  // attachments/group grants alone; a keyword set directly here would be silently wiped on the next
  // recompute rather than surviving until clearTemporaryBuffs. See its read site's own comment.
  temporaryGrantedKeywords?: string[];
  attachedToId?: string;
  // Animate Dead: the Aura that returned this creature. When that Aura leaves the battlefield, this creature is sacrificed.
  reanimatedByAuraId?: string;
  // A copy of a spell made by Sunken Palace's mana: it resolves like the spell, then ceases to exist instead of going to the graveyard.
  spellCopy?: boolean;
  // Athreos and the other gods: the type line they have while their devotion is high enough for them to be creatures (the live typeLine drops "Creature" below it).
  typeLineWithCreature?: string;
  // A card in a graveyard that another permanent let its controller cast this turn (Zul Ashur: "You may cast
  // target Zombie creature card from your graveyard this turn") — see graveyardCasting.ts.
  graveyardCastGrant?: { seatId: string; turn: number };
  // Set when this permanent was cast with its kicker paid (Josu Vess, Lich Knight) — "if it was kicked" enters
  // triggers only fire when this is true.
  kicked?: boolean;
  // Set instead of attachedToId for an "Enchant player" Aura (Overwhelming Splendor, the Curse
  // cycle, ...) — this engine has no per-creature-permanent object for a player to attach to, so
  // the enchanted seat is referenced directly.
  attachedToSeatId?: string;
  attachmentPowerBonus?: number;
  attachmentToughnessBonus?: number;
  grantedKeywords?: string[];
  // Keywords a static group grant ("Artifacts you control have hexproof", Padeem) gives a NON-creature permanent; recomputed every state-based pass. hasKeyword reads it.
  groupGrantedKeywords?: string[];
  grantedProtectionColors?: string[];
  // "Creature tokens you control have '{T}: Add one mana of any color.'" (Insidious Roots) — a
  // granted ACTIVATED ability's raw text (not a keyword grantedKeywords can express), recomputed
  // every state-based-action pass from current board state exactly like grantedKeywords is. Kept in
  // its own field rather than folded into oracleText: every mana-ability parser reads card.oracleText
  // directly in many places, so appending here at the source (via effectiveManaOracleText) is the one
  // choke point instead of rewriting each of them.
  grantedManaAbilityText?: string;
  // An activated ability granted by another permanent's static ability (Ygra: other creatures "have '{2}, {T}, Sacrifice this permanent: You gain 3
  // life.'"). Recomputed every state-based-action pass; read through abilityOracleText() (src/lib/typeGrants.ts).
  grantedAbilityText?: string;
  // "Enchanted/equipped creature loses all abilities" (Utter Insignificance), or "Creatures
  // enchanted player controls lose all abilities" (Overwhelming Splendor) — recomputed every
  // state-based-action pass from current attachments, same pattern as grantedKeywords. hasKeyword()
  // (src/components/AppFlow.tsx) is the choke point that suppresses both printed and granted
  // keywords once this is set; legalActivatedAbilityActions similarly stops offering this card's
  // own activated abilities. Triggered abilities already in flight (an ETB/death trigger resolved
  // at the moment of entering/dying, before this pass ever runs) aren't retroactively suppressed —
  // this only ever affects a permanent that's continuously on the battlefield.
  abilitiesStripped?: boolean;
  // Derived every state-based-action pass from the Auras/Equipment attached to this creature (Pacifism: "Enchanted creature can't attack or block.").
  // Read by canAttack/canBlock; not part of the creature's own abilities, so it survives "loses all abilities".
  attachmentCantAttack?: boolean;
  attachmentCantBlock?: boolean;
  // Derived every state-based pass: seats this creature can't attack because of an attached Aura/Equipment ("Enchanted creature ... can't attack you
  // or planeswalkers you control", Vow of Malice) -- the Aura's controller. Not a blanket ban, so it is not attachmentCantAttack.
  attachmentCantAttackSeatIds?: string[];
  // Stored per-creature attack bans from one-shot effects (Promise of Loyalty: "can't attack you or planeswalkers you control for as long as it has a vow
  // counter on it"). See lib/lockdown.ts AttackBan.
  attackBans?: AttackBan[];
  // Keywords this permanent's PRINTED text no longer provides because a "loses [keyword]" effect applies (Archetype of Imagination, Shadowspear's
  // until-end-of-turn ability). Derived every state-based pass; hasKeyword() reads it. Grants made after the loss (timestamp order) are NOT in this
  // list: they are simply present in grantedKeywords.
  lostKeywords?: string[];
  // Until-end-of-turn "loses [keyword]" effects applied to this permanent, each with the layer timestamp it was applied at (cleared at the turn change).
  temporaryKeywordLosses?: Array<{ keyword: string; stamp: number }>;
  // Additional card types granted by a static ability elsewhere (Secret Arcade-style "X you
  // control are Y in addition to their other types") — recomputed every state-based-action pass
  // from current board state, same pattern as grantedKeywords. Everything reading card.typeLine
  // directly still ignores this; hasCardType() (src/lib/typeGrants.ts) is the choke point for
  // code that needs to see through it.
  grantedTypes?: string[];
  // "As this enters, choose a creature type." (Cavern of Souls, Urza's Incubator, Morophon, ...) —
  // locked in once at ETB and referenced by later "of the chosen type" clauses on the same card.
  // Real Magic leaves the choice up to the controller with no UI to prompt for it yet, so this
  // engine picks deterministically (see pickChosenCreatureType in characteristics.ts).
  chosenCreatureType?: string;
  // "As this land enters, choose a color other than X." (the Thriving cycle, the Gate cycle, ...)
  // — a single WUBRG letter, locked in once at ETB the same way chosenCreatureType is.
  chosenColor?: string;
  attachTimestamp?: number;
  // Layer-6 timestamps (all drawn from GameSession.effectTimestampCounter, see engine/etb.ts nextTimestamp). `permanentTimestamp` is stamped by the
  // state-based pass the first time the permanent is seen on the battlefield (entry) and cleared on zone change / control change (so it is re-stamped);
  // it is the timestamp of every static ability this permanent grants. `temporaryKeywordStamps` records when each until-end-of-turn granted keyword
  // was first seen (i.e. when the granting spell/ability resolved). `temporaryStripStamp` is the same for the temporary "loses all abilities".
  // `abilitiesStrippedAt` is the latest "loses all abilities" timestamp acting on the permanent: abilities from sources with an EARLIER timestamp are
  // lost, LATER ones are kept (see lib/effectivePermanent.ts abilityIsActive).
  permanentTimestamp?: number;
  temporaryKeywordStamps?: Record<string, number[]>;
  temporaryStripStamp?: number;
  abilitiesStrippedAt?: number;
  cdaPower?: number;
  cdaToughness?: number;
  setPowerOverride?: number;
  setToughnessOverride?: number;
  // "Target non-Aura enchantment becomes a creature. It's still an enchantment. Its power and
  // toughness are each equal to its mana value." (Zur, Eternal Schemer's activated ability) — a
  // marker rather than a straight cdaPower/cdaToughness set, since those are recomputed fresh every
  // state-based-action pass from the CARD'S OWN oracle text (this card's own text has no CDA; the
  // "power = mana value" clause is on Zur, a different card) and would otherwise be wiped out the
  // next pass. Persists only while this permanent stays this same object on the battlefield —
  // cleared on any zone change (resetForZoneChange/moveCardBetweenVisibleZones), matching the
  // ability's own "only a creature on the battlefield" wording.
  animatedAsCreature?: boolean;
  // "Enchanted/equipped creature phases out." (Vanishing). Enforced at canAttack/canBlock and
  // chooseRemovalTarget (AppFlow.tsx) rather than every board-scanning function — see applyPhaseOut's
  // doc comment for the scoping rationale. Cleared (phasing back in) at its controller's next untap
  // step, same as a real untap.
  phasedOut?: boolean;
  // Phased out only because the permanent it is attached to did (rule 702.26g): it phases in with that host, never on its own.
  phasedOutIndirectly?: boolean;
  role: string;
  zone: ZoneName;
  tapped?: boolean;
  summoningSick?: boolean;
  // GameSession.turn at which this permanent last entered the battlefield (set by playCardFromZone); lets agents see what was cast THIS turn.
  enteredTurn?: number;
  // The zone this permanent entered the battlefield from (stamped next to enteredTurn on every entry path that knows it: moveCardAcrossSeats,
  // playCardFromZone, tutor-to-battlefield). Undefined for tokens/copies (they come from no zone) and for old saves. "If they entered or were cast
  // from a graveyard" (Twilight Diviner) reads this.
  enteredFrom?: ZoneName;
  attacking?: boolean;
  // Damage marked on a creature this turn (rule 120.6): it dies when this reaches its toughness, and it all wears off in the cleanup step.
  damage?: number;
  attackTargetId?: string;
  blockDecided?: boolean;
  blocking?: boolean;
  blockingTargetId?: string;
  // "Can block an additional creature each combat": the second attacker it blocks.
  extraBlockingTargetId?: string;
  // Set on the ATTACKING creature when it has two or more blockers: the order (blocker card ids)
  // its controller assigns combat damage in — first entry gets lethal before any excess moves to
  // the next (rule 509.2/510.1c). Undefined/single-blocker attacks don't need it.
  damageAssignmentOrder?: string[];
  commander?: boolean;
  commanderTax?: number;
  token?: boolean;
  // Kernel token stacks (components/game/tokenStacks.ts): this card stands for stackCount identical tokens (their ids, first = this card's id); stackSelected = how many are picked right now.
  stackCount?: number;
  stackIds?: string[];
  stackSelected?: number;
  tokenSourceCardId?: string;
  // The seat this card truly belongs to, distinct from whichever seat's zone array currently
  // holds it — set whenever a card changes controller (reanimation, theft, temporary control
  // change) so it still goes to its OWNER's graveyard when it eventually dies, per rule 404.4/
  // "permanents are put into their owner's graveyard," not whoever controls it at the time.
  // Undefined means "never changed hands" (owner == whichever seat currently holds it, which is
  // still true for the overwhelming majority of cards — only reanimation/theft effects set this).
  ownerSeatId?: string;
  // Which seat may currently cast/play this card while it sits in exile (impulse-draw effects
  // like "exile the top card, you may play it this turn," or steal-and-play effects like
  // Praetor's Grasp). Undefined means it's just a normal exiled card with no play permission.
  exiledPlayableBySeatId?: string;
  // The last turn number this exile-play permission is valid through; undefined means no time
  // limit (Praetor's Grasp-style "for as long as it remains exiled" — only losing exile ends it).
  exiledPlayableUntilTurn?: number;
  // Set when the exile-play permission also waives the mana cost (Mind's Dilation-style "you may
  // cast that card without paying its mana cost") — undefined/false means the normal cost still
  // applies, same as any other exile-cast permission.
  exiledPlayableFree?: boolean;
  // A hideaway card may be cast at any time it becomes playable, ignoring normal timing (but a land still needs its land drop).
  exiledPlayableAnyTime?: boolean;
  // "Exile ... until this enchantment leaves the battlefield." (Grasp of Fate): the id of the permanent that holds this card in exile;
  // when that permanent is no longer on the battlefield the card returns to the battlefield under its owner's control.
  exiledUntilSourceLeaves?: string;
  // Myriad token copies: "Exile the tokens at end of combat."
  exileAtEndOfCombat?: boolean;
  // "Exile it at the beginning of the next end step." (Mimic Vat's token, Saheeli the Gifted's -7 copies) — dropped by applyEndStepEffects.
  exileAtEndStep?: boolean;
  // Hellkite Courser: a commander put onto the battlefield "Return it to the command zone at the beginning of the next end step" (dropped by applyEndStepEffects).
  returnToCommandAtEnd?: boolean;
  // Memnarch: "Target permanent becomes an artifact in addition to its other types." (no duration; folded into grantedTypes by the type-grant pass)
  permanentlyArtifact?: boolean;
  // Imprisoned in the Moon: what the enchanted permanent was before it became a colorless land (restored when the Aura leaves).
  imprisonedOriginal?: { typeLine: string; oracleText: string; power?: string; toughness?: string; colors: string[]; abilitiesStripped?: boolean; counters?: VisibleCard["counters"] };
  // Seat ids this creature dealt combat damage to this turn (Steel Hellkite's "{X}: Destroy each nonland permanent with mana value X whose controller was dealt combat damage by this creature this turn").
  damagedPlayersThisTurn?: string[];
  // Set on an artifact the moment its controller taps it for mana (spendManaSources); read once by the Treasure Nabber watcher in the state-based pass, then cleared.
  justTappedForMana?: boolean;
  // Set when this permanent was tapped to pay for something (mana that was spent, an activated ability's {T} cost, convoke/crew/orb taps). A human cannot manually untap a
  // tapped permanent carrying it (engine/tapUsed.ts); the untap step and real untap effects clear it.
  tapUsed?: boolean;
  // Treasure Nabber: "gain control of that artifact until the end of your next turn" — the owner to give it back to, and when (the stealer's end step on a later turn than afterTurn).
  nabbedFromSeatId?: string;
  nabbedUntil?: { seatId: string; afterTurn: number };
  // Manifest (Dissection Tools): the real card behind a face-down 2/2.
  faceDownCardName?: string;
  // Imprint (Mimic Vat): the id of the permanent this exiled card is imprinted on ("a card exiled with this artifact").
  imprintedOnId?: string;
  // The human's pick for an "enter as a copy of ..." replacement (Cursed Mirror, Mirrormade), set on the hand card before it is cast; "none" declines.
  chosenCopyTargetId?: string;
  // Vanishing / fading: the time or fade counters have been put on (done lazily at the first upkeep).
  timeCountersInitialized?: boolean;
  // Renown: the creature has become renowned.
  renowned?: boolean;
  // Goaded (the Undercity's Arena): attacks each combat if able until the goading player's next turn.
  goaded?: { bySeatId: string };
  // Echo: this permanent's echo cost has been dealt with (paid, or it was sacrificed).
  echoResolved?: boolean;
  // The human's picks for which creatures to tap for an alternative cost (Sephara, Sky's Blade), set on the hand card before the cast.
  chosenTapAltIds?: string[];
  // The human's pick for X (or how many times a multikicker is paid / whether a kicker is paid), set on the hand card before the cast.
  chosenCastX?: number;
  // The human's picks for "As an additional cost to cast this spell, discard a card" (Thrill of Possibility), set on the hand card before the cast.
  chosenAdditionalDiscardIds?: string[];
  // Cursed Mirror: what this permanent was before it became a copy of a creature until end of turn; restored when the turn ends.
  temporaryCopyOriginal?: Pick<VisibleCard, "name" | "typeLine" | "oracleText" | "manaCost" | "manaValue" | "colors" | "colorIdentity" | "power" | "toughness" | "imageUris">;
  // A PERMANENT copy ("enters as a copy of ...": Estrid's Invocation, Clone, Mirrormade): what the real card is. The engine keeps one object per
  // card, so this snapshot is what resetForZoneChange restores when the permanent leaves the battlefield (rule 707.? a copy that changes zones
  // is just the card again), e.g. Estrid's Invocation exiled by its own upkeep rider returns as Estrid's Invocation, not as the old copy.
  copyOriginal?: Pick<VisibleCard, "name" | "typeLine" | "oracleText" | "manaCost" | "manaValue" | "colors" | "colorIdentity" | "power" | "toughness" | "imageUris">;
  // Dragonhawk, Fate's Tempest: a card exiled by it that is still in exile at the beginning of its controller's next end step costs
  // each opponent this much life (the damage dealer is named for the log).
  exileEndStepDamage?: { sourceName: string; controllerSeatId: string; amount: number };
  // "Until end of turn, Nogi becomes a Dragon ..." — the type line before the temporary change, restored at end of turn.
  temporaryOriginalTypeLine?: string;
  // Eldritch Evolution / Natural Order-style "mana value X or less, where X is 2 plus the sacrificed creature's mana value": the mana value of the
  // creature sacrificed as this spell's additional cost, stamped on the spell when the cost is paid.
  sacrificedManaValue?: number;
  // Hideaway: the land whose "look at the top N, exile one face down" put this card here.
  hideawaySourceId?: string;
  // "As this enters, choose Khans or Dragons." (Outpost Siege): the label picked, which gates the matching bullet.
  chosenMode?: string;
  // Set when a "gain control...until end of turn" effect (Threaten-style) moved this permanent to
  // a new controller's battlefield — cleared, and control reverted to ownerSeatId, by
  // clearTemporaryBuffs at the next turn change, same timing as temporaryPowerBonus.
  temporaryControlChange?: boolean;
  battlefieldPosition?: {
    x: number;
    z: number;
  };
  power?: string;
  toughness?: string;
  loyalty?: string;
  counters?: Array<{
    kind: string;
    count: number;
  }>;
}

interface PlayerBoardState {
  commander?: VisibleCard;
  hand: VisibleCard[];
  battlefield: VisibleCard[];
  graveyard?: VisibleCard[];
  exile?: VisibleCard[];
}

export interface GameEvent {
  id: string;
  at: string;
  seatId?: string;
  message: string;
  detail?: string;
  // Set on the "<Card> phases out." / "<Card> phases in." log lines so the table can animate the change (cards keep the steady-state `phasedOut` flag).
  phasing?: { cardId: string; direction: "out" | "in" };
}

// A snapshot of one agent seat's most recent LLM decision, kept purely for the "thinking" HUD
// badge/modal (AppFlow -> ThreeGameTable) — UI/debug state, not real game-rules state, so it never
// touches GameSession itself. reason may be "" for deterministic fallback decisions (no LLM
// round-trip happened, e.g. a JSON-parse failure or network error on the /api/agents/action call).
export interface AgentReasoning {
  label: string;
  reason: string;
  purpose: string;
  at: string;
  // The agent's internal "argue with itself" pass over its top candidate actions before committing
  // — only requested for main_phase/priority_response purposes (see app/api/agents/action/route.ts),
  // since asking for it on every attack/block declaration too would meaningfully slow the game down
  // for a small local model with no proportional benefit (those choices are already fairly
  // mechanical). Undefined for deterministic-fallback decisions and for purposes that don't ask for it.
  deliberation?: string;
  // What the agent was looking at and choosing between (for the 🧠 chat): a plain-text board summary, the top scored options, the chosen id.
  situation?: string;
  options?: Array<{ id: string; label: string; score: number; reasons?: string[] }>;
  chosenId?: string;
  turn?: number;
  phase?: string;
  // This agent's own earlier decisions (oldest first, at most 12), so it can be asked about something it did a few moves ago.
  history?: Array<{ turn?: number; phase?: string; purpose: string; label: string; reason: string }>;
}

export interface GameSession {
  id: string;
  createdAt: string;
  status: "lobby" | "deckbuilding" | "ready" | "playing" | "complete";
  winnerSeatId?: string;
  /** the game ended in a draw (no winner, every player draws): a mandatory infinite loop (CR 104.4b), all players losing at once */
  drawn?: boolean;
  /** why the game ended when it was not a plain win (shown in the game-over dialog) */
  endReason?: string;
  activePlayerId?: string;
  phase: string;
  turn: number;
  xmage: {
    enabled: boolean;
    status: "not_configured" | "offline" | "connected" | "error";
    matchId?: string;
    message: string;
  };
  seats: PlayerSeat[];
  events: GameEvent[];
  // A monotonic counter (not wall-clock time) stamped onto continuous effects as they're created
  // (Aura attaches, Equipment equips, ...) so layer 7b's "the newest effect wins" rule has
  // something real to compare when multiple effects would otherwise conflict.
  effectTimestampCounter?: number;
  // Creatures destroyed since the last drain, recorded here because destroyCreatures() is a pure
  // session transformer with no access to the trigger-queueing machinery (which lives in
  // AppFlow's component scope). The setSession choke point drains this after every state-based
  // action pass, looks up "whenever a creature dies" triggers against it, and clears it — so every
  // death path (combat, removal spells, sacrifice, state-based 0-toughness) fires death triggers
  // uniformly instead of each call site having to remember to do it.
  // attachedSourceIds: ids of any Equipment/Aura that were attached to this card at the moment it
  // died, captured before the same state-based-action pass clears their attachedToId (since the
  // creature is already gone from the battlefield by then) — "whenever equipped/enchanted creature
  // dies" triggers need this snapshot rather than the (by-then-cleared) live attachedToId.
  // sacrificed: this permanent was sacrificed (not destroyed) — "whenever a player sacrifices another permanent" watchers (Mazirek) read it.
  pendingDeaths?: Array<{ seatId: string; card: VisibleCard; attachedSourceIds?: string[]; sacrificed?: boolean }>;
  // Same idea as pendingDeaths, for a permanent that enters the battlefield WITHOUT going through
  // spell-cast resolution (which already queues its own ETB triggers directly) — reanimation
  // (moveCardAcrossSeats), and a search/tutor landing on the battlefield (moveLibraryCardToDestination)
  // are both pure functions with no access to the trigger-queueing machinery either. Reproduced live
  // as Avenger of Zendikar returned via Virtue of Persistence never creating its Plant tokens.
  pendingEntries?: Array<{ seatId: string; card: VisibleCard }>;
  // "Couldn't resolve" occurrences (src/engine/unresolved.ts): effect clauses the legacy engine could not apply. Dev/observer record; the player-facing line is the event log entry (detail "Unresolved").
  // posted: set once the host client has sent it to the dev disk log.
  unresolvedEffects?: UnresolvedEffectRecord[];
  // Same idea again, for "whenever a creature you control deals combat damage to a player, ..."
  // (Toski, Bearer of Secrets, ...) — applyCombatDamageToTarget (called from both the unblocked and
  // the blocked-with-trample paths) is also a pure function with no access to the trigger-queueing
  // machinery, and critically knows something the generic phase-trigger sweep never could: whether
  // this specific creature's damage actually landed on a player this combat, as opposed to merely
  // being on the battlefield during the combat damage step. Before this field existed, that whole
  // clause shape was matched by the generic "combat damage step" phase trigger instead (it contains
  // the substring "combat damage"), which fires unconditionally once per step regardless of whether
  // the creature was blocked, unblocked-but-dealt-no-damage, or not attacking at all — reproduced
  // live as Toski, Bearer of Secrets drawing a card off combat damage it dealt to a blocking
  // creature, not a player. Only ever appended to for a player target (not a planeswalker — rule
  // 120.3g explicitly excludes those from "deals combat damage to a player") and damageKind
  // "combat" (not e.g. Lightning Bolt).
  // damagedSeatId: the player who actually took the damage — needed by a board-wide watcher (Gix,
  // Yawgmoth Praetor's "whenever a creature deals combat damage to ONE OF YOUR OPPONENTS," symmetric
  // across every seat, not just seatId's own creatures) to check whether that player is an opponent
  // of the WATCHING seat, not of the dealing creature's controller.
  pendingCombatDamageToPlayer?: Array<{ seatId: string; card: VisibleCard; damagedSeatId: string; amount?: number }>;
  // Every attacker declared this combat, queued for "Whenever <this creature / a creature> attacks"
  // triggers. The old generic declare-attackers phase sweep fired those once per phase entry for any
  // permanent with "attacks" text, whether or not the creature actually attacked (Grave Titan, Eternal
  // Taskmaster, Drakuseth, Tyrant's Familiar, ...). declareAttack is a pure transformer with no access
  // to the trigger-queueing machinery, so it records the attack here and a component effect drains it.
  // Same idea for blockers: filled by assignBlockers, drained by a component effect that queues "whenever this creature blocks"
  // / "attacks or blocks" triggers (Elder Gargaroth).
  pendingBlockDeclarations?: Array<{ seatId: string; card: VisibleCard; attackerSeatId: string }>;
  // Extra combat phases still owed this turn (Hellkite Charger, Scourge of the Throne): when end of combat is passed, the turn
  // goes back to beginning of combat instead of on to the second main phase.
  extraCombatsPending?: number;
  // Card ids of spells currently on the stack. A cast spell's card stays in its source zone until it resolves, so every hand-based
  // choice (discard, connive, put back) must skip these (src/lib/stackedCards.ts). Stamped by the setSession choke point.
  stackSpellCardIds?: string[];
  // Creatures that left the battlefield WITHOUT dying (bounced, exiled, put into a library): "whenever a creature you control leaves the
  // battlefield" watchers react to these. Deaths come through pendingDeaths instead. Drained by a component effect.
  pendingLeaves?: Array<{ seatId: string; card: VisibleCard }>;
  // "Each player sacrifices N creatures" (Necrotic Hex): a human with more candidates than N chooses which; the pure resolver leaves their
  // sacrifice undone and records it here, and a component effect opens the picker.
  // A discard the human must choose themselves (forced discards, "discard a card, then draw"): the pure resolver records it here instead of
  // discarding the heuristic worst card, and a component effect opens the picker. thenDraw: cards drawn after the discard.
  pendingDiscardChoices?: Array<{ seatId: string; count: number; sourceName: string; thenDraw?: number }>;
  // Discover: a human chooses between casting the found card for free and putting it into their hand. The card waits in exile with a free-cast
  // permission until they answer.
  pendingDiscoverChoices?: Array<{ seatId: string; cardId: string; cardName: string; sourceName: string }>;
  // Punisher effects ("loses N life unless that player sacrifices a nonland permanent or discards a card", repeated): a human victim chooses
  // each time; the resolver records the remaining repetitions here.
  pendingPunisherChoices?: Array<{ seatId: string; sourceName: string; lifeAmount: number; times: number }>;
  // Braids, Arisen Nightmare's end-step trigger, one question per human who must answer, drained by a component effect: the
  // controller's "you may sacrifice a permanent" (stage "controller"), then each human opponent's "you may sacrifice a permanent
  // that shares a card type, or lose 2 life and let Braids' controller draw" (stage "opponent").
  // Rishkar's Expertise: a free cast of a hand card with mana value <= maxManaValue, offered to seatId once the spell has resolved.
  pendingFreeCastChoices?: Array<{ seatId: string; sourceName: string; maxManaValue: number }>;
  pendingBraidsChoices?: Array<{
    stage: "controller" | "opponent";
    seatId: string;
    braidsSeatId: string;
    sourceName: string;
    sourceCardId: string;
    typeFilter?: string;
    remainingOpponentIds?: string[];
  }>;
  // Initiative (rule 725): the player who has it ventures into the Undercity at each of their upkeeps; combat damage to them takes it.
  initiativeSeatId?: string;
  // Each player's progress through the Undercity: the room they are in (the last room means it was completed and the next venture starts over).
  undercityRooms?: Record<string, string>;
  // Rooms just entered whose effect still has to be put on the stack, and branches a human has to choose between.
  pendingVentureRooms?: Array<{ seatId: string; room: string }>;
  pendingVentureChoices?: Array<{ seatId: string; options: string[] }>;
  // The turn the monarch's end-step card was already drawn (so the End Turn shortcut and the end step itself never both draw).
  monarchDrawTurn?: number;
  pendingSacrificeChoices?: Array<{ seatId: string; sourceCardId: string; sourceCardName: string; count: number; typeFilter?: string }>;
  // "Put N counters on a creature you control" effects that resolved inside a pure session transformer (Breena, the Demagogue) and
  // still need the human to pick the creature; the picker opens from here (see the pendingCounterChoices drain effect in AppFlow).
  pendingCounterChoices?: Array<{ seatId: string; sourceCardId: string; sourceCardName: string; counterKind: string; amount: number; restrictToYourControl: boolean }>;
  // A land with "As this land enters, you may pay N life. If you don't, it enters tapped" that a human just played: it entered tapped and the
  // yes/no to pay for it untapped opens from here (see the pendingShockChoices drain effect in AppFlow).
  // A real choice a HUMAN owes in the middle of a pure resolution (Toxic Deluge's X, Council's Judgment's vote, Crackle with Power's targets, Brudiclad's token):
  // the resolver parks it here and the component opens a prompt (see the pendingPlayerChoices drain effect and resolveDeferredChoice in AppFlow).
  pendingPlayerChoices?: Array<{ seatId: string; sourceCardId: string; sourceCardName: string; prompt: string; options: Array<{ label: string; value: string }>; resolver: string; data: Record<string, unknown> }>;
  pendingShockChoices?: Array<{ seatId: string; cardId: string; cardName: string; life: number; revealTypes?: string[] }>;
  pendingAttackDeclarations?: Array<{ seatId: string; card: VisibleCard; defendingSeatId: string }>;
  // Rule 724: the player who is currently the monarch (Court of Grace, Skyline Despot, Marchesa's Decree). They draw
  // an extra card at the beginning of their end step, and a creature that deals combat damage to them makes its
  // controller the monarch instead.
  monarchSeatId?: string;
  // Dedup keys ("turn:sourceCardId:effectKind") for triggered effects restricted by a trailing
  // "Do this only once each turn" clause — resolveTriggerEffect() is a pure function with no
  // per-turn ref to check against, so the dedup state lives on the session itself instead.
  onceEachTurnEffectsUsed?: string[];
  // Circuit breaker for common-trigger resolution: counts how many have resolved this turn so an
  // unbounded self-recursive chain (e.g. a self-copying permanent whose "once each turn"
  // restriction is per-object, not per-player, so each fresh copy can trigger again) gets stopped
  // instead of looping forever. Self-resets when the turn number changes.
  triggerChainGuard?: { turn: number; count: number };
  // Mana a resolving trigger or loyalty ability adds to a seat's pool (Sarkhan Unbroken's +1): the mana pool lives in UI state, so the engine parks the grant here and the game-effects hook drains it.
  pendingManaGrants?: Array<{ seatId: string; colors: string[]; sourceName: string }>;
  // A library search a HUMAN owes from a resolving scripted trigger (Tiamat, exploit tutors): the game-effects hook opens the library picker from it.
  pendingScriptedSearch?: Array<{ seatId: string; sourceCardId: string; sourceCardName: string; script: string }>;
  // Turn and seats whose creature or planeswalker was dealt EXCESS damage this turn (Rith, Liberated Primeval's end-step trigger).
  excessDamageTurn?: { turn: number; seatIds: string[] };
  // Rule 702.8/119.7a-adjacent: "Prevent all combat damage that would be dealt this turn." (Spore
  // Frog, and any other Fog-shaped sacrifice ability) — same self-resetting-by-turn-number
  // convention as triggerChainGuard above rather than a separate cleanup step at end of turn:
  // resolveCombatDamage checks this against the CURRENT session.turn, so it's automatically inert
  // again once the turn actually changes, with nothing needing to clear it explicitly.
  // exceptType: "...by non-Spider creatures." (Arachnogenesis) — an exclusion from the prevention,
  // not a further restriction of it: creatures whose typeLine includes this type still deal combat
  // damage normally, while everyone else's is blocked. undefined keeps Spore Frog's original
  // all-or-nothing behavior unchanged.
  combatDamagePrevented?: { turn: number; exceptType?: string };
  // "Prevent all combat damage that would be dealt to you this turn. For each 1 damage prevented this way, create a ... token." (Inkshield):
  // a per-player shield that lasts for the turn it was made.
  // Rule 508.1: attackers are declared once, at the start of the step. The creatures that could be declared (fixed when the first attacker is
  // chosen) - anything that arrives afterwards (a Utvara Hellkite token, even one given haste) can't join this combat.
  attackPool?: { turn: number; ids: string[] };
  // General damage-prevention shields (src/lib/damagePrevention.ts): every damage path consults these through applyDamagePrevention. Expire when the turn changes.
  damageShields?: DamageShield[];
  // Damage dealt to each player so far this turn (any source, combat or not): Spinerock Knoll's "an opponent was dealt 7 or more
  // damage this turn". Starts over whenever the turn number changes.
  damageThisTurn?: { turn: number; bySeat: Record<string, number> };
  // Creatures that died under each player's control so far this turn (Gorma, the Gullet's "for each creature that died under your control this turn").
  creaturesDiedThisTurn?: { turn: number; bySeat: Record<string, number> };
  // Nontoken creatures that died this turn, all players together (Gadrak, the Crown-Scourge).
  nontokenCreaturesDiedThisTurn?: { turn: number; count: number };
  // Rule 500.7: "Take an extra turn after this one." (Temporal Mastery, Time Warp, ...) — a FIFO
  // queue of seatIds, consumed one entry per turn-change instead of the normal rotation. Queuing
  // rather than mutating activePlayerId/turn order directly means the two turn-change call sites
  // (resolvePhaseAdvance's end-of-cleanup branch, resolveEndTurn) share one insertion point
  // (nextSeatForTurn in AppFlow.tsx) without needing to know about each other.
  extraTurnsQueue?: string[];
  // Rule-text equivalent of "there is an additional beginning phase after this phase" (Shadow of
  // the Second Sun, enchanting a player): rather than reworking phase advancement from a fixed-
  // array index into a general queue, resolvePhaseAdvance (AppFlow.tsx) special-cases the two
  // transitions this affects — postcombat main phase -> untap step instead of -> end step, and
  // (while this is set) draw step -> end step instead of -> precombat main phase — so the inserted
  // untap/upkeep/draw steps are the SAME real phases everything else already fires triggers off of
  // (Mystic Remora's cumulative upkeep, other "at the beginning of your upkeep" cards, ...), not a
  // separate hand-rolled resolution path. Cleared once the inserted draw step hands off to end step.
  extraBeginningPhaseActive?: boolean;
  // One-shot draws scheduled by a spell that already finished resolving and left the stack (Arcane
  // Denial's "Its controller may draw up to two cards at the beginning of the next turn's upkeep.
  // You draw a card at the beginning of the next turn's upkeep.") — there's no per-permanent
  // ability to hang this off of (the spell itself is long gone to the graveyard by the time that
  // upkeep arrives), so it's tracked here instead and applied by runPhaseActions the next time
  // ANY seat's upkeep step begins (this is "the next turn's upkeep" overall, not each player's own
  // next upkeep), then cleared regardless of whether the queue was empty.
  pendingUpkeepDraws?: Array<{ seatId: string; amount: number; sourceName: string }>;
  // One-shot delayed "at the beginning of the next end step / your next upkeep" triggers created by resolved effects (rule 603.7). The phase-trigger
  // registry (src/lib/phaseTriggers.ts) puts each on the stack the first time its step begins after creation and removes it.
  delayedPhaseTriggers?: DelayedPhaseTrigger[];
  // Rule 603.2/700.4-adjacent: "Whenever one or more cards leave your graveyard, ..." (Willow Geist,
  // Insidious Roots) — same "pure transformer notices something happened but has no access to the
  // trigger-queueing machinery" shape as pendingDeaths/pendingEntries/pendingCombatDamageToPlayer
  // above, batched by EVENT rather than by card: "one or more" fires once per event no matter how
  // many cards left in that one event (a graveyard-exile effect emptying a 12-card graveyard is one
  // trigger, not twelve), so cards is an array on a single queue entry rather than one entry per
  // card. seatId is the graveyard's OWNER (the "your" in the text), which is not always the seat
  // that gained/moved the card (e.g. an opponent's Reanimate targeting your graveyard).
  pendingGraveyardDepartures?: Array<{ seatId: string; cards: VisibleCard[] }>;
}

export interface AgentAction {
  actionType:
    | "keep_hand"
    | "mulligan"
    | "play_land"
    | "cast_spell"
    | "cast_commander"
    | "activate_ability"
    | "attack"
    | "block"
    | "pass_priority"
    | "end_turn";
  legalActionId?: string;
  targetIds: string[];
  cardId?: string;
  manaPlan?: string;
  reason: string;
  // The agent's own written-out argument with itself over its top candidate actions, weighing what
  // each accomplishes against what it costs or risks, before settling on legalActionId — see
  // AgentReasoning.deliberation for where this ends up surfaced.
  deliberation?: string;
  fallbackAction: "pass_priority" | "end_turn";
}

export interface UnresolvedEffectRecord {
  key: string;
  cardName: string;
  clause: string;
  abilityKind: string;
  engine: "legacy" | "kernel";
  decks: string[];
  turn: number;
  phase: string;
  seatKind: "human" | "agent";
  at: string;
  gameId: string;
  posted?: boolean;
}
