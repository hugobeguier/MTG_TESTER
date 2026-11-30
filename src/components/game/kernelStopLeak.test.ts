// Regression: which legal actions can make hasResponse() true for a human with NO open mana and no activated-ability permanents, with an opponent's item on the stack?
// Finding: none of these leak (castSpell / activateAbility are probed with autoPay, so an unpayable cast or activation is never listed); the stop in the user's report
// therefore comes from Full Control / Stop Next ("Pass to next step" arms Stop Next silently) or a stale page, which the new explain line now names.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { legalActions } from "@/kernel/engine/legal";
import { hasResponse, isManaOnlyAbility } from "./kernelStops";

const HAND = ["Street Wraith", "Force of Will", "Snuff Out", "Brainstorm", "Ninja of the Deep Hours", "Mishra's Bauble", "Gush", "Daze", "Swamp", "Ponder", "Fireblast", "Lotus Petal", "Counterspell", "Go for the Throat"];
const GRAVE = ["Faithless Looting", "Gravecrawler", "Think Twice"];

function responses(zone: "hand" | "graveyard" | "command", name: string): string[] {
  const t = mini(["p1", "p2"], { phase: "precombat_main" });
  for (let i = 0; i < 5; i++) { t.give("p1", "Swamp", "library"); t.give("p2", "Swamp", "library"); }
  t.give("p1", name, zone);
  t.give("p1", "Swamp", "hand");
  t.give("p2", "Undead Augur", "battlefield");
  t.state = { ...t.state, turn: { ...t.state.turn, active: "p2", number: 2 }, priority: "p1", passes: [] };
  return legalActions(t.state, "p1", ctx).filter((a) => hasResponse([a], false)).map((a) => `${a.kind}:${a.label}`);
}

describe("a mana-less human has no response", () => {
  for (const n of HAND) it(`${n} in hand`, () => expect(responses("hand", n)).toEqual([]));
  for (const n of GRAVE) it(`${n} in graveyard`, () => expect(responses("graveyard", n)).toEqual([]));
});

describe("mana-only abilities are not responses", () => {
  it("recognises 'Add' abilities and keeps targeted / non-mana ones", () => {
    expect(isManaOnlyAbility("Treasure: {T}, Sacrifice this artifact: Add one mana of any color.")).toBe(true);
    expect(isManaOnlyAbility("Rock: {2}, {T}: Add {C}{C}.")).toBe(true);
    expect(isManaOnlyAbility("Creature: {1}: Destroy target artifact.")).toBe(false);
    expect(isManaOnlyAbility("Fetch: {T}, Pay 1 life, Sacrifice this land: Search your library for a land card.")).toBe(false);
    expect(hasResponse([{ id: "a", kind: "activateAbility", player: "p1", label: "Treasure: {T}, Sacrifice this artifact: Add one mana of any color." }], false)).toBe(false);
  });
});
