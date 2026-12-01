# Design: thousands of identical tokens ("piles")

Status: research only, nothing implemented. Written 2026-12-01 on branch `multiplayer`. Everything below is about the kernel (`src/kernel/*`), not the legacy engine.

## Summary and recommendation (read this first)

**Recommendation: do not build real piles (option B). Do Phase 0 + Option A first, and keep Option C (inert piles) as a gated, later phase that we only start if the numbers still hurt after A.**

Why, in four sentences:

1. The measurements (section 1) show that the pain is **not** the number of objects as such. A dispatch that touches the battlefield costs a few tens of milliseconds per 1000 objects (linear). What explodes is **creating N tokens that react to each other**: that is O(N^2) (19 s for a 2000-token Scute Swarm batch), because every new token fires an "enters" event that is checked against every token, and every zone change rebuilds the static-ability index over the whole battlefield.
2. Those quadratic costs can be removed **without changing the state shape** (Phase 0 and option A), and the result is bit-identical to today's: same events, same trigger queue, same object ids. That makes it testable by simply comparing before/after, and needs no replay flag.
3. Piles (B/C) change what an object id means. Every one of the ~100 loops over `state.battlefield` / `state.objects` in the engine, plus targeting, combat, the AI, the session views, saved games and replays, has to learn about it. That is weeks of work, and a long tail of rules bugs (damage on one member, "attacks alone", Panharmonicon doubling, summoning sickness per member). The gain over A is only the *linear* part (cloning, views): about 65 ms of `structuredClone` per action at 2000 tokens, and about 0.25 s for a table view. Those are annoying but not the "game hangs" problem.
4. If after A we still want piles, the right shape is **C (inert piles, exploded lazily at the API boundary)**, behind a `config` flag like `batchTriggers`. Section 2 specifies it precisely so the decision can be made later with real numbers.

Estimated effort: Phase 0 about 2 days, Option A about 4 to 6 days, Option C about 15 to 25 days. Details in section 5.

Open questions for you are at the end of the document.

---

## 1. Where the time goes today

### How the measurement was done

A throwaway script (deleted afterwards) built a real position with `mini()` from `src/kernel/integration/testgame.ts`: 7 Forests, one real `Scute Swarm`, then played a land so the engine made one genuine Scute Swarm token copy (`GameObject.token` holds the copied abilities, about 1.2 KB of JSON per token). That token was cloned to N tokens (N = 100, 500, 1000, 2000), then a second land was played. Times are the median of a few runs on this machine, in milliseconds. A second "inert" column uses N plain tokens with no reactive ability.

### Per-operation cost

| Operation | N=100 | N=500 | N=1000 | N=2000 | Growth |
|---|---|---|---|---|---|
| `structuredClone(state)` inert tokens | 0.7 | 3.4 | 6.6 | 15 | linear |
| `structuredClone(state)` Scute copies (abilities embedded in each token) | 2.8 | 14 | 31 | 65 | linear, 4x heavier per object |
| `chars()` of every permanent, inside one `withCharsEpoch` | 0.3 | 0.7 | 0.6-1.1 | 0.9-1.8 | about flat (memo works) |
| `legalActions(state, p1)` inert | 23 | 81 | 149 | 260 | linear (about 0.13 ms per object) |
| `legalActions` with Scute copies | 72 | 365 | 1046 | 2988 | superlinear |
| `KernelSession.tableState(viewer)` (session view, cold cache) inert | 4.8 | 32 | 128 | 155 | linear to slightly superlinear |
| `tableState` Scute copies | 10 | 61 | 196 | 273 | same |
| `resolve(playLand)` inert (one clone plus a scan with no listener) | 1.9 | 6.9 | 14 | 25 | linear (it is the clone) |
| `resolve(playLand)` with N Scute copies listening (queues and batches N triggers) | 22 | 175 | 665 | 2009 | superlinear |
| Resolve the batched "create N copies" trigger, one `passPriority` | 132 | 2159 | 7456 | **19018** | **quadratic** (x2.5 to x3 per doubling) |
| The whole landfall (play land, order, 4 to 9 passes), end to end | 0.16 s | 2.3 s | 9.8 s | **66 s** | quadratic and worse |

(The 66 s case also resolves a second batch of 2000 triggers over a 4000-token board, which is why it is more than the single batch: that is the Scute loop the earlier work cut from 86 s to 17 s for a smaller case.)

