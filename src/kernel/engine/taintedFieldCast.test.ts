// "Activate only if you control a Swamp" (Tainted Field): without a Swamp the land makes only {C}, so it must not count towards a black spell being castable
// (the legal-action probe used auto-pay, which counted the land's {W}/{B} ability and offered a {B} instant the player could not pay for).
import { describe, expect, it } from "vitest";
import { ctxOf, realTable } from "./testdb";
import { legalActions } from "./legal";

const castable = (t: ReturnType<typeof realTable>, spell: string) => legalActions(t.state, "p1", ctxOf(t)).some((a) => a.kind === "castSpell" && a.objectId === spell);

describe("Tainted Field without a Swamp", () => {
  it("does not make a black instant castable", () => {
    const t = realTable(["p1", "p2"]);
    t.give("p1", "Tainted Field", "battlefield");
    t.give("p1", "Plains", "battlefield");
    t.give("p2", "Undead Augur", "battlefield");
    const spell = t.give("p1", "Go for the Throat", "hand"); // {1}{B}
    expect(castable(t, spell)).toBe(false);
  });

  it("with a Swamp it can make {B}, so the same instant is castable", () => {
    const t = realTable(["p1", "p2"]);
    t.give("p1", "Tainted Field", "battlefield");
    t.give("p1", "Swamp", "battlefield");
    t.give("p2", "Undead Augur", "battlefield");
    const spell = t.give("p1", "Go for the Throat", "hand");
    expect(castable(t, spell)).toBe(true);
  });
});
