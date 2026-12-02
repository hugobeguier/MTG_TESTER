// Multiplayer lobby (M4 stage 2). Pure logic only: the lobby lives on the HOST (its setup-screen seat configs), friends see a filtered copy
// (LobbyMessage, published over the normal relay channel) and send intents (lobby_take_seat / lobby_leave_seat / lobby_set_deck) that the host
// validates here and applies to its configs. The host hook is components/game/useMpLobby.ts; the guest UI is components/LobbyScreen.tsx.
//
// A friend's seat is a SeatConfig with `remoteSlot`: REMOTE_UNASSIGNED = open for a friend, a real slot id ("guest-1") = claimed by that guest.
import { z } from "zod";
import { BUILD_ID, cleanBuildId } from "@/lib/buildInfo";
import type { GuestInfo, SlotId } from "./protocol";
import { REMOTE_UNASSIGNED, activeSeats } from "./seatMap";
import { deckViewFromDeck, type DeckSource, type DeckViewCard, type DeckViewModel } from "@/lib/deckView";

export const LOBBY_VERSION = 1;
export const LOBBY_MAX_DECKLIST_CHARS = 20_000;
export const LOBBY_MAX_NAME_CHARS = 60;
export const LOBBY_MAX_COMMANDER_CHARS = 120;
export const LOBBY_MAX_HOST_DECKS = 300;

export type LobbyDeckStatus = "empty" | "building" | "ready" | "error";

/** The slice of the host's SeatConfig (components/DeckSetup.tsx) the lobby reads and writes. */
export interface LobbyConfig {
  seatId: string;
  name: string;
  kind: "human" | "agent";
  remoteSlot?: string;
  /** Nobody plays this seat (host chose "Empty"); it is not in the game and friends never see it. */
  empty?: boolean;
  mode: "commander" | "decklist";
  commander: string;
  deckList: string;
  deck?: { validation: { legal: boolean; errors: string[]; warnings: string[] } } & Partial<DeckSource>;
  status: "empty" | "building" | "ready" | "error";
  message: string;
  activity: string[];
}

export interface HostDeckSummary {
  id: string;
  label: string;
  commander: string;
  /** Commander art URL looked up by the host's browser (a friend cannot call /api/cards/art); absent while unknown. */
  art?: string;
}

export interface LobbySeatView {
  seatId: string;
  label: string;
  /** agent = AI seat, open = a friend may take it, friend = taken, host = the host's own seat. */
  kind: "agent" | "open" | "friend" | "host";
  takenBy?: string;
  connected?: boolean;
  you: boolean;
  /** Id of the host's saved deck this seat holds (when its list equals a saved deck), for the picker's "current" / "Used by" marks. */
  savedDeckId?: string;
  deck?: { status: LobbyDeckStatus; name?: string; commander?: string; message?: string; errors: string[]; warnings: string[] };
  /** The seat's built deck (commander, cards with counts, type lines and art URLs) for the read-only deck window and the commander art. Present for every kind of seat once its deck is built; the host's own page shows the same thing to the whole table. */
  deckView?: DeckViewModel;
}

export interface LobbyMessage {
  kind: "lobby";
  v: typeof LOBBY_VERSION;
  rev: number;
  hostName: string;
  /** Build id of the host page (src/lib/buildInfo.ts); the friend compares it with its own. */
  hostBuild?: string;
  seats: LobbySeatView[];
  /** Names (+ commander) of the decks saved on the host machine. */
  hostDecks: HostDeckSummary[];
  /** Seat this guest holds, if any. */
  yourSeatId?: string;
  /** Last problem with this guest's request (taken seat, bad deck ...). */
  notice?: string;
}

export const isRemoteConfig = (c: Pick<LobbyConfig, "remoteSlot">) => c.remoteSlot !== undefined;
export const isOpenConfig = (c: Pick<LobbyConfig, "remoteSlot">) => c.remoteSlot === REMOTE_UNASSIGNED;
export const seatOfSlot = <T extends Pick<LobbyConfig, "remoteSlot">>(configs: T[], slot: SlotId): T | undefined => configs.find((c) => c.remoteSlot === slot);

