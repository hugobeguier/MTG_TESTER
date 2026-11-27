import { describe, expect, it } from "vitest";
import type { GameSession, PlayerSeat, VisibleCard } from "@/lib/types";
import { incomingAttackView } from "./ThreeGameTable";

const card = (id: string, name: string, extra: Partial<VisibleCard> = {}): VisibleCard => ({
  id,
  name,
  typeLine: "Creature",
  oracleText: "",
  power: "3",
  toughness: "3",
  ...extra
} as VisibleCard);

const seat = (id: string, name: string, kind: "human" | "agent", battlefield: VisibleCard[]): PlayerSeat => ({
  id,
  name,
  kind,
  life: 40,
  commanderDamage: {},
  board: { hand: [], battlefield },
  zones: { library: 0, hand: 0, battlefield: battlefield.length, graveyard: 0, exile: 0, command: 0 }
} as PlayerSeat);

const game = (seats: PlayerSeat[]): GameSession => ({ seats } as GameSession);

describe("incomingAttackView", () => {
  it("lists every creature attacking the human and totals their current power", () => {
    const view = incomingAttackView(game([
      seat("me", "You", "human", []),
      seat("foe", "Malik", "agent", [
        card("a", "Shark Typhoon", { attacking: true, attackTargetId: "me", power: "5" }),
        card("b", "Spirit", { attacking: true, attackTargetId: "me", power: "2", counters: [{ kind: "+1/+1", count: 1 }] }),
        card("home", "Staying Home")
      ])
    ]));
    expect(view?.creatureCount).toBe(2);
    expect(view?.totalPower).toBe(8);
    expect(view?.attackers.map(({ card: attacker }) => attacker.name)).toEqual(["Shark Typhoon", "Spirit"]);
  });

  it("counts every member of an attacking token stack", () => {
    const view = incomingAttackView(game([
      seat("me", "You", "human", []),
      seat("foe", "Malik", "agent", [
        card("thopters", "Thopter", { attacking: true, attackTargetId: "me", power: "1", toughness: "1", stackCount: 5, token: true })
      ])
    ]));
    expect(view?.creatureCount).toBe(5);
    expect(view?.totalPower).toBe(5);
    expect(view?.attackers[0]).toMatchObject({ count: 5 });
  });

  it("also identifies attacks aimed at the human's planeswalker and ignores attacks elsewhere", () => {
    const walker = card("pw", "Aminatou, the Fateshifter", { typeLine: "Legendary Planeswalker — Aminatou" });
    const view = incomingAttackView(game([
      seat("me", "You", "human", [walker]),
      seat("foe", "Malik", "agent", [
        card("at-pw", "Dragon", { attacking: true, attackTargetId: "pw" }),
        card("elsewhere", "Goblin", { attacking: true, attackTargetId: "third" })
      ]),
      seat("third", "Third player", "agent", [])
    ]));
    expect(view?.attackers).toHaveLength(1);
    expect(view?.attackers[0]).toMatchObject({ targetName: "Aminatou, the Fateshifter" });
  });

  it("stays hidden when nobody is attacking the human", () => {
    expect(incomingAttackView(game([
      seat("me", "You", "human", []),
      seat("foe", "Malik", "agent", [card("home", "Staying Home")])
    ]))).toBeUndefined();
  });
});
