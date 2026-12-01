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
});
