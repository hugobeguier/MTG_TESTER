// "Top of library": shown while the player may look at the top card of their own library (Mystic Forge, Courser of Kruphix, Future Sight ...).
// The thumbnail / button hover (and keyboard focus) shows the card with the same enlarged preview as a hand card; the cast button is enabled only when a cast is legal now.
import type { VisibleCard } from "@/lib/types";
import { libraryTopCastPermission } from "@/lib/libraryCasting";

export interface LibraryTopModel {
  /** the viewer may look at this card (never a hidden stub) */
  visible: boolean;
  /** a cast / land play from the top is possible right now */
  castable: boolean;
}

/**
 * Kernel mode (`castableIds` given): the kernel's own view carries the top card only when its owner may look at it, so a non-stub card means "may look",
 * and the cast button follows the kernel's legal actions (castableIds). Legacy mode: the card is visible/castable only while a permanent grants the permission.
 */
export function libraryTopModel(top: VisibleCard | undefined, battlefield: Array<{ oracleText: string; abilitiesStripped?: boolean }>, castableIds?: string[]): LibraryTopModel {
  if (!top || top.role === "hidden") return { visible: false, castable: false };
  if (castableIds) return { visible: true, castable: castableIds.includes(top.id) };
  const allowed = Boolean(libraryTopCastPermission(top, battlefield));
  return { visible: allowed, castable: allowed };
}

type Hover = { onMouseEnter: () => void; onMouseLeave: () => void };

export function LibraryTopControl({ card, castable, hover, onCast, onInspect }: { card: VisibleCard; castable: boolean; hover: Hover; onCast: () => void; onInspect?: () => void }) {
  const isLand = card.typeLine.includes("Land");
  const art = card.imageUris?.small ?? card.imageUris?.normal;
  const focusHover = { onFocus: hover.onMouseEnter, onBlur: hover.onMouseLeave };
  return (
    <span className="library-top-control" data-testid="library-top-control" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <button type="button" className="library-top-thumb" data-testid="library-top-thumb" aria-label={`Top of your library: ${card.name}. Click to inspect.`} title="Top of your library (only you can see it)" onClick={onInspect} {...hover} {...focusHover} style={{ padding: 2 }}>
        {art ? <img src={art} alt={card.name} style={{ height: 36, borderRadius: 3, display: "block" }} /> : <span>Top: {card.name}</span>}
      </button>
      <button type="button" data-testid="library-top-cast" disabled={!castable} title={castable ? "You may look at and cast this card from the top of your library" : "Top of your library: you can look at it, but cannot cast it right now"} onClick={onCast} {...hover} {...focusHover}>
        {castable ? `${isLand ? "Play" : "Cast"} top of library: ${card.name}` : `Top of library: ${card.name}`}
      </button>
    </span>
  );
}
