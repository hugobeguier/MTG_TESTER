// View models of the setup page's seat columns, built from the two sources that must show the SAME page: the host's own seat configs, and the lobby
// message a friend receives. Pure (no React / I/O) so both screens and the tests share it.
import { cardArt, deckViewFromDeck, savedDeckIdOfSeat, type DeckViewModel } from "@/lib/deckView";
import { parseDeckView, type LobbyMessage, type LobbySeatView } from "@/lib/multiplayer/lobby";
import type { SeatConfig } from "@/components/DeckSetup";

export type SeatStatusTone = "ready" | "building" | "error" | "empty";

export interface SeatColumnModel {
  seatId: string;
  name: string;
  /** "Player", "Agent seat", "Friend seat", ... */
  roleLabel: string;
  tone: SeatStatusTone;
  /** short word in the column's corner: Ready / Building / Draft / No deck / Empty */
  statusLabel: string;
  /** the chosen saved deck's id (host dropdown value); "" when none / a pasted list */
  savedDeckId: string;
  deckLabel?: string;
  commander?: string;
  /** commander card art URL */
  art?: string;
  /** the deck for the read-only Decklist window */
  deckView?: DeckViewModel;
  kernelReady?: boolean;
  /** one line under the header: why this seat is not ready, whose seat it is ... */
  note?: string;
  /** host seat-role selector value (multiplayer host only) */
  seatRole?: "empty" | "agent" | "remote";
  empty: boolean;
  /** friend page only: this seat is the viewer's / is open for taking */
  you?: boolean;
  open?: boolean;
}

export function seatStatus(config: Pick<SeatConfig, "empty" | "status" | "deck">): { tone: SeatStatusTone; label: string } {
  if (config.empty) return { tone: "empty", label: "Empty" };
  if (config.status === "building") return { tone: "building", label: "Building" };
  if (config.deck?.validation.legal) return { tone: "ready", label: "Ready" };
  if (config.status === "error") return { tone: "error", label: "Draft" };
  return { tone: "empty", label: config.deck ? "Draft" : "No deck" };
}

const roleLabelOf = (config: SeatConfig) => (config.empty ? "Empty seat" : config.remoteSlot !== undefined ? "Friend seat" : config.kind === "human" ? "Player" : "Agent seat");

/** The host's columns: one per seat (empty seats included so the host can reopen them). */
export function seatColumnsFromConfigs(configs: SeatConfig[], library: { id: string; label: string; commander: string; deckList: string }[], kernelReady: (deck: { label: string; commander: string }) => boolean, notes: Record<string, string> = {}, offerRemote = false): SeatColumnModel[] {
  return configs.map((config) => {
    const status = seatStatus(config);
    const savedDeckId = savedDeckIdOfSeat(config, library) ?? "";
    const saved = library.find((deck) => deck.id === savedDeckId);
    const deckView = config.deck ? deckViewFromDeck(config.deck, saved?.label) : undefined;
    const commanderCard = config.deck?.commanderCard;
    const commander = deckView?.commander ?? (config.commander.trim() || undefined);
    return {
      seatId: config.seatId,
      name: config.name,
      roleLabel: roleLabelOf(config),
      tone: status.tone,
      statusLabel: status.label,
      savedDeckId,
      deckLabel: saved?.label ?? deckView?.label,
      commander,
      art: deckView?.commanderCard?.art ?? cardArt(commanderCard),
      deckView,
      kernelReady: deckView || saved ? kernelReady({ label: saved?.label ?? deckView?.label ?? "", commander: commander ?? "" }) : undefined,
      note: notes[config.seatId] ?? (config.status === "error" && !config.empty ? config.message : undefined),
      seatRole: offerRemote && (config.kind === "agent" || config.remoteSlot !== undefined || config.empty) ? (config.empty ? "empty" : config.remoteSlot !== undefined ? "remote" : "agent") : undefined,
      empty: Boolean(config.empty)
    };
  });
}

const KIND_ROLE: Record<LobbySeatView["kind"], string> = { agent: "Agent seat", open: "Open seat", friend: "Friend seat", host: "Host" };

/** The friend's columns, from the lobby message: the same seats, commander art and read-only deck windows as the host's page. */
export function seatColumnsFromLobby(lobby: Pick<LobbyMessage, "seats">, kernelReady?: (deck: { label: string; commander: string }) => boolean): SeatColumnModel[] {
  return lobby.seats.map((seat) => {
    const deckView = parseDeckView(seat.deckView);
    const deckStatus = seat.deck?.status;
    const tone: SeatStatusTone = seat.kind === "open" ? "empty" : deckStatus === "building" ? "building" : deckStatus === "error" ? "error" : deckStatus === "ready" || (seat.kind !== "friend" && deckView) ? "ready" : "empty";
    const who = seat.kind === "friend" ? `${seat.takenBy ?? "Friend"}${seat.connected ? "" : " (disconnected)"}` : undefined;
    return {
      seatId: seat.seatId,
      name: seat.label,
      roleLabel: seat.you ? `${KIND_ROLE[seat.kind]} (you)` : KIND_ROLE[seat.kind],
      tone,
      statusLabel: seat.kind === "open" ? "Open" : tone === "ready" ? "Ready" : tone === "building" ? "Building" : tone === "error" ? "Draft" : "No deck",
      savedDeckId: seat.savedDeckId ?? "",
      deckLabel: deckView?.label ?? seat.deck?.name,
      commander: deckView?.commander ?? seat.deck?.commander,
      art: deckView?.commanderCard?.art,
      deckView,
      kernelReady: deckView && kernelReady ? kernelReady({ label: deckView.label, commander: deckView.commander }) : undefined,
      note: who,
      empty: false,
      you: seat.you,
      open: seat.kind === "open"
    };
  });
}
