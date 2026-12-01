# src/lib/multiplayer - relay for friends-joining multiplayer

Host-browser-authoritative: the host's browser runs the engine; the Next server just relays.

* `protocol.ts` - message unions (host commands, guest commands, host/guest stream events), size/rate limits, `HubError`.
* `hub.ts` - `MultiplayerHub`: rooms (6-char code), host token, guest slots (`guest-1`, ...; the host maps them to game seats later),
  last snapshot per slot (replayed on (re)subscribe), intent forwarding with 64 KB / 30-per-second limits, kick, closeRoom, 6 h idle expiry.
* `routeUtil.ts` - thin-route helpers; `app/api/mp/*` routes: `rooms` (POST create), `rooms/[code]/join`, `stream` (SSE GET, `?token=`),
  `publish`, `intent`, `kick`, `close` (POST, `Authorization: Bearer`).
* `apiGuard.ts` + root `middleware.ts` - block non-`/api/mp` API routes for non-loopback Host headers (spoofable; friends-only).
  `MP_ALLOW_REMOTE_API=1` turns the guard off.

Flow: host `POST /rooms` -> opens `stream` with hostToken -> guest `POST /rooms/CODE/join` -> opens `stream` with seatToken ->
host sees `guest_joined`, publishes snapshots -> guest `POST /intent` -> host stream receives `intent`.
Debug UI: `/mp/debug` (not linked). Other files here (`view.ts`, `randomUuidPolyfill.ts`) are separate client-side helpers.

## M3: host publisher + spectator guest

* `snapshot.ts` - `buildSnapshot(input, SPECTATOR_VIEWER, rev)` (pure): the host's game as a spectator may see it; `MpSnapshot` v1; no private data
  (hands stubbed, no libraries/decks/prompts). `view.ts` gained `SPECTATOR_VIEWER` (a viewer owning no seat).
* `connectionState.ts` - pure reducers for host/guest connection state, `PublishGate` (skip unchanged, increasing rev), `reconnectDelayMs`.
  `hostStatusStore.ts` carries host state to `MpHostPanel`. `intentProxy.ts` - guest->host intent seam (M3 read-only, M4 wires POST /api/mp/intent).
* UI: `components/game/useMpHost.ts`, `components/MpHostPanel.tsx`, `components/hooks/useMpGuest.ts`, `components/RemoteTable.tsx`,
  `app/mp/host/page.tsx`, `app/mp/join/page.tsx`.

Try it: build and start as usual (`npm run build`, `npm start`, port 3000; or `NEXT_DIST_DIR=.next-other npx next dev -p 3101` beside a running server).
Host: open `http://localhost:3000/mp/host` (must be localhost so the guarded API routes work), start a game; the panel shows the room code.
Friend (Hamachi): `http://<host-hamachi-ip>:3000/mp/join`, enter the code and a name; they watch the table live, read-only.

## M4 stage 2: lobby

* `lobby.ts` (+ test) - pure: lobby intents (`lobby_take_seat`, `lobby_leave_seat`, `lobby_set_deck`; zod whitelist + size clamps), seat claim/release,
  `lobbyBlockers` (PLAY readiness), `buildLobbyMessage` (per-guest `LobbyMessage` v1), guest-side remembered decks.
* Host: `components/game/useMpLobby.ts` (called by `useMpHost`) publishes lobby messages and applies guest intents to the setup configs; decks go
  through the same `buildDeck` as the setup form. `components/LobbyHostPanel.tsx` (Kick / Free seat) on the setup screen.
* Guest: `useMpGuest.sendIntent` -> `POST /api/mp/intent`; `components/LobbyScreen.tsx` = the host setup page read-only plus: take/leave seat and a deck picker on the friend's OWN seat only (host saved decks + commander art URLs come in `hostDecks[]`, the host looks the art up because guests cannot call `/api/cards/art`; seats carry `savedDeckId`). Picking sends `lobby_set_deck {source:"saved"}`; `planSetDeck` always targets the sender's own seat, and the host can override any seat afterwards. No create/save/delete/edit UI for friends (the `source:"new"` paste intent is still accepted but not offered). After PLAY the lobby is gone and intents are refused (`mode !== "setup"`).
* Flow: host sets a seat to "Open for a friend" -> friend joins with the room code -> lobby -> takes seat + chooses deck -> host PLAY enabled when all
  friend seats are taken and valid. After Play friends are still spectators.

