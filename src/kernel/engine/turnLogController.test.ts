// Gyome, Master Chef / countLog: a `controller` filter on turn-log entries ("nontoken creatures that entered under YOUR control this turn").
// The log entry's player is the controller of the object when it entered / died.
import { describe, expect, it } from "vitest";
import { countLog } from "./query";
import type { Run } from "./core";

const run = (turnLog: unknown[]) => ({ s: { turnLog } }) as unknown as Run;
const etb = (player: string, token = false) => ({ type: "etb", player, types: ["creature"], token, ts: 1 });

describe("countLog controller filter", () => {
  const r = run([etb("p1"), etb("p1"), etb("p1", true), etb("p2"), { type: "etb", player: "p1", types: ["land"], token: false, ts: 2 }]);
  const q = { controller: "p1" } as never;
  it("you: only entries of your own, honouring token and type", () => {
    expect(countLog(r, "etb", q, { types: ["creature"], token: false, controller: "you" } as never)).toHaveLength(2);
  });
  it("opponent: only entries of other players", () => {
    expect(countLog(r, "etb", q, { types: ["creature"], controller: "opponent" } as never)).toHaveLength(1);
  });
  it("unsupported controller values still throw instead of silently counting everything", () => {
    expect(() => countLog(r, "etb", q, { controller: "that_player" } as never)).toThrow();
  });
});
