import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LibraryTopControl, libraryTopModel } from "./LibraryTopControl";
import type { VisibleCard } from "@/lib/types";

const card = (o: Partial<VisibleCard> = {}): VisibleCard => ({ id: "c1", name: "Sol Ring", typeLine: "Artifact", oracleText: "", manaValue: 1, colors: [], role: "ramp", zone: "library", ...o }) as VisibleCard;
const hidden = card({ id: "hidden:p1:library:0", name: "Hidden card", role: "hidden", typeLine: "" });

describe("libraryTopModel", () => {
  it("kernel: a real top card is visible; castable only when the kernel lists a cast", () => {
    expect(libraryTopModel(card(), [], [])).toEqual({ visible: true, castable: false });
    expect(libraryTopModel(card(), [], ["c1"])).toEqual({ visible: true, castable: true });
  });
  it("kernel: a hidden stub is never shown", () => {
    expect(libraryTopModel(hidden, [], ["hidden:p1:library:0"])).toEqual({ visible: false, castable: false });
    expect(libraryTopModel(undefined, [], [])).toEqual({ visible: false, castable: false });
  });
  it("legacy: follows the battlefield permission", () => {
    const forge = { oracleText: "You may cast artifact spells and colorless spells from the top of your library." };
    expect(libraryTopModel(card(), [forge])).toEqual({ visible: true, castable: true });
    expect(libraryTopModel(card(), [])).toEqual({ visible: false, castable: false });
  });
});

describe("LibraryTopControl markup", () => {
  const hover = { onMouseEnter: () => undefined, onMouseLeave: () => undefined };
  it("enabled cast button names the card; thumbnail is focusable", () => {
    const html = renderToStaticMarkup(<LibraryTopControl card={card()} castable hover={hover} onCast={() => undefined} />);
    expect(html).toContain("Cast top of library: Sol Ring");
    expect(html).toContain("library-top-thumb");
    expect(html).not.toMatch(/data-testid="library-top-cast"[^>]*disabled/);
  });
  it("not castable: the button is disabled but the card is still shown", () => {
    const html = renderToStaticMarkup(<LibraryTopControl card={card({ typeLine: "Land", name: "Forest" })} castable={false} hover={hover} onCast={() => undefined} />);
    expect(html).toContain("Top of library: Forest");
    expect(html).toMatch(/disabled/);
  });
});