## M4 stage 3: per-seat snapshots + opening hand

* `snapshot.ts` v2: `buildSnapshot(input, viewer)` where viewer is `SPECTATOR_VIEWER` or a seat id. A seated friend's snapshot has `mySeatId`, their own hand face-up
  as the table's only `human`, `myManaPool`, and (during the mulligan step) `mulligan {kept, returnCardIds, returnRequired}`; every other seat's hand/library/deck/prompt
  stays hidden (`seatSnapshot.test.ts` is the leak test). `useMpHost` publishes one snapshot per connected guest slot (own `PublishGate` each; slot -> seat via `seatMap.ts`),
  a guest without a seat is a spectator.
* `mulliganGate.ts` - pure: which human seats are undecided, "last to keep" (that keep starts the game), London-mulligan return count.
* `intentDispatch.ts` - pure: `IntentQueue` (in order, drops duplicate/old `clientSeq` per slot) + `dispatchIntent(registry, event, seatOfSlot)` (whitelist, zod args,
  seat check, acting seat forced to the sender's seat). Host glue + the registry: `components/game/mpIntents.ts` (one queued intent per React commit, because handlers
  close over render-time state). `intentProxy.ts` `ACTING_GUEST_INTENTS` must match that registry (stage 3: `onKeepHand`, `onMulligan`, `onToggleMulliganReturnCard`).
* Mulligans run in parallel: host handlers take an optional seat id; the game goes to "playing" when the last human seat keeps. A friend's leylines are auto-played (not asked yet).
* `RemoteTable` for a seated friend passes `guestReadOnly` to `ThreeGameTable` (hand selectable/inspectable, all action controls off).

## M4 stage 4: friends play their seat

* `remoteSeatPolicy.ts` + `seatStops.ts`: `remoteSeatsCanAct = true`; a remote seat is asked for priority by the SAME rules/defaults as the host (stack response, attacked, own main phases / declare attackers, ...) using ITS OWN
  `PriorityStopSettings` (`priorityStopSettings.bySeat[seatId]`, kept in game context `seatStops`; friend toggles Full Control / Stop Next / the grid through the `settings` intents; sent back as `snapshot.myStops`).
* Yield until end of turn (`engine/yieldPolicy.ts`, hook `components/game/useSeatYield.ts`): per human seat (host and friends), kept in game context `seatYields`, merged into the stop settings as `yields` (host only, never persisted); `priority.ts` auto-passes that seat's windows until the end step of the turn it started in, cancelled by a spell/ability of another seat targeting it, an attack on it, Full Control/Stop Next, or a second click. Friend toggles via `onToggleYield`; the snapshot carries only `myYield`. Space = pass, Shift+Space = yield (`lib/yieldShortcuts.ts`).
  No legal response = never waited on. `dragOverlay.ts`: friend-side optimistic card drag (only the drop is sent). `publishTiming.ts`: 40 ms lead / 120 ms min interval publish; snapshots carry no `seat.deck`.
