// The 3D table's "did anything visible change" key. The scene is rebuilt only when this string changes, so everything a rebuild draws must be in it
// and nothing else may be (a position that is being moved imperatively during a drag is left out, see `ignorePositionOf`).
import type { GameSession, VisibleCard } from "@/lib/types";
import { effectivePower, effectiveToughness } from "@/lib/counters";
import { isSummoningSick } from "@/lib/summoningSickness";

export function battlefieldImageUrls(card: VisibleCard): string[] {
  return Array.from(new Set([
    card.imageUris?.normal ??
      card.imageUris?.large ??
      card.imageUris?.png ??
      card.faces?.[0]?.imageUris?.normal ??
      card.faces?.[0]?.imageUris?.large ??
      card.imageUris?.borderCrop ??
      card.faces?.[0]?.imageUris?.borderCrop,
    card.imageUris?.large,
    card.imageUris?.png,
    card.faces?.[0]?.imageUris?.normal,
    card.faces?.[0]?.imageUris?.large,
    card.imageUris?.borderCrop,
    card.faces?.[0]?.imageUris?.borderCrop
  ].filter((url): url is string => Boolean(url))));
}

/** `ignorePositionOf`: a card the player is dragging right now; its x/z are not part of the key (the mesh follows the pointer directly), so the drag does not rebuild the scene per move. */
export function buildTableRenderKey(session: GameSession, selectedCardId: string | undefined, ignorePositionOf?: string): string {
  return JSON.stringify({
    active: session.activePlayerId,
    monarch: session.monarchSeatId,
    initiative: session.initiativeSeatId,
    selected: selectedCardId,
    seats: session.seats.map((seat) => ({
      id: seat.id,
      life: seat.life,
      // The corner badges on the life plate (emblem count, experience) are painted into its texture, so they must be part of the rebuild key.
      emblems: seat.emblems?.length ?? 0,
      experience: seat.experienceCounters ?? 0,
      zones: {
        library: seat.zones.library,
        hand: seat.zones.hand,
        graveyard: seat.zones.graveyard,
        exile: seat.zones.exile,
        command: seat.zones.command
      },
      commander: seat.board.commander ? cardRenderKey(seat.board.commander) : undefined,
      battlefield: seat.board.battlefield.map((card) => cardRenderKey(card, card.id === ignorePositionOf))
    }))
  });
}

export function cardRenderKey(card: VisibleCard, ignorePosition = false) {
  return {
    id: card.id,
    name: card.name,
    tapped: Boolean(card.tapped),
    attacking: Boolean(card.attacking),
    attackTarget: card.attackTargetId,
    blocking: Boolean(card.blocking),
    sick: isSummoningSick(card),
    image: battlefieldImageUrls(card)[0],
    x: ignorePosition ? undefined : card.battlefieldPosition?.x,
    z: ignorePosition ? undefined : card.battlefieldPosition?.z,
    counters: card.counters?.map((counter) => `${counter.kind}:${counter.count}`).join("|"),
    damage: card.damage ?? 0,
    stack: card.stackCount ? `${card.stackCount}/${card.stackSelected ?? 0}` : undefined,
    // The power/toughness plate follows the live values (counters, until-end-of-turn bonuses, Auras and Equipment), so a change redraws it.
    pt: card.typeLine.includes("Creature") ? `${effectivePower(card)}/${effectiveToughness(card)}` : undefined
  };
}