/** A deck counts only once it has been through the host's validation and is legal. */
export function deckReady(c: Pick<LobbyConfig, "deck" | "status">): boolean {
  return c.status !== "building" && Boolean(c.deck?.validation.legal) && c.deck!.validation.errors.length === 0;
}

// ---------- intents (guest -> host) ----------

const SeatId = z.string().min(1).max(64);
const SavedDeckRef = z.object({ source: z.literal("saved"), id: z.string().min(1).max(300) });
const NewDeck = z.object({
  source: z.literal("new"),
  name: z.string().trim().min(1).max(LOBBY_MAX_NAME_CHARS),
  commander: z.string().trim().max(LOBBY_MAX_COMMANDER_CHARS).default(""),
  deckList: z.string().min(1).max(LOBBY_MAX_DECKLIST_CHARS)
});
export const DeckChoiceSchema = z.discriminatedUnion("source", [SavedDeckRef, NewDeck]);
export type DeckChoice = z.infer<typeof DeckChoiceSchema>;

export type LobbyIntent = { type: "take_seat"; seatId: string } | { type: "leave_seat" } | { type: "set_deck"; deck: DeckChoice };

export const LOBBY_INTENT_NAMES = ["lobby_take_seat", "lobby_leave_seat", "lobby_set_deck"] as const;
export const isLobbyIntentName = (name: string) => (LOBBY_INTENT_NAMES as readonly string[]).includes(name);

/** Whitelist + validation of a relayed intent. Never throws; anything not understood is an error (the guest is untrusted). */
export function parseLobbyIntent(name: string, args: unknown[]): { ok: true; intent: LobbyIntent } | { ok: false; error: string } {
  const bad = { ok: false as const, error: "That request was not understood." };
  try {
    if (name === "lobby_take_seat") {
      const seatId = SeatId.safeParse(args[0]);
      return seatId.success && args.length === 1 ? { ok: true, intent: { type: "take_seat", seatId: seatId.data } } : bad;
    }
    if (name === "lobby_leave_seat") return args.length === 0 ? { ok: true, intent: { type: "leave_seat" } } : bad;
    if (name === "lobby_set_deck") {
      const deck = DeckChoiceSchema.safeParse(args[0]);
      if (!deck.success || args.length !== 1) return { ok: false, error: "The deck was not accepted (check the name, commander and list size)." };
      return { ok: true, intent: { type: "set_deck", deck: deck.data } };
    }
  } catch {
    /* fall through */
  }
  return bad;
}

/** The "Commander: X" line of a pasted list, if any. */
export function commanderFromList(deckList: string): string {
  const m = /^\s*commander\s*:\s*(.+?)\s*$/im.exec(deckList);
  return m ? m[1] : "";
}

/** Turns a deck choice into what the setup form's validation takes (commander + deck list), looking saved decks up in the host's library. */
export function resolveDeckChoice(choice: DeckChoice, library: { id: string; label: string; commander: string; deckList: string }[]): { ok: true; name: string; commander: string; deckList: string } | { ok: false; error: string } {
  if (choice.source === "saved") {
    const saved = library.find((d) => d.id === choice.id);
    return saved ? { ok: true, name: saved.label, commander: saved.commander, deckList: saved.deckList } : { ok: false, error: "That saved deck no longer exists on the host." };
  }
  return { ok: true, name: choice.name, commander: choice.commander || commanderFromList(choice.deckList), deckList: choice.deckList };
}

// ---------- state changes on the host's configs (all return new arrays; the same array when nothing changed) ----------

/** Deck fields cleared when a seat is (re)opened or its friend leaves. */
export const OPEN_SEAT_PATCH = { mode: "decklist" as const, commander: "", deckList: "", deck: undefined, status: "empty" as const, message: "Waiting for a friend to take this seat.", activity: [] as string[] };