### Where the quadratic cost comes from (CPU profile of the 500-token batch, 2.7 s total)

| Self time | Function | What it means |
|---|---|---|
| 268 ms | garbage collector | thousands of short-lived arrays and clones |
| 242 ms | the matching loop inside `scanTriggers` (`resolve.ts`, the `withCharsEpoch` callback) | for each "etb" event, for each battlefield holder, for each trigger alternative |
| 224 ms | `matchesFilter` (`query.ts`) | called once per (event, holder) pair |
| 210 + 141 + 160 + 93 ms | `baseChars`, `chars`, `computeChars0`, `computeChars` | re-derived for each event even with the shared memo, because a new token entering clears the memo |
| 123 ms | `sba` | state-based actions run after each token, each pass loops all objects |
| 95 ms | `tokenAbilities` (`core.ts`) | re-cloning each token's embedded ability list |
| 93 ms | `structuredClone` | `legalActions`/probes/decision replay |

Profile of one `legalActions` call at 500 tokens (535 ms): 158 ms is `structuredClone`. The probes (`resolve.ts` around line 75 and 94) clone the whole state for every candidate action they test, so legal-action cost is "number of candidate actions times a clone".

### The top per-object costs, by complexity class

| Cost | Class | Where |
|---|---|---|
| Trigger scan for one event: build `holders` from the whole battlefield, then test every holder's abilities | O(objects) per event | `resolve.ts` `scanTriggers` |
| Trigger scan for K events in one batch (K tokens entering together) | **O(K x objects)**, and K itself is O(objects): quadratic | same |
| Matching one holder's trigger against one event: `matchesFilter` plus a `chars()` of the event object | O(abilities of holder) per (event, holder) | `query.ts` |
| Static/replacement index (`getIndex`) rebuilt after every zone change (`moveObject` calls `invalidateIndex`, `core.ts` lines 430 and 476) | O(objects x abilities) per zone change, so **O(N^2)** to create N tokens | `layers.ts` `getIndex`, `core.ts` `moveObject` |
| State-based actions pass | O(objects) per pass, one pass per token created in some paths | `resolve.ts` `sba` |
| `structuredClone` of the state for each action, each probe, each decision replay (`ctx.t: "replay"` stores a whole `base` clone) | O(objects) per call, called many times per action | `resolve.ts` runAction, `legal.ts` probes |
| Characteristics (`chars`) of all permanents | about O(objects) with memo; O(objects x statics) without | `layers.ts` |
| Session/table view (`toSession.ts`, `tableState.ts`), then the UI's `tokenStacks.ts` grouping | O(objects), the stack key is a JSON string per card | integration, components |
| AI lookahead (`src/kernel/ai/*`) | O(objects) per simulated step (clones) times its work budget | `simulate.ts`, `evaluate.ts` |
| `batchTriggers.ts` `collapseQueue` | O(queue) (it already keeps the stack small) | OK, not a cost any more |

Takeaway: **linear costs are about 0.01 to 0.13 ms per object per operation; the quadratic ones are what makes it hang.** The other agent's work on the Secret Arcade / Archon of Sun's Grace loop (`prof.test.ts`, `loopDraw.test.ts`, still untracked on this branch) was not visible as a finished report when this was written; Phase 0 below should be reconciled with its findings before starting.

---

## 2. Options

### Option D: status quo plus micro-optimisations

Keep tuning (more memos, AI budgets). Pros: zero risk. Cons: each win is a constant factor; the O(N^2) stays. Already largely exhausted by the previous round.

### Option A: equivalence classes (keep individual objects, compute once per class)

Idea: a **signature** per object: a string or interned integer made of everything that can change how an object is *read* by the engine:

`token def identity (interned: token.name + types + abilities hash) + controller + owner + zone + tapped + damage>0 + counters (sorted JSON) + attachedTo/attachments + face/faceDown/copyDef/mutateStack/chosen + whether any `state.effects` entry targets it + controlledSince relative to turn start (summoning sickness) + (timestamp ONLY if a layer-relevant static exists, see below)`.

Objects with the same signature are interchangeable for reads. Then:

