"use client";
// Friend's LOBBY screen (multiplayer M4 stage 2): shown on /mp/join after joining and before the host starts the game. It is the host's setup page
// (Page 1: Deck Building) in read-only form: the same seat columns with commander art and a Decklist button that opens the deck window, built from the
// lobby message the host publishes. A friend cannot change, create, save or delete decks (the host assigns them); a friend can take / leave an open seat.
// Seat requests go to the host as intents (lobby_take_seat / lobby_leave_seat); lobby_set_deck is still understood by the host but no longer offered here.
import { useState } from "react";
import type { LobbyMessage } from "@/lib/multiplayer/lobby";
import { SeatColumns } from "@/components/setup/SeatColumns";
import { seatColumnsFromLobby } from "@/components/setup/seatColumnModels";
import { useKernelReady } from "@/components/setup/useKernelReady";

export function LobbyScreen({ lobby, roomCode, sendIntent, onLeave }: { lobby: LobbyMessage; roomCode?: string; sendIntent: (name: string, args: unknown[]) => Promise<string | undefined>; onLeave: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const kernelReady = useKernelReady();
  const mine = lobby.seats.find((s) => s.you);
  async function send(intentName: string, args: unknown[]) {
    setBusy(true);
    setError(await sendIntent(intentName, args));
    setBusy(false);
  }
  const seats = seatColumnsFromLobby(lobby, kernelReady);

  return (
    <main className="app-shell">
      <section className="setup-board">
        <div className="setup-heading">
          <div>
            <p className="eyebrow">Page 1</p>
            <h2>Deck Building</h2>
            <p className="topbar-subtitle">
              {lobby.hostName}&apos;s room{roomCode ? ` ${roomCode}` : ""}. {mine ? "The host chooses the decks and starts the game." : "Take an open seat; the host chooses the decks and starts the game."}
            </p>
            {lobby.notice || error ? <p className="setup-play-message">{error ?? lobby.notice}</p> : null}
          </div>
          <button type="button" onClick={onLeave}>
            Leave room
          </button>
        </div>
        {lobby.seats.length === 0 ? (
          <p data-testid="lobby-no-seats" className="saved-games-panel">
            The host has not opened a seat yet - ask them to set one to &quot;Open for a friend&quot;.
          </p>
        ) : (
          <SeatColumns role="guest" seats={seats} hasSeat={Boolean(mine)} busy={busy} onTakeSeat={(seatId) => void send("lobby_take_seat", [seatId])} onLeaveSeat={() => void send("lobby_leave_seat", [])} />
        )}
      </section>
    </main>
  );
}