* `intentSpecs.ts` (pure, shared): every wire intent = zod args + `when` (which game state allows it) + `seatArgs` (must equal the sender's seat). `intentProxy.ts` (guest) takes
  arity from it; `components/game/mpIntents.ts` (host) builds the registry from it and maps each name to the host handler (handlers take a seat id; one intent per React commit).
  Each processed intent is acked (`MpSnapshot.ack`: clientSeq + error text) and RemoteTable shows refusals as a toast.
* `seatPrompts.ts` (pure): per-seat prompts (rule/block/mana/library-look/search boxes, hand hints, attack targets, stack notes) in `MpSnapshot.prompts` for the viewer's seat only
  (leak test in `seatSnapshot.test.ts`). `viewerText.ts` rewrites the host's "You ..." log lines for guests.
* Disconnect: a seated friend whose slot is not connected pauses the game (`ctx.mpPausedFor`; useGameEffects treats the stage as "paused"; intents refused; banner on both sides).
* Host-only controls are hidden for friends (`guestActing`); Save is hidden in /mp/host.

## Playtest round (hide panel, stops grid, prompts, previews)

* `panelPrefs.ts`: the host's multiplayer UI (`MpHostPanel` overlay + `LobbyHostPanel`) shares one collapsed flag (localStorage, Alt+M, auto-collapsed when a game starts, red dot on the chip for a disconnected friend / paused game / connection error; `hostGameStore` feeds it the app mode).
* `seatPrompts.promptSlotsForSeat(slots, seatId)` is THE gate for choice boxes: AppFlow feeds the host's table only the prompts addressed to the host's seat; `buildSeatPrompts` uses it for each friend. A prompt opened by a remote caster must pass `forSeatId` to `startLibraryLook` (the default looker is the host).
* Stops grid: `isMyStopColumn` - only the viewer's own column says "My turn".
* Table: life plates are turned by the seat's `PLAYER_AREAS.rot`; Left Alt + hover on a battlefield card = big preview (`components/boardPreview.ts`); TOKEN sprite/ribbon; `phasedOut` cards fade to a ghost with a PHASED OUT tag (`components/phaseAnim.ts`).

## Kernel multiplayer (`/mp/host?engine=kernel`)

Same lobby, relay and room as above; only the game engine behind the table changes. Legacy mulligans run first (friends mulligan through the legacy
`RemoteTable`), then `useKernelGame(ctx, {multiplayer: true})` hands the opening position to the kernel and builds a `KernelSeatGroup`
(`components/game/kernelSeats.ts`): the host's `KernelGameController` (it also drives the AI seats) plus one headless controller per friend seat on the same
`KernelSession`. A friend's controller carries everything that seat's table needs (own stop / yield settings = the defaults, payment, board picks, declarations).

* **Down**: `useMpHost` asks the group for `snapshotFor(slot)` instead of `buildSnapshot` (same per-slot `PublishGate`, same publish timing, `rev` increasing,
  unchanged content skipped; the ticking countdown is replaced by `timerKey()` in the fingerprint). A seated friend gets `KernelSeatSnapshot`
  (`kernelSnapshot.ts`, `engine: "kernel-mp"`): `view` = `KernelMultiplayerBridge.view(seat)` (redacted table + legal action descriptions) and `ui` = the seat
  controller's table state as plain data (`kernelTableSource.ts` `buildSeatUi`). An unseated guest gets `bridge.view(SPECTATOR)`. Leak test: `kernelSeats.test.ts`.
* **Up**: `POST /api/mp/intent` as before. Names/args are whitelisted by zod in `kernelIntentSpecs.ts` (the `on*` table callbacks + `legalAction`,
  `answerDecision`, `pickToggleCard/Seat/Confirm/Cancel/List`, `showList`, `setStackChosen`); seat args are overwritten with the sender's seat, a late
  `answerDecision` is refused as stale, no debug actions. `KernelSeatGroup.handleIntent` runs them on that seat's controller and records an `ack` that
  the guest toasts when refused. Older/duplicate `clientSeq`s are dropped.
* **Guest**: `useMpGuest` keeps `kernel` next to `snapshot`; `/mp/join` renders `RemoteKernelTable` -> the host's `KernelGameTable` fed by a
  `RemoteKernelSource` (same interface as the controller, `KernelTableSource`): no driver, no debug panel, no stack log.
* **Decision timer** (`decisionTimer.ts`, pure + tested): a friend the game waits for (decision, declaration, priority stop) gets 3:00; 30 s left = burning
  rope for everyone; at 0 the seat's default move is made (`timeoutChoice`: cancel / "no" / smallest legal selection / no declaration / pass priority) and
  a fresh 3:00 starts; every item that lands on the stack during the wait adds 15 s (capped at 5:00 total). AI seats and the host's own seat have no timer.
* **Disconnect**: the relay replays the last snapshot to a reconnecting guest, `guest_joined` forces a fresh publish; while a friend's slot is disconnected
  their seat is paused (no automatic passes) and everyone sees "waiting for X"; the timer still runs, so the game moves on.