/** Patch that turns a seat into an open friend seat (host's selector, "free seat"). */
export const openSeatPatch = () => ({ kind: "human" as const, remoteSlot: REMOTE_UNASSIGNED, empty: false, ...OPEN_SEAT_PATCH, activity: [] as string[] });

const DECK_FIELDS = ["mode", "commander", "deckList", "deck", "status", "message", "activity"] as const;

export function claimSeat<T extends LobbyConfig>(configs: T[], guests: GuestInfo[], slot: SlotId, seatId: string): { configs: T[]; error?: string } {
  const target = configs.find((c) => c.seatId === seatId);
  if (!guests.some((g) => g.seatId === slot && g.connected)) return { configs, error: "You are not connected." };
  if (!target || !isRemoteConfig(target)) return { configs, error: "That seat is not open for friends." };
  if (target.remoteSlot === slot) return { configs };
  if (!isOpenConfig(target)) return { configs, error: "Someone else already took that seat." };
  const old = seatOfSlot(configs, slot);
  return {
    configs: configs.map((c) => {
      if (c.seatId === seatId) {
        const carried = old ? Object.fromEntries(DECK_FIELDS.map((f) => [f, old[f]])) : {};
        return { ...c, ...carried, remoteSlot: slot };
      }
      if (old && c.seatId === old.seatId) return { ...c, ...openSeatPatch() };
      return c;
    })
  };
}

export function releaseSlot<T extends LobbyConfig>(configs: T[], slot: SlotId): T[] {
  const seat = seatOfSlot(configs, slot);
  return seat ? configs.map((c) => (c === seat ? { ...c, ...openSeatPatch() } : c)) : configs;
}

/** Frees seats claimed by a slot that is no longer in the room at all (kicked / room restored without it). A merely disconnected guest keeps the
 * seat so a reconnect with the same token slots back in; readiness (lobbyBlockers) still demands a live connection. */
export function reconcileClaims<T extends LobbyConfig>(configs: T[], guests: GuestInfo[]): T[] {
  let changed = false;
  const next = configs.map((c) => {
    if (!isRemoteConfig(c) || isOpenConfig(c) || guests.some((g) => g.seatId === c.remoteSlot)) return c;
    changed = true;
    return { ...c, ...openSeatPatch() };
  });
  return changed ? next : configs;
}

/** Reasons PLAY must stay disabled because of the friend seats (empty when every friend seat is taken, connected and has a legal deck). */
export function lobbyBlockers(configs: LobbyConfig[], guests: GuestInfo[]): { seatId: string; reason: string }[] {
  const out: { seatId: string; reason: string }[] = [];
  for (const c of activeSeats(configs)) {
    if (!isRemoteConfig(c)) continue;
    if (isOpenConfig(c)) out.push({ seatId: c.seatId, reason: "open - waiting for a friend to take it" });
    else if (!guests.some((g) => g.seatId === c.remoteSlot && g.connected)) out.push({ seatId: c.seatId, reason: "its friend is disconnected" });
    else if (c.status === "building") out.push({ seatId: c.seatId, reason: "deck is still validating" });
    else if (!deckReady(c)) out.push({ seatId: c.seatId, reason: "no valid deck yet" });
  }
  return out;
}

// ---------- the message friends see ----------

const deckName = (c: LobbyConfig, names: Record<string, string>) => (c.deckList.trim() ? names[c.seatId] || undefined : undefined);

export const LOBBY_MAX_VIEW_CARDS = 400;
const MAX_CARD_NAME = 200;
const MAX_ART_URL = 600;

/** The deck window data of a seat (only once the deck is built; a friend's half-typed list is not shown). */
function seatDeckView(c: LobbyConfig, names: Record<string, string>): DeckViewModel | undefined {
  const deck = c.deck;
  if (!deck?.cards || !deck.commander) return undefined;
  const view = deckViewFromDeck(deck as DeckSource, deckName(c, names));
  return parseDeckView(view);
}

