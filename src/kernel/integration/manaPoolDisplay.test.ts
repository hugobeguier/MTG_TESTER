// The table's mana pool counts special mana (spending restrictions / "you don't lose this mana as steps end", e.g. Karn, Legacy Reforged's upkeep mana), which lives in manaUnits.
import { describe, expect, it } from "vitest";
import { manaPoolsOf } from "./toSession";
import { mini } from "./testgame";

describe("manaPoolsOf", () => {
  it("adds the special mana units to the displayed pool", () => {
    const t = mini(["p1", "p2"], { phase: "precombat_main" });
    const p1 = t.state.players.find((p) => p.id === "p1")!;
    p1.manaPool.G = 1;
    p1.manaUnits = [{ color: "C", keep: true, restriction: { types: ["artifact"] } }, { color: "C", keep: true, restriction: { types: ["artifact"] } }, { color: "U" }];
    const pools = manaPoolsOf(t.state);
    expect(pools.p1).toMatchObject({ G: 1, C: 2, U: 1 });
    expect(pools.p2).toMatchObject({ G: 0, C: 0 });
  });
});
