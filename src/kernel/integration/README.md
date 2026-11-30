# src/kernel/integration: foundations for running the kernel engine behind the existing table

Status: groups 1, 2 and 3a of `docs/kernel-integration-plan.md` (kernel read API, card packs + `KernelSession`, reverse adapter). Nothing here is wired into
the UI yet (`AppFlow`, `ThreeGameTable` and the legacy engine are untouched). Pure TypeScript: no React, no DOM, no fs, except the three files marked Node.

| file | role |
|---|---|
| `../engine/legal.ts` | `legalActions(state, player, ctx)`, `canRespond`, `effectiveView(s)` (exported from `src/kernel/engine/index.ts`) |
| `toSession.ts` | `toSession(state, viewer, env, previous?) -> GameSession`; `cardForObject`, `manaPoolsOf`, `legacyPhase` |
| `tableState.ts` | `toTableState(state, viewer, env, previous?)`: session + priority + stack panel + decision + declaring; `stackViews`, `decisionView` |
| `eventLog.ts` | kernel events -> legacy log lines (`formatEvent(s)`), viewer-safe names |
| `kernelSession.ts` | `KernelSession`: the host object (dispatch, decide, view, log, save / restore, hand-off from a legacy session) |
| `cardPack.ts` | `CardPack` JSON type, `packKit(packs)` (lookup + CardDb + display), `fetchPacks`, `displayFromDef` (browser-safe) |
| `packLookup.ts` | `packDraftLookup(kit)`: a browser-safe `DraftLookup` for the forward adapter (hand-off) |
| `nodePack.ts` (Node) | `buildPack(slug)`: builds a pack from `data/kernel-drafts`, `data/cards.db`, the legacy card catalog and `decks/**.txt` |
| `testgame.ts`, `randomPlay.ts` (tests) | real Wretched Ranks games (`realGame`, `mini`) and a seeded random player over `legalActions` |
| `../../../scripts/kernel-bundle-drafts.ts` (Node) | `npm run kernel:bundle-drafts`: writes `public/kernel-packs/<deck>.json` |

## 1. legalActions and effectiveView (src/kernel/engine/legal.ts)

```ts
legalActions(state, player, ctx, opts?: { mana?: boolean }): LegalAction[]
canRespond(state, player, ctx): boolean               // any non-mana action besides passing
effectiveView(state, objectId, ctx): ObjectView        // the object after layers, for display
effectiveViews(state, ctx, ids): Record<ObjId, ObjectView>
```
What is listed (all for the asking player only):

| situation | entries |
|---|---|
| a decision is open | none for anybody but its owner; for the owner ONE `answerDecision` entry with the full `pending` (options) and ready `choices` (single picks, yes / no, `[]` when min 0, cancel) |
| a declaration is awaited (`combat.expect`) | `declareAttackers` (candidates with their legal defenders, `mustAttack`, a minimal legal declaration in `action`) for the attacker, `declareBlockers` (candidates with the attackers each may block) for each defender that owes one |
| the player holds priority | `playLand` (per face for modal double-faced cards, also from exile / top of library by permission), `castSpell` (per face and per way of casting: normal / flashback / escape / alternative; from hand, command zone, graveyard, exile, library top when a cast option or permission allows), `activateAbility` (every activated and mana ability whose zone matches), `passPriority` |
| anything else | `[]` |

Consistency with `resolve` is by construction: each `playLand` / `castSpell` / `activateAbility` candidate is run through `resolve` (which clones the state; the
input is never touched) and only listed when accepted. A cast or activation that asks questions is followed with least-committal answers to check that it can
be PAID; one that ends in `cannot_pay` is not listed (the kernel asks for payment last, so otherwise the player would only find out after answering everything).
Each entry carries `asks` (first question: `choose_targets`, `choose_modes`, `choose_x`, ...) and, for targets, `targetOptions`. In continue mode an ability the
kernel would only report as `unresolved` (nothing performed) is not listed. The property test (`legal.test.ts`) plays seeded random Wretched Ranks games through
`legalActions` and re-checks every listed action, every answer choice and a sample of declarations against `resolve` (4 games x 160 positions).
Cost: about 10-15 ms per position on a real Commander board (one `resolve` per candidate); `canRespond` / `{mana:false}` skip the mana abilities.
Known limits: attack / block taxes are not pre-checked (a declaration can still be refused `cannot_pay`); no target combinations are enumerated (only the first question).