- **Characteristics:** `computeChars` caches per signature inside the existing `withCharsEpoch` memo (today keyed by object id). One layers pass per class instead of per token. Today's memo already makes `chars()` cheap when nothing changes; the win is after a change (new token) when the memo is cleared.
- **Trigger scan:** in `scanTriggers`, group `holders` by signature. For each event, evaluate `matchesFilter` once per class (with the exception: if the event object is a member of the class, split that member out, because "self" / "another" differ). Then queue `class size` triggers exactly as today (so `collapseQueue` in `batchTriggers.ts` still merges them). Output is identical, cost drops from O(events x holders) to O(events x classes).
- **Index (`getIndex`):** make it incremental. A token whose `printedAbilities` contain no static or replacement ability (most tokens) enters or leaves without invalidating `r.idx`. This alone removes the O(N^2) in token creation.
- **Batch creation:** `create_tokens` with count N (`steps.ts` `createToken`) emits N separate `etb` events scanned one at a time. Scan them as one window (the scanner already iterates `r.events` from `r.scanned`; the per-event holder list can be built once per window).
- **Intern token defs:** `createToken` does `structuredClone(def)` per token. Intern the def (one shared object per distinct def, frozen); that also shrinks `structuredClone` of the state (structuredClone preserves shared references within one clone, so a shared def is copied once). Measured effect: the Scute-copy clone is 4x the plain-token clone, almost all of it embedded ability JSON.

Pros: no data-model change; ids, logs, replays, saves, the UI, the AI are all untouched; results are bit-identical so it needs no flag (a kill switch in `state.config` is still cheap to add); can be done function by function.
Cons: state is still O(N) to clone, view and loop; the signature must be conservative (a missed field = a wrong result, silently); `legalActions` and the session views still need per-class work to benefit.
Effort: 4 to 6 days after Phase 0.

### Option B: real piles (one `GameObject` with `count`, split on write)

Idea: `GameObject.pile?: { count: number; memberIds: ObjId[] }` where the pile object stands for N tokens. Any operation addressing one member splits it.

Pros: biggest theoretical win, everything O(classes).
Cons: id semantics change everywhere. Every consumer that does `state.objects[id]` for a member would find a pile or nothing. With the numbers in section 3 (about 130 `.battlefield` uses and 250 `.objects` uses in `src/kernel`, 71 and 145 of them in the engine alone) this is a rewrite of the engine's object model, not a feature. **Not recommended.**

### Option C: hybrid, "inert piles", exploded lazily at the API boundary

Idea: keep real `GameObject`s everywhere **except** a narrow, well-defined set of tokens that currently have no individual state. Those are stored as one record; the engine API that hands out objects to the rest of the code (`obj(r, id)`, `tryObj`, `moveObject`, `newObject`, `objectsMatching`, `state.battlefield` iteration helpers) **explodes the pile into real objects the first time anything asks for an individual**, and the explode is the split.

**Inert token** = a token on the battlefield with all of: `counters` empty, `damage` 0, not `tapped` (or all tapped together as a flagged group), no `attachedTo` and nothing attached to it, no `state.effects` entry targeting it, no `chosen`, `faceDown` false, no `copyDef`/`mutateStack`, same controller as the rest of the pile, `controlledSince` older than the controller's turn start (not summoning sick), not in `state.combat`, not referenced by any queued trigger, stack item, pending decision, delayed trigger or `lki`.

#### Data model

```ts
// types.ts (new, optional, only exists when config.tokenPiles is true)
interface TokenPile {
  key: string;            // signature (see option A), same token def + controller + owner
  def: TokenDef;          // shared
  ids: ObjId[];           // the member ids, still allocated from state.nextId (so ids and logs match the unpiled game)
  timestamps: number[];   // or a [first, step] range: needed so exploding recreates the same timestamps
}
GameState.piles?: Record<string, TokenPile>;   // pile key -> pile
```

Key decision: **members keep their individual `ObjId`s and timestamps** (stored compactly in `ids` / `timestamps`), so that "explode" reproduces exactly the objects a non-pile game would have, and ids, logs and replays stay the same. `state.battlefield` keeps listing the member ids in order (a run of ids; it stays cheap to clone). A pile never has its own `ObjId`.

`state.objects` does **not** hold piled members. A single choke point `materialize(r, id)` creates the real `GameObject` from the pile (copying `def`, the shared defaults, the stored timestamp) and removes it from the pile. `obj`/`tryObj` call it when the id is a known pile member (an O(1) lookup in a `memberOf: Record<ObjId, pileKey>` index that is itself derived, not saved).

