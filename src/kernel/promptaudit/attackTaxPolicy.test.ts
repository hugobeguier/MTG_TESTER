// A creature that must attack, with an opposing Propaganda: the scripted human reaches the attack-tax banner, taps sources like a player and declares again (it used to re-declare
// without ever tapping and report "could not get past this screen"). The engine side (requirement waived when the tax is unaffordable, 508.1d) is covered by forcedAttackers.test.ts.
import { describe, expect, it } from "vitest";
import { playUnit } from "./runner";

describe("prompt audit: attack tax banner", () => {
  it("Toski (must attack) against Propaganda: the human pays the tax and gets past declare attackers", () => {
    const r = playUnit({ kind: "scenario", seed: 1058, card: "Toski, Bearer of Secrets", variant: "board", turns: 4, dir: "unused" }, undefined, false);
    expect(r.issues.filter((i) => /could not get past/.test(i.message))).toEqual([]);
    expect(r.reason).not.toBe("human stuck");
  }, 120000);
});