`effectiveView` fields: name, types, subtypes, supertypes, colors, manaValue, power / toughness (after layers and counters), printedPower / printedToughness,
keywords, abilities (effective, with text), `grantedAbilities`, `abilitiesStripped`, `lostKeywords`, owner, controller, zone, tapped, `summoningSick` (the kernel's
own predicate: controlled since before the controller's turn began, haste exempt), damage, counters, `attachedTo` / `attachments`, token, isCommander, faceDown,
face, attacking / `attackTarget`, blocking / `blockedAttackers`, `cantAttack`, `cantBlock`, loyalty.

## 2. toSession: the legacy GameSession from kernel state

`toSession(state, viewer, env, previous?)` takes the FULL state and the viewer (a player id or `SPECTATOR`), applies `viewFor` first, and builds the session only
from what the viewer may see. Effective characteristics come from `effectiveViews` (layers), display data from `env.display(cardName)` (the pack), with the card
definition as fallback. `previous` (the last result) makes every unchanged card / seat / board array / the session itself the SAME object.

`env = { ctx, display?, seats?, log?, legacyIds?, id?, createdAt? }`: `seats` = per player `{kind, agentName, remoteSlot}` (default: the viewer is the only human);
`log` = this viewer's log lines (newest first, `KernelSession` keeps them); `legacyIds` = kernel id -> legacy card id after a hand-off.

Card ids are the kernel ids (`#12`); stubs are `hidden:<seat>:<zone>:<i>` like `multiplayer/view.ts`. Use `toTableState` for the rest of what the table is given
(`prioritySeatId`, `priorityPasses`, `requiredPasses`, `manaPools`, `pendingAction` = top of the stack, `stackActions` = the rest, `decision`, `waitingFor`, `declaring`).

### Coverage table (legacy field -> what toSession does)

Filled = copied / derived from kernel state; Default = left unset (the renderer treats it as "no badge / no bonus"); Gap = kernel cannot say.

**GameSession**

| field | status |
|---|---|
| `id`, `createdAt` | filled from `env` (defaults: `kernel-session`, `""`) |
| `status` | derived (`playing`, or `complete` when `gameOver`) |
| `winnerSeatId` | filled from `gameOver.winner` |
| `activePlayerId`, `turn` | filled (`turn.active`, `turn.number`; same counting as the legacy engine) |
| `phase` | derived: kernel phase -> legacy phase name (`first_strike_damage` -> "combat damage step") |
| `xmage` | default (`not_configured`) |
| `seats` | filled (below) |
| `events` | filled from `env.log` (`KernelSession.log(viewer)`: viewer-filtered kernel events as text, `unresolved` lines carry `detail: "Unresolved"`) |
| `monarchSeatId` | filled from `state.monarch` |
| `stackSpellCardIds` | derived (spell objects on the stack) |
| `initiativeSeatId`, `undercityRooms` | Gap (kernel has no initiative / Undercity) |
| every `pending*` queue, `unresolvedEffects`, `damageShields`, `delayedPhaseTriggers`, `extraTurnsQueue`, `attackPool`, turn counters (`damageThisTurn`, ...) | Default: legacy engine bookkeeping with no meaning in kernel mode (kernel decisions come through `TableState.decision`) |

**PlayerSeat**

| field | status |
|---|---|
| `id`, `name`, `life`, `hasLost` | filled |
| `kind`, `agentName`, `remoteSlot` | filled from `env.seats` (viewer = human by default) |
| `commanderDamage` | filled (kernel `commanderDamage[victim]`, keys mapped to card ids) |
| `poison`, `experienceCounters` | filled from player counters |
| `emblems` | filled from emblem objects in the command zone |
| `floatingMana` | filled (plain pool; restricted `manaUnits` are a Gap) |
| `library` | stubs of the right length (the top card is real when its owner may look at it); `zones.*` counts filled |
| `board.hand` | the viewer's cards; stubs (right count) for everybody else |
| `board.battlefield` | permanents controlled by the seat; `board.graveyard`, `board.exile` (another player's face-down exile = stub), `board.commander` (the commander card while in the command zone) |
| `deck`, `drawnThisTurn`, `createdTokenThisTurn`, `lifeAtTurnStart`, `nextSpellHas*`, `noMaximumHandSize`, `creatureAttackBans`, `lockedUntilSeatTurn`, `lossReason` | Default |

**VisibleCard** (only fields the renderer or the shared predicates read are listed; everything else is Default)

| field | status |
|---|---|
| `id`, `name`, `typeLine`, `oracleText`, `manaCost`, `manaValue`, `colors`, `colorIdentity`, `producedMana`, `imageUris`, `faces`, `role`, `zone` | filled (pack display data; `typeLine` is the effective one on the battlefield when layers changed the types; tokens: "Token ..." line, keywords + ability text as oracle text; DFCs: face name / face text, `unlockedFaceIndices`) |
| `power`, `toughness`, `setPowerOverride`, `setToughnessOverride` | derived so that `effectivePower` / `effectiveToughness` return exactly the kernel's number: printed strings, plus an override (= effective minus the +1/+1 / -1/-1 counter bonus) only when they differ |
| `loyalty` | the live loyalty (view value); the loyalty counter is also listed in `counters` (the inspector tile and the table badge read it) |
| `counters` | filled |
| `tapped`, `damage` | filled |
| `summoningSick` | derived from the kernel predicate (creature, no haste, controlled since after its controller's turn began): `isSummoningSick(card)` of `src/lib/summoningSickness.ts` agrees |
| `attacking`, `attackTargetId`, `blocking`, `blockingTargetId`, `extraBlockingTargetId` | filled from `combat` |
| `attachedToId` | filled (valid hosts only) |
| `abilitiesStripped`, `lostKeywords` | derived from layer 6 (all printed abilities gone / printed keywords no longer present) |
| `grantedKeywords` | derived (effective keywords that the printed text does not have), `grantedManaAbilityText` / `grantedAbilityText` from granted abilities |
| `chosenColor`, `chosenCreatureType`, `chosenMode` | filled from `GameObject.chosen` |
| `commander`, `commanderTax` | filled (`commanderCasts * 2`) |
| `token`, `ownerSeatId` (owner != controller), `spellCopy`, `kicked` | filled |
| `faceDownCardName` | filled for the face-down card's own controller / owner; others see "Face-down card" with 2/2 |
| `exiledPlayableBySeatId`, `exiledPlayableUntilTurn`, `exiledPlayableFree` | filled from `permission_to_play` durable effects (exile pile cast button) |
| `permanentTimestamp` | filled (kernel timestamp) |
| `phasedOut` | Gap (no phasing in the kernel) |
| `enteredTurn`, `enteredFrom` | Gap (the kernel does not record them: agents that read "cast this turn" need a new field) |
| `imprintedOnId`, `hideawaySourceId`, `exiledUntilSourceLeaves`, `goaded`, `tapUsed`, `justTappedForMana`, `renowned`, `echoResolved`, `temporaryControlChange`, `copyOriginal`, `temporaryCopyOriginal`, `imprisonedOriginal`, `attachmentPowerBonus`, `grantedTypes`, `cdaPower`, `interpretedEffects`, `chosenCopyTargetId`, `chosenCastX`, ... | Default: legacy engine bookkeeping. A copy shows the copy's characteristics; the original is not exposed |
| token art | Gap: tokens get no `imageUris`; the client's existing token-art stamping (`needsTokenArt`) applies |

**Not in the session by design:** the stack (see `TableState.pendingAction` / `stackActions`), the open decision (`TableState.decision`; the legacy `PendingRuleChoice` queues are
not produced: the kernel's decisions are uniform and phase 5 renders them with one generic dialog), priority (`prioritySeatId`), mana pools (`manaPools`).

Tests: `toSession.test.ts` (46): fields, redaction (names of hidden cards never appear in the JSON), effective P/T for random positions, summoning sickness through the legacy
predicate, keyword grants through `hasKeyword`, identity stability, purity / determinism, round trip `toKernelState(toSession(k))` vs `k` with the observer's
normalised comparison on 7 real Wretched Ranks positions for both players (opponent hand and libraries excluded: they are stubs by design).

## 3. KernelSession

```ts
KernelSession.fromDecks({ ctx, display, decks: [{id, name, deck: string[], commander, kind}], seed, startPhase?, startingLife?, sink?, gameId?, now? })
KernelSession.fromState(state, opts)            // tests, saves
KernelSession.fromLegacyHandoff(legacySession, { ctx, lookup: DraftLookup | PackKit, ... })   // end of the legacy mulligans
KernelSession.restore(json, opts) / session.toJSON()

session.dispatch(player, action): DispatchResult  { ok, error?, stale?, events, pending?, version }
session.decide(player, decisionId, choice)       // answerDecision; a late answer to an old decision -> { ok:false, stale:true }
session.view(player): GameSession                // memoised per version, stable identity
session.tableState(player): TableState
session.legal(player): LegalAction[]
session.eventsFor(player, events) / viewFor(player) / pendingFor(player)   // what a remote client may be sent
session.log(player): LogLine[]                   // newest first, per viewer
session.actor                                    // who the engine waits for (decision owner, declaring player, priority holder)
session.state / version / degraded / gameOver
```
* **dispatch never throws.** A refusal changes nothing (the engine returns the original state); a thrown exception marks the session `degraded` and keeps the state before the action.
  The action's `player` must equal the sender (a client can never act for somebody else).
* **Unresolved bridge.** With `sink`, every call's FULL events go through `UnresolvedBridge` (deduped per game + card + clause + capability). Live games run `onUnsupported: "continue"` (`fromDecks`
  and `fromLegacyHandoff` set it). The viewer-filtered `unresolved` event is also a log line with `detail: "Unresolved"`.
* **Per-player logs** are formatted at dispatch time from the viewer-filtered events (a hidden draw is "draws a card"); the log keeps 300 lines per viewer.
* **Determinism.** Same decks + seed + (player, action) sequence = same states, events and logs (no `Date`, no `Math.random`; `now` is injectable, default `""`).
* **Hand-off.** `fromLegacyHandoff` runs the forward adapter at the end of the mulligans (strict hooks: cast / attack triggers are live), keeps legacy card ids on the derived session, uses the
  legacy cards' art and text, then advances out of the untap step (`advanceToPriority`). The browser has no card lookup of its own: pass `packKit(packs)` as `lookup`.

## 4. Card data in the browser: packs, not an API route

Decision: **generated per-deck JSON packs in `public/kernel-packs/`**, fetched by the browser (`fetchPacks(["wretched-ranks"])`), produced by `npm run kernel:bundle-drafts`.
* The drafts are 5.2 MB for 13 decks, but only decks that are READY (every card fully runnable: today Wretched Ranks, Tramplesaurus Rex, Keen Engineering) are bundled by default: about 150 KB per deck.
  They stay OUT of the JS bundle (lazy fetch when a kernel game starts) and out of git (`public/kernel-packs/` is git-ignored; generated from `data/kernel-drafts`, `data/cards.db` and the card catalog).
* No server route, no sqlite in the app, works with any static hosting and in a future server-authoritative host (the same pack is read from disk there). An API route would add a runtime
  dependency on `data/cards.db` for every game start and an extra failure mode for no benefit; importing the JSON as a module would put megabytes into the main bundle.
* A pack holds: engine `CardDef`s (kernel JSON + printed characteristics, including basic lands and the commander), the CardDb data (`info`, creature types), display data for the legacy table
  (art, oracle text, faces), the deck list, and `unsupported` (empty = ready). `npm run kernel:bundle-drafts -- --all` also bundles decks with unsupported cards, `--decks a,b` picks decks.
* If a pack is missing the loader fails with "run npm run kernel:bundle-drafts". Packs are regenerated whenever a draft changes (the pack carries `generatedAt`).

### Multiplayer seam (kernelMultiplayer.ts)

`KernelMultiplayerBridge.view(seat, pre?)` is the redacted per-seat view (table + legal action descriptions, no raw Actions); `dispatch(seat, intent)` re-resolves
a legal-action id / decision id for that seat only. It is wired by `components/game/kernelSeats.ts` (`KernelSeatGroup`: `/mp/host?engine=kernel`): the group builds
each friend's `KernelSeatSnapshot` from `bridge.view(seat, {table, legal})` (reusing the seat controller's caches) and adds the seat's UI state. Friends' intents
run through that seat's `KernelGameController` (so payments, board picks and declarations behave exactly as for the host), not through `bridge.dispatch`; both
refuse stale ids. Hand-off with several human seats: `KernelSession.fromLegacyHandoff` already keeps every seat's `kind` / `remoteSlot`; the legacy mulligan flow
for friends is unchanged and ends in the same `kernelStartRef` call.

## 5. What the renderer needs that kernel state cannot give (gaps)

`enteredTurn` / `enteredFrom` (agent "cast this turn" heuristics), `phasedOut`, `initiativeSeatId`, token art, restricted mana (`manaUnits`) in the mana pool display, the legacy
`PendingRuleChoice` prompt shapes (replaced by `TableState.decision`), the per-card `playable` flags that phase 4 adds (`legalActions` has the data), and hover data derived from
the legacy oracle-text parsers for activated abilities of cards the PACK does not know (they fall back to `displayFromDef`: ability texts joined).

## 6. Soak test: `npm run kernel:soak` (unattended AI-vs-AI batches, zero LLM calls)

```
npm run kernel:soak -- [--games 6] [--seed 1000] [--turns 40] [--decks "Tatyova, Benthic Druid;Sigarda, Host of Herons;Edric, Spymaster of Trest"]
                       [--fourth ["The Ur Dragon"]] [--watchdog-ms 300000] [--jobs 2] [--out data/soak/<timestamp>]
                       [--pool all|"A;B;C;D;E" [--pod 4]] [--no-rotate]
```

**Pod rotation** (`--pool all` or `--pool "A;B;C;D;E"`, `--pod 3|4`, default 4; `--decks` / `--fourth` are then ignored): every game seats a pod drawn from the pool.
`all` = every `public/kernel-packs/<slug>.json` (its `deck` / `decks[0]`; index.json only lists some packs, so it is only used to skip packs marked `ready:false`); decks that
`deckNames()` cannot load are excluded with a warning (currently "Meren"). Draw (`src/kernel/soak/pods.ts`, `drawPods`): game i (seed S+i) shuffles the pool with a PRNG seeded
from S+i, takes the decks that have appeared LEAST so far in the batch (ties random), then shuffles the seat order. Deterministic and prefix-stable (the first k pods do not
depend on `--games`); 40 games x 4 seats touch each of 17 decks 9-10 times; no deck twice in a pod (a pool smaller than the pod gives a smaller pod). `batch.json` records
`pool`, `podSize` and `pods`. `--no-rotate` keeps the `--decks` order for every game (without it, non-pool mode rotates the seating with the game index). Every `summary.json`
and every non-info finding in the digest carries a repro (`--games 1 --seed <S+i> --no-rotate --decks "<seat order>"`) that reproduces the exact pod and seating.

Default pod: the three newest decks, 3 seats (`--fourth` adds a 4th seat, bare flag = The Ur Dragon). Game i uses seed S+i and rotates the seating; every game runs in
its own child process under a wall-clock watchdog (a hang or crash becomes a finding, not a stuck batch); `--jobs` games run in parallel (about 6 s of start-up each).
**Read `<out>/digest.md` only**; per game, `<out>/g<NN>-s<seed>/` holds `replay.json` (`npm run kernel:replay -- <file>`), `stacklog.txt`, `game.log.txt` (every action
plus its events), `summary.json`, `findings.json`, `coverage.json`. `data/soak/` is git-ignored.

Code: `scripts/kernel-soak.ts` (runner, game loop), `src/kernel/soak/` (`invariants.ts` state checks, `triggerAudit.ts`, `findings.ts` collector, `digest.ts` grouping
and markdown, `soak.test.ts`).

Detectors (severity error / suspicious / info):
- `exception`, `stall`, `hang`, `crash`, `action_cap`: the engine threw (degraded session), the AI threw, nobody to act, a decision answer was refused, more than 400 steps in a turn, wall-clock watchdog.
- `unresolved`: every distinct `UnresolvedBridge` record (the kernel could not resolve part of a card); `no_effect`: a stack item resolved with "No visible effect".
- `invariant` (checked after EVERY action): object in two zones / listed twice, id missing, zone list vs object zone, object in no list, card owned by nobody, negative counters / mana / damage, token or spell copy outside battlefield / stack, attachment to something missing or off the battlefield, stack item without source, duplicate stack ids, life not an integer, a player at 0 life who has not lost, lethal commander damage ignored, card count per owner changed, nextId behind.
- `noop_cast`: the AI's own evaluation signature did not change after a cast / activation (heuristic); `cast_zone`: a spell resolved but the card is stuck on the stack, an instant / sorcery sits on the battlefield, or a permanent spell ended elsewhere (info); `legal_refused`: an action from `legalActions` was refused when dispatched.
- `trigger_audit` (HEURISTIC, simple triggers only: etb / dies / cast / draw / gain_life / token_created / discard / sacrifice with a subject of self, a player, or a filter of controller + types + another + token): condition events seen in the log vs `trigger_on_stack` events. "met but never triggered" is suspicious (could also be an intervening-if or a prevention effect); "triggered without a matching event" is info. Anything else is not audited.
- Coverage: per deck, cards never cast / entered / activated / triggered over the batch, split into "drawn but never used" (interesting) and "never drawn".

Digest: header (run settings, games/min), findings grouped BY CARD (oracle text, issue lines with games count and first seed, log excerpt of the first occurrence), sorted by
severity then number of games; top 40 cards, 4 issue types per card, 12-line excerpts for the first 3 non-info issues of a card (a "Truncated" section says what was cut);
a "Per deck" table (games, wins, finished, errors / suspicious attributed to the deck's cards), a "Deck(s)" line under each finding (every seated deck containing the card) and pod + repro for each non-info issue;
zero-use coverage (only the 8 decks with the most unused cards, 12 drawn-never-used cards each); one line per game with the replay command. A known AI limitation is not a finding: only add detectors whose hits are engine / card-data problems.

## 7. Prompt audit: `npm run kernel:prompt-audit` (what a human is SHOWN, unattended, zero LLM calls)

The soak plays AI against AI, so no prompt is ever shown to anybody. The prompt audit seats a scripted HUMAN at p1 (the others are kernel AI) and reads every screen the table
would show, through the same `KernelGameController` the UI uses (`table().decision`, `boardPick()`, `paymentPick()`, `declaration()` / `combatProps()`, `priorityExplain()`,
`commanderCast()`, `manaChoice()`, `handHints()`, the controller's refusal messages) and answers through its own entry points (`doOption`, board toggles + confirm,
`answer()`, `toggleAttacker` / `confirmAttackers`, `toggleBlocker` / `confirmCurrentBlock`, the payment banner's Auto-pay, `advanceTurn`). Seat p1 is a `human` seat, so it pays
by hand (the payment banner appears), exactly like the app. The policy (`humanPolicy.ts`) exercises rather than plays well: casts / activates whatever it can, attacks and blocks
at random, says yes to "may" questions about half the time, picks the smallest valid selection, sometimes cancels; deterministic from the seed.

```
npm run kernel:prompt-audit -- [--games 6] [--seed 1000] [--turns 30] [--pool all|"A;B;C;D"] [--pod 4] [--decks "A;B;C" [--no-rotate]] [--jobs 1] [--out dir]
npm run kernel:prompt-audit -- --cards "Lim-Dûl's Vault;Cultivate" [--seed N] [--turns 4]     # scenarios (see below)
npm run kernel:prompt-audit -- --deck "Aminatou"                                              # a scenario for every non-land card of a deck
```

Output `data/soak/prompt-<timestamp>/` (git-ignored): `gallery.html` (self-contained: every distinct prompt as a mock dialog grouped by card, filter box, finding badges, card art
from the packs, plus the REAL `KernelDecisionDialog` markup of the first two prompts of each layout / kind through `react-dom/server`, unstyled because the app CSS is not loaded),
`digest.md` (findings by kind and by card, run problems, prompts per decision kind, units, then "cards that can prompt but were not seen prompting"), `coverage.json`,
`batch.json`, and per unit `prompts.json`, `summary.json`, `replay.json` (`npm run kernel:replay -- <file>`). Games run in child processes under a no-progress watchdog like the soak.

**Recorded** (deduped by card + decision kind + title + instruction, with a count and the first unit / seed / turn): decisions (kind, layout class from `classifyDecision`, title,
instruction, source card, options, subject cards, min / max, cancellable, custom yes / no labels, board banner texts, placement button labels from `kernelPlacement.ts`), the
payment banner, attack / block declarations (per attacker), priority-window explanations, commander "cannot cast" reasons, hand-card tooltips, "which mana" choosers and the
controller's refusal messages. **Checked** (`checks.ts`; error / warn / info): leaks of internal ids (`#123`, `__x`, `ga:`, `trigger_`, `ability:`, `undefined`, `null`, `[object`,
`$x`, raw `a1`, raw seat ids `p2`, snake / camelCase), empty title / instruction, yes / no about specific cards with no `subjects`, bare Yes / No on a very short question,
pick prompts with no options or bare-id labels, identical labels for different objects, choose-cards options that show no card, numeric prompts without a range, cancellable
decisions whose real markup has no Cancel, the printed rules text used as the prompt, very long instructions, a title naming a card the decision does not carry as `source`.

**Scenario mode** (`--cards` / `--deck`): no full game; a hand-built table (`scenarioSession`, `runner.ts`): the human has the card in hand (and, for permanents, a second scenario
with it on the battlefield), 15 lands of every colour, two creatures; the opponent has creatures, an artifact, an enchantment and a graveyard as targets; libraries hold real cards of the
card's deck. The policy puts actions on that card first and the run ends shortly after the card's own prompt was shown (or at the turn cap, default 4). This is the mode for per-card review.

Limits: layout and CSS are not covered (the real markup is rendered unstyled; nothing here says whether a dialog looks good, only what it says); only seat p1 is the human, so
friend-only paths (`RemoteKernelSource`) are not exercised (they show the same `DecisionView`); the scripted policy does not reach conditional triggers (a card whose prompt needs a
specific board stays in the "never prompted" list; the digest says whether the human at least cast / saw it); heuristics (e.g. "yes / no about cards") are word lists and can miss
or over-flag. Code: `scripts/kernel-prompt-audit.ts` (runner), `src/kernel/promptaudit/` (`capture`, `humanPolicy`, `checks`, `book`, `runner`, `gallery`, `digest`, `coverage`, tests).