const isHttpUrl = (value: unknown): value is string => typeof value === "string" && value.length <= MAX_ART_URL && /^https?:\/\//i.test(value);

function parseViewCard(value: unknown): DeckViewCard | undefined {
  const v = value as Partial<DeckViewCard> | null;
  if (!v || typeof v !== "object" || typeof v.name !== "string" || !v.name || v.name.length > MAX_CARD_NAME) return undefined;
  if (typeof v.count !== "number" || !Number.isInteger(v.count) || v.count < 1 || v.count > 999) return undefined;
  return { name: v.name, count: v.count, ...(typeof v.typeLine === "string" ? { typeLine: v.typeLine.slice(0, 120) } : {}), ...(isHttpUrl(v.art) ? { art: v.art } : {}) };
}

/** Defensive copy of a deck view received over the relay (or about to be sent): drops malformed cards, non-http art URLs and anything past the size caps. Undefined when it is not a deck view at all. */
export function parseDeckView(value: unknown): DeckViewModel | undefined {
  const v = value as Partial<DeckViewModel> | null;
  if (!v || typeof v !== "object" || typeof v.commander !== "string" || !Array.isArray(v.cards)) return undefined;
  const cards = v.cards.slice(0, LOBBY_MAX_VIEW_CARDS).map(parseViewCard).filter((card): card is DeckViewCard => card !== undefined);
  const commanderCard = parseViewCard(v.commanderCard);
  return {
    label: typeof v.label === "string" ? v.label.slice(0, LOBBY_MAX_NAME_CHARS * 3) : v.commander,
    commander: v.commander.slice(0, MAX_CARD_NAME),
    ...(commanderCard ? { commanderCard } : {}),
    cards
  };
}

const MAX_DECK_ID = 300;

/** Defensive copy of the host's saved-deck list (validates ids / names / http art URLs, clamps sizes). Never throws. */
export function parseHostDecks(value: unknown): HostDeckSummary[] {
  if (!Array.isArray(value)) return [];
  const out: HostDeckSummary[] = [];
  for (const item of value.slice(0, LOBBY_MAX_HOST_DECKS)) {
    const d = item as Partial<HostDeckSummary> | null;
    if (!d || typeof d !== "object" || typeof d.id !== "string" || !d.id || d.id.length > MAX_DECK_ID || typeof d.label !== "string") continue;
    out.push({ id: d.id, label: d.label.slice(0, LOBBY_MAX_NAME_CHARS * 3), commander: typeof d.commander === "string" ? d.commander.slice(0, LOBBY_MAX_COMMANDER_CHARS) : "", ...(isHttpUrl(d.art) ? { art: d.art } : {}) });
  }
  return out;
}

/** The deck assignment a guest's lobby_set_deck produces. The target seat is ALWAYS the sender's own seat (the intent carries no seat id; `slot` is
 * the relay-authenticated sender), so a friend can never change another seat's deck. */
export function planSetDeck(
  configs: LobbyConfig[],
  slot: SlotId,
  choice: DeckChoice,
  library: { id: string; label: string; commander: string; deckList: string }[]
): { ok: true; seatId: string; name: string; patch: { commander: string; deckList: string; deck: undefined; mode: "decklist"; status: "empty"; activity: string[] } } | { ok: false; error: string } {
  const seat = seatOfSlot(configs, slot);
  if (!seat) return { ok: false, error: "Take a seat first, then choose a deck." };
  const resolved = resolveDeckChoice(choice, library);
  if (!resolved.ok) return resolved;
  return { ok: true, seatId: seat.seatId, name: resolved.name, patch: { commander: resolved.commander, deckList: resolved.deckList, deck: undefined, mode: "decklist", status: "empty", activity: [] } };
}

