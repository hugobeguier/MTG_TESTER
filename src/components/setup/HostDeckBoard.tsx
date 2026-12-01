"use client";
// The host's deck area of the setup page: the seat columns plus the "Create or edit decks" button that opens the deck window in edit mode.
// Choosing a deck for a seat does what the old "Load saved deck" dropdown did (copy the list into the seat config, then build/validate it through
// the existing buildDeck); everything about creating, saving and deleting decks lives in the window.
import { useState } from "react";
import { deckWindowCapabilities } from "@/lib/deckView";
import type { SavedDeck, SeatConfig } from "@/components/DeckSetup";
import { seatRolePatch } from "@/components/DeckSetup";
import { DeckDraftForm } from "./DeckDraftForm";
import { DeckWindow } from "./DeckWindow";
import { SeatColumns } from "./SeatColumns";
import { seatColumnsFromConfigs } from "./seatColumnModels";
import { useDeckWindow } from "./useDeckWindow";
import { useKernelReady } from "./useKernelReady";

export interface HostDeckBoardProps {
  configs: SeatConfig[];
  library: SavedDeck[];
  onBuildDeck: (config: SeatConfig) => void | Promise<void>;
  onUpdateConfig: (seatId: string, patch: Partial<SeatConfig>) => void;
  /** /mp/host: offer the "Seat played by" selector */
  multiplayerHost?: boolean;
  /** why a friend seat is not ready yet, per seat id */
  seatNotes?: Record<string, string>;
}

function HostDeckWindow({ library, builderName, kernelReady, onClose }: { library: SavedDeck[]; builderName: string; kernelReady: (deck: { label: string; commander: string }) => boolean; onClose: () => void }) {
  const { windowProps, draftForm } = useDeckWindow({ library, kernelReady, builderName });
  const draft = draftForm.draft;
  return <DeckWindow title="Create or edit decks" caps={deckWindowCapabilities("host", "edit")} {...windowProps} draftPane={draft ? <DeckDraftForm {...draftForm} draft={draft} /> : undefined} onClose={onClose} />;
}

export function HostDeckBoard({ configs, library, onBuildDeck, onUpdateConfig, multiplayerHost = false, seatNotes }: HostDeckBoardProps) {
  const [editing, setEditing] = useState(false);
  const kernelReady = useKernelReady();
  const columns = seatColumnsFromConfigs(configs, library, kernelReady, seatNotes, multiplayerHost);
  const builderName = configs.find((config) => config.kind === "agent" && !config.empty)?.name ?? "Veyra";

  function chooseDeck(seatId: string, deckId: string) {
    const saved = library.find((deck) => deck.id === deckId);
    const config = configs.find((item) => item.seatId === seatId);
    if (!saved || !config) return;
    const patch = { commander: saved.commander, deckList: saved.deckList, deck: undefined, mode: "decklist" as const, status: "empty" as const };
    onUpdateConfig(seatId, patch);
    void onBuildDeck({ ...config, ...patch });
  }

  return (
    <>
      <p>
        <button type="button" className="link-button" onClick={() => setEditing(true)}>
          Create or edit decks
        </button>
      </p>
      <SeatColumns role="host" seats={columns} library={library} kernelReady={kernelReady} onChooseDeck={chooseDeck} onSeatRole={multiplayerHost ? (seatId, role) => onUpdateConfig(seatId, seatRolePatch(role)) : undefined} />
      {editing ? <HostDeckWindow library={library} builderName={builderName} kernelReady={kernelReady} onClose={() => setEditing(false)} /> : null}
    </>
  );
}