#### What counts as "splitting" (every entry point that must materialize)

Because members are materialized on any individual access, the list is simply "everything that goes through `obj`/`tryObj`/`moveObject`", but each of these must be reviewed:

| Operation | Where (grep) | Split rule |
|---|---|---|
| Tap / untap one member (`.tapped =`, 19 sites; mana abilities, attack, `untapObject` in `core.ts`) | `combat.ts`, `mana.ts`, `steps*.ts` | materialize the member. "Untap all" and "tap all" (steps with `all`/`each` filters) operate on the whole pile: set a `tapped` flag on the pile only if the pile supports a tapped/untapped sub-split (see below) |
| Damage (`.damage +=`, 5 sites, combat damage, `damage_target`) | `combat.ts`, `steps.ts` | materialize; damage from one source split among N blockers is the hard case |
| Counters (15 write sites incl. `addCounters`) | `counters7.ts`, `steps*.ts` | materialize the targets only |
| Attach (Aura / Equipment, `.attachedTo =`, 7 sites, `attach.ts`) | `attach.ts` | materialize the target |
| Control change (`.controller =`, 14 sites) | `steps*.ts`, `resolve.ts` | materialize all affected members (a mass steal materializes them; fine) |
| Zone change of one member (`moveObject`, 57 call sites) | `core.ts` | one member dying splits it off then moves it. **A whole pile dying at once** (Wrath, `sba` for toughness 0) is a bulk path: `movePile(r, key, to)` that emits N events with the original ids but touches no `GameObject` |
| Targeting (the target list holds `ObjId`s) | `targets.ts`, `legal.ts` | targets name a **member id**; the UI already addresses a representative plus `stackIds` and maps back (`tokenStacks.ts`), so selection stays "first N members by id". Legal-target enumeration lists one representative member per pile for AI/UI (and still allows picking any member) |
| Choose / sacrifice decisions (`choose.ts`, `costs.ts`) | `choose.ts`, `costs.ts` | the options list one entry per pile with a count and a `take N` answer, mapped to member ids when answered (this changes the `Choice` shape for these prompts; an alternative is to keep member ids and let the prompt UI group them) |
| Combat declaration (`combat.ts`, `attackerEntry`, `state.combat`) | `combat.ts` | attackers are listed by member id in `state.combat`, so declaring attackers materializes them. An optimisation: a pile declared as attackers "all together" stays a `combat` group record |
| Blocks, "attacks alone", "enters tapped and attacking" | `combat.ts`, `steps.ts` | materialize (rare, and individual by definition) |
| "Enters" per member / batched ETB events | `steps.ts` `createToken`, `scanTriggers` | create the tokens **as a pile directly**, emit N `etb` events with the member ids, scan them as one window (needs option A's batched scan to be useful) |
| "For each ..." counts (`objectsMatching`, 40 sites; `evalQuantity` in `query.ts`) | `query.ts` | `objectsMatching` returns the pile expanded for correctness, with a fast path `countMatching` for the common "number of creatures/tokens you control" |
| Copy of a pile member (Scute Swarm copies of copies, `copy.ts`) | `copy.ts` | materialize the copied member; a copy is a different token def and starts a new pile |
| Layers (`layers.ts`, statics that depend on timestamps or attached state) | `layers.ts` | an effect that targets a subset (Gods Willing on one token) materializes that member; a global anthem (+1/+1 to all) applies uniformly and can keep the pile |
| Legend rule, commander damage | `legendrule.ts`, `commander.ts` | tokens that are copies of legendary permanents are **never piled** (the legend rule applies per name) |
| Save, replay, multiplayer snapshot, session view (`replayFile.ts`, `kernelSession.ts`, `toSession.ts`) | integration | see below |

#### Ids, saves, replays, views

- **Replay compatibility:** a flag `config.tokenPiles` recorded in the initial state, exactly like `config.batchTriggers` (`types.ts` line 333 and `setup.ts` `newGame`). Old replays have it absent, so behaviour is unchanged. New games turn it on. Because members keep their allocated ids, action logs that name a member id (`attackers: [{id:"#412"}]`) replay the same in both modes: that is the property that makes differential testing possible.
- **Saved games / snapshots:** serialise `state.piles` as is (compact). A loader for a state without `piles` just works.
- **Views:** `toSession.ts` can emit one `VisibleCard` with `stackCount`/`stackIds` per pile directly, which is what `tokenStacks.ts` computes today with an O(N) JSON key per card. The UI keeps working because it already handles `stackIds`; `legacyIds` mapping (kernelSession) must map member ids lazily.
- **Logs / stack log:** unchanged: events still carry member ids (a pile dying emits N events, or one event with a count if the log format is extended).

Pros: O(classes) for scans, views, clones when most tokens stay inert, which is the loop case. Can ship incrementally: start with only freshly created tokens in `create_tokens` and the bulk-die path.
Cons: a bug in a materialize site is a state corruption (a missing token / double token), and these bugs are subtle (see section 3). There are about 230 `tryObj` and 36 `obj` call sites that all need to be safe through the choke point, plus every raw `state.objects[...]` (145 in the engine) that bypasses it. Two representations of the same fact (pile and object) always invite drift.
Effort: 15 to 25 days including testing; only worth starting after A if clone/view costs still matter.

### Comparison

| | A: classes | B: full piles | C: inert piles | D: micro-opts |
|---|---|---|---|---|
| Fixes the O(N^2) | yes | yes | yes (if combined with A's scan) | no |
| Fixes linear clone/view cost | no | yes | yes | no |
| State/data-model change | none | big | medium, optional field | none |
| Replay-compatible without a flag | yes | no | needs flag | yes |
| Risk of silent wrong rules | low-medium (signature too coarse) | high | medium | none |
| Effort | 4 to 6 days | 30+ days | 15 to 25 days | ongoing |

---

## 3. Risk analysis

### Where the engine iterates objects (counts, non-test code, `src/kernel`)

| Module | `.battlefield` | `.objects` | Notes |
|---|---|---|---|
| `engine/` (23 and 28 files) | 71 | 145 | `resolve.ts` 17 `.battlefield`; `mana.ts` 8; `phasing.ts`, `legal.ts`, `combat.ts` 5 each; `query.ts`, `layers.ts`, `core.ts` 4 each |
| `ai/` | 20 | 33 | lookahead and evaluation (`evaluate.ts`, `attack.ts`, `table.ts`) |
| `observer/` | 22 | 21 | comparison with the legacy engine; can be left alone if tokens are not piled there |
| `integration/` | 9 | 29 | `toSession.ts`, `tableState.ts`, `kernelSession.ts` |
| `soak/`, `spec/`, `promptaudit/` | 10 | 26 | harness code, invariants (`soak/invariants.ts` loops `Object.values(s.objects)`) |
| **Total** | **132** | **254** | about 100 are real loops (`for ... of`, `.map/.filter/.some`, `Object.values(...objects)`) |

Other relevant call-site counts in `src/kernel/engine` (non-test): `tryObj(` 230, `obj(r,` 36, `moveObject(` 57, `newObject(` 10, `chars(r,` 112, `objectsMatching(` 40, `matchesFilter(` 45, `.tapped =` 19, `.damage +=` 5, counter writes 15, `.controller =` 14, `.attachedTo =` 7, `structuredClone` 56 (11 in `copy.ts`, 10 in `resolve.ts`).

For Option A only about 3 sites change meaningfully (`scanTriggers`, `getIndex`/`moveObject`, `createToken`) plus the `chars` memo key. For B/C every row above is in scope.

### Invariants a pile (C) must keep

1. Every member id that exists in a non-piled game exists in the piled game (as a pile member or a real object), allocated in the same order from `state.nextId`.
2. `state.battlefield` order is the same sequence of ids (piled members may be stored as a run).
3. The total number of members of a pile equals the number of `etb` events emitted minus the number of leave events emitted.
4. A materialized member is deep-equal to what an unpiled game would hold for that id at that moment.
5. No pile member is referenced by anything other than the pile: not by `state.combat`, `state.stack` targets, `triggerQueue`, `effects`, `lki`, `pending`, delayed triggers, `attachedTo` of another object, `linkedExile`, `saved`/`links`. Checked at pile creation and at every exit of `resolve`; the check is a new function in `soak/invariants.ts`.
6. Determinism: the RNG draw count is the same (shuffles and random picks over the battlefield must iterate in the same order).

### Rules corner cases

| Case | Behaviour needed |
|---|---|
| Summoning sickness is per member | pile key includes "sick or not" (relative to the controller's `lastTurnStartTs`); a pile created this turn is sick as a whole, and it stops being sick for all together at the next turn |
| "Each creature" / "all creatures you control" effects | apply to pile as a whole (fast path) or to expanded members (slow path); both must give identical results |
| Damage dealt to one member | materializes that member only; e.g. a 1-damage ping on a pile of 1000 1/1s leaves 999 inert plus one split off (and dead, so removed) |
| Protection / hexproof / ward | per-member only if granted individually, in which case it is not a pile member |
| "Attacks alone" and the first-attacker checks | must see the real number of attackers: count members, not piles |
| "Enters tapped and attacking" | each member enters as an attacker, so these are not inert |
| Panharmonicon-style doubling | the doubled trigger count is `members x 2`, handled by the trigger scan, not the pile; the pile only changes how many `etb` events are scanned together |
| Copy effects of a pile member | the copy is a new object with the member's copiable values (`copyDef`), never the pile; a Scute Swarm copy of a copy is not identical to the original (it has `token.copy` or different def), so it starts its own pile; `batchTriggers.sourceIdentity` already uses token/copy JSON for the same reason |
| Timestamps | layer ordering uses `GameObject.timestamp`. Members created by one batch have consecutive timestamps; they are interchangeable unless a static or a duration effect distinguishes them (it never does for identical inert tokens, but the pile must record the timestamps so exploding keeps them) |
| Legend rule | never pile a token that is a copy of a legendary permanent |
| Commander damage | irrelevant for tokens, but a token that is a copy of a commander has no `isCommander`; no special case |
| Tokens that leave: "dies" triggers batch (Blood Artist) | a pile dying emits N `dies` events with `lki` per member; same as today |
| Phasing (`phasing.ts`) | phased-out members are individual state: not inert |
| Control change of the whole pile (Mass Mutiny, Insurrection) | explode then change; or a `movePile`-like fast path later |

### Failure modes to watch

- Silent coarse signature (A): two objects the signature treats as equal differ in a field it forgot. Mitigation: the signature is built by a function that **lists the fields it ignores** (like `IGNORED` in `tokenStacks.ts`), plus a test asserting that adding a new field to `GameObject` fails until the signature is updated (`Object.keys` type check).
- Hidden iteration: code that does `Object.values(state.objects)` and misses piled members (C). Mitigation: expose only through `forEachObject(r, fn)` and lint-ban direct `state.objects` iteration outside `core.ts`.
- Decision replay: `ctx.t: "replay"` clones the whole state into every pending decision. Piles shrink this too, but the `base` clone must contain `piles`.

---

## 4. Testing strategy

1. **Differential testing, A (cheap):** since A must not change any observable result, run the existing suites and compare full `GameState` equality (not just "tests pass"): add a `scripts/kernel-diff-*.ts` that replays the saved soak `replay.json` files (`src/kernel/integration/replayFile.ts`) with the old and new code paths and asserts that the final `GameState` JSON and the event log are identical. A kill switch `config.noClassScan` (off by default) lets the same binary run both paths.
2. **Differential testing, C (piles on/off):** same scenario, `config.tokenPiles` true and false. Normalise before comparing: expand piles (`materializeAll`), sort nothing (ids and order must match), drop the `piles`/`memberOf` fields. Equal means equal `objects`, `battlefield`, `players`, `stack`, `events`, `turnLog`. Run on:
   - `src/kernel/engine/*.test.ts` scenarios that create tokens (many exist: `batchTriggers.test.ts`, `copy.test.ts`, `aminatousweep*.test.ts`, `loopDraw.test.ts`);
   - **soak:** `scripts/kernel-soak.ts` already plays AI games with replays and runs `checkInvariants` (`src/kernel/soak/invariants.ts`) after each action. Add a mode that runs each seed twice (flag off, flag on) and compares per-step action sequences and the final state. A divergence is a bug in the pile code by construction;
   - **property tests** over random legal action sequences on small boards of identical tokens: at each step pick a random legal action (the soak AI with a random chooser) and compare off/on.
3. **Replay determinism:** an old replay (flag absent) must produce the same states as before this work, bit for bit (golden files). A new replay must give the same result when replayed twice.
4. **Invariant checks:** add pile invariants (section 3) to `checkInvariants`; run them after every action in soak.
5. **Performance benchmarks:** `scripts/kernel-perf-big.ts` (synthetic late-game board), `kernel-perf-resolve.ts`, `kernel-perf-legal.ts`, `kernel-perf-table.ts` exist; add `kernel-perf-tokens.ts` with the table in section 1 (N = 100..2000, Scute copies and inert tokens), run before and after every phase, and record the numbers in this document. Go/no-go gates are expressed as these numbers.
6. **Unit tests for the choke point:** every entry in the "splits" table gets a test (tap one, damage one, counter one, attach, steal one, kill one, kill all, target one, block one, copy one, enter tapped, Panharmonicon).

---

## 5. Recommended plan

All behind configuration where behaviour could differ. Estimates are working days for one developer including tests.

### Phase 0: cheap wins from the measurements (about 2 days)

1. Make `getIndex` incremental, or skip `invalidateIndex` in `moveObject` (`core.ts` 430, 476) when the moved object has no static, replacement, grant or `l6` ability (the entering/leaving token has no printed statics). Expected: removes the O(N^2) in creating N tokens.
2. Build the `holders` list in `scanTriggers` once per scan window, not once per event; skip holders with no trigger for the event with a precomputed per-card set (`printedReacts` already exists: cache it per `cardName`/token def instead of per object).
3. Intern `TokenDef` in `createToken` (`steps.ts`): one shared def per distinct token. Check that nothing mutates `o.token` (grep `\.token\.` writes) before sharing.
4. Run `sba` over a candidate set instead of all objects when the only events since the last pass are token `etb`s.
5. Re-measure with the script in section 1.
**Go/no-go:** the 1000-token batch (7.5 s today) must drop below 2 s and the 2000-token landfall (66 s) below 15 s. If not, stop and reprofile before investing in A.

### Phase A: equivalence classes (4 to 6 days)

Signature function plus its "ignored fields" list; class-based `scanTriggers`; `chars` memo per class; `legalActions` per class for candidate enumeration of actions on identical permanents (attack declarations list one candidate per class with `take N`).
**Go/no-go:** differential tests show identical final states on all existing tests and 50 soak seeds; 2000-token landfall below 5 s; `legalActions` at 2000 tokens below 300 ms.

### Phase C1: inert piles for newly created tokens only (about 8 days, only if still needed)

`config.tokenPiles`, `TokenPile`, the `materialize` choke point, `createToken` creating piles, bulk-die path, view emission with `stackIds`. Nothing else is piled; any individual access explodes.
**Go/no-go:** zero divergence in 200 differential soak seeds plus the property tests; `structuredClone` and `tableState` at 2000 tokens at least 5x cheaper. Otherwise remove it.

### Phase C2: bulk operations on piles (about 8 to 12 days, optional)

Pile-wide tap/untap/attack declaration, choose-N prompts, AI evaluation over classes. Only if C1 shows the wins and the AI still needs it.

### What I would not do

- Option B (piles as first-class objects with their own ids): the id semantics break targeting, logs and replay.
- Piling tokens with any individual state, attachments or different controllers (a pile that supports sub-states is the B problem in disguise).
- Changing batched-trigger semantics further (priority between each trigger is already waived for batches; `batchTriggers.ts` documents it).
- Making the LLM or UI the owner of the grouping: grouping must stay deterministic engine logic (see the deterministic-referee decision). The UI's `tokenStacks.ts` can be fed by the engine later, but should not decide.
- More per-card special cases for Scute/Archon loops: the fixes above are general.

---

## Open questions for you

1. How many tokens do you actually want to play with? If the realistic ceiling is about 500 (a few hundred Insects or Plants), Phase 0 plus A is enough and piles are never needed. If you want 5000+ (infinite-loop cards played until some cap), then C is worth planning.
2. Is it acceptable that a batched trigger gives priority only once for N triggers (already the case) and that Phase A keeps that? The alternative (real per-trigger priority) is incompatible with large N.
3. Do you want the engine to cap or "short-circuit" mandatory loops (the draw detection exists as `loop_detected`) at some token count, instead of simulating them? That could remove the need for piles for loop decks entirely.
4. Are old replays/saves with 1000+ tokens something you need to keep working bit for bit, or only the recent ones? It decides whether the flag approach (needed for C) is enough or A's "no flag" property matters more.
5. When the other agent's profiling of the Secret Arcade + Archon of Sun's Grace loop lands, should Phase 0 be reordered by its findings? I did not duplicate that work and did not see its output.