/** What `slot` may see: everyone's seat + deck status/commander, but deck errors/warnings and notices only for their own seat. */
export function buildLobbyMessage(input: {
  configs: LobbyConfig[];
  guests: GuestInfo[];
  slot: SlotId;
  hostName: string;
  /** defaults to this page's own build id */
  hostBuild?: string;
  hostDecks: HostDeckSummary[];
  deckNames?: Record<string, string>;
  /** seatId -> id of the saved deck the seat holds */
  savedIds?: Record<string, string>;
  notice?: string;
  rev: number;
}): LobbyMessage {
  const names = input.deckNames ?? {};
  const seats: LobbySeatView[] = activeSeats(input.configs).map((c) => {
    const you = c.remoteSlot === input.slot;
    const view = seatDeckView(c, names);
    const savedDeckId = input.savedIds?.[c.seatId];
    const base = { seatId: c.seatId, label: c.name, you, ...(view ? { deckView: view } : {}), ...(savedDeckId ? { savedDeckId } : {}) };
    if (!isRemoteConfig(c)) return { ...base, kind: c.kind === "agent" ? "agent" : "host" };
    if (isOpenConfig(c)) return { ...base, kind: "open" };
    const guest = input.guests.find((g) => g.seatId === c.remoteSlot);
    const status: LobbyDeckStatus = c.status === "building" ? "building" : deckReady(c) ? "ready" : c.status === "error" || c.deck ? "error" : "empty";
    const deck: LobbySeatView["deck"] = {
      status,
      name: deckName(c, names),
      commander: c.commander || undefined,
      message: you ? c.message : undefined,
      errors: you ? (c.deck?.validation.errors ?? []).slice(0, 10) : [],
      warnings: you ? (c.deck?.validation.warnings ?? []).slice(0, 10) : []
    };
    return { ...base, kind: "friend", takenBy: guest?.displayName ?? "Friend", connected: Boolean(guest?.connected), deck };
  });
  return {
    kind: "lobby",
    v: LOBBY_VERSION,
    rev: input.rev,
    hostName: input.hostName,
    ...(cleanBuildId(input.hostBuild ?? BUILD_ID) ? { hostBuild: cleanBuildId(input.hostBuild ?? BUILD_ID) } : {}),
    seats,
    hostDecks: parseHostDecks(input.hostDecks),
    yourSeatId: seatOfSlot(input.configs, input.slot)?.seatId,
    notice: input.notice
  };
}

/** Stable text of a message ignoring rev (publish only on change). */
export const lobbyFingerprint = (m: LobbyMessage) => JSON.stringify({ ...m, rev: 0 });

export function isLobbyMessage(value: unknown): value is LobbyMessage {
  const m = value as Partial<LobbyMessage> | null;
  return Boolean(m && typeof m === "object" && m.kind === "lobby" && m.v === LOBBY_VERSION && typeof m.rev === "number" && Array.isArray(m.seats) && Array.isArray(m.hostDecks));
}

// ---------- decks a guest remembers in its own browser ----------

export interface MyDeck {
  name: string;
  commander: string;
  deckList: string;
}
export const MY_DECKS_KEY = "mtg-mp-my-decks";
export const MY_DECKS_MAX = 30;

export function parseMyDecks(raw: string | null | undefined): MyDeck[] {
  try {
    const value = JSON.parse(raw ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter((d): d is MyDeck => d && typeof d.name === "string" && typeof d.deckList === "string" && typeof d.commander === "string")
      .slice(0, MY_DECKS_MAX);
  } catch {
    return [];
  }
}

/** Adds/replaces (by name, case-insensitive) a remembered deck; newest first. */
export function rememberDeck(decks: MyDeck[], deck: MyDeck): MyDeck[] {
  return [deck, ...decks.filter((d) => d.name.toLowerCase() !== deck.name.toLowerCase())].slice(0, MY_DECKS_MAX);
}
