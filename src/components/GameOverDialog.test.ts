import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GameOverDialog } from "./GameOverDialog";
import type { GameSession } from "@/lib/types";

const seat = (id: string, name: string) => ({ id, name, hasLost: false }) as never;
const render = (s: Partial<GameSession>) => renderToStaticMarkup(createElement(GameOverDialog, { session: { id: "x", createdAt: "", status: "complete", seats: [seat("p1", "Ann"), seat("p2", "Bo")], ...s } as GameSession, gameStarting: false, setupMessage: undefined, onPlayAgain: () => undefined, onDismiss: () => undefined, onBackToSetup: () => undefined }));

describe("GameOverDialog", () => {
  it("a drawn game says Draw, names no winner and gives the loop reason", () => {
    const html = render({ drawn: true, endReason: "Mandatory infinite loop: the game is a draw (CR 104.4b)" });
    expect(html).toContain("Draw: no winner.");
    expect(html).toContain("CR 104.4b");
    expect(html).toContain("Ann: draws");
    expect(html).not.toContain("won!");
  });
  it("a win still names the winner", () => {
    expect(render({ winnerSeatId: "p2" })).toContain("Bo won!");
  });
  it("offers the restart only when the host supplies one (a multiplayer host does not)", () => {
    const s = { id: "x", createdAt: "", status: "complete", seats: [seat("p1", "Ann")] } as unknown as GameSession;
    const props = { session: s, gameStarting: false, setupMessage: undefined, onDismiss: () => undefined, onBackToSetup: () => undefined };
    expect(renderToStaticMarkup(createElement(GameOverDialog, { ...props, onPlayAgain: () => undefined }))).toContain("Play again (same decks)");
    const none = renderToStaticMarkup(createElement(GameOverDialog, props));
    expect(none).not.toContain("Play again");
    expect(none).toContain("Back to setup");
  });
});
