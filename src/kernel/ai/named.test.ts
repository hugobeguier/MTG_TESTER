import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { defaultAnswer } from "@/kernel/observer/actions";
import { chooseDecision } from "./plan";
import { candidates, policyAnswer } from "./simulate";
import type { PendingView } from "@/kernel/engine/types";

/** a seat "agent" with its own cards; Roaming Throne is cast and its "choose a creature type" decision is returned */
function castThrone(setup: (t: ReturnType<typeof mini>) => void) {
  const t = mini(["human", "agent"], { phase: "precombat_main" });
  t.state = { ...t.state, turn: { ...t.state.turn, active: "agent" }, priority: "agent" };
  setup(t);
  for (let i = 0; i < 4; i++) t.give("agent", "Island", "battlefield");
  const throne = t.give("agent", "Roaming Throne", "hand");
  t.ok({ type: "castSpell", player: "agent", cardId: throne, autoPay: true });
  t.settle();
  return { t, throne };
}
const pendingOf = (t: ReturnType<typeof mini>): PendingView => {
  expect(t.state.pending?.kind).toBe("choose_option");
  return t.state.pending!;
};

describe("AI answers to 'choose a creature type'", () => {
  it("diagnosis: the generic default is the first option alphabetically", () => {
    const { t } = castThrone(() => {});
    const p = pendingOf(t);
    expect(p.options.length).toBeGreaterThan(100);
    expect(defaultAnswer(p, t.state, "agent")).toEqual({ ids: [p.options[0].id] });
    expect(p.options[0].id).toBe("Advisor");
  });

  it("a Dragon board (Ur-Dragon in the command zone, Shivan Dragon in play, Dragons in hand) chooses Dragon", () => {
    const { t, throne } = castThrone((g) => {
      const c = g.give("agent", "The Ur-Dragon", "command"); g.state.objects[c].isCommander = true;
      g.give("agent", "Shivan Dragon", "battlefield");
      g.give("agent", "Shivan Dragon", "hand"); g.give("agent", "Shivan Dragon", "hand");
      g.give("agent", "Llanowar Elves", "hand");
    });
    const p = pendingOf(t);
    expect(policyAnswer(p, t.state, ctx, "agent")).toEqual({ ids: ["Dragon"] });
    expect(candidates(p, t.state, ctx, "agent")).toEqual([{ ids: ["Dragon"] }]);
    expect(chooseDecision(p, t.state, ctx, "agent")).toEqual({ ids: ["Dragon"] });
    // end to end: the answer is remembered on the Throne
    t.answer(chooseDecision(p, t.state, ctx, "agent"));
    t.settle();
    expect(t.state.objects[throne].chosen?.type).toBe("Dragon");
  });

  it("an Elf board chooses Elf", () => {
    const { t } = castThrone((g) => { g.give("agent", "Llanowar Elves", "battlefield"); g.give("agent", "Llanowar Elves", "hand"); g.give("agent", "Shivan Dragon", "graveyard"); });
    expect(policyAnswer(pendingOf(t), t.state, ctx, "agent")).toEqual({ ids: ["Elf"] });
  });

  it("an empty seat falls back to the commonest creature type in play, then Human; deterministic", () => {
    const a = castThrone((g) => { g.give("human", "Shivan Dragon", "battlefield"); g.give("human", "Shivan Dragon", "battlefield"); g.give("human", "Llanowar Elves", "battlefield"); });
    expect(policyAnswer(pendingOf(a.t), a.t.state, ctx, "agent")).toEqual({ ids: ["Dragon"] });
    const b = castThrone(() => {});
    const p = pendingOf(b.t);
    expect(policyAnswer(p, b.t.state, ctx, "agent")).toEqual({ ids: ["Human"] });
    expect(policyAnswer(p, b.t.state, ctx, "agent")).toEqual(policyAnswer(p, b.t.state, ctx, "agent"));
  });

  it("never picks a type without supporters when one exists, and ignores the opponent's cards for a benefit", () => {
    const { t } = castThrone((g) => { g.give("human", "Llanowar Elves", "battlefield"); g.give("human", "Llanowar Elves", "battlefield"); g.give("agent", "Shivan Dragon", "graveyard"); });
    expect(policyAnswer(pendingOf(t), t.state, ctx, "agent")).toEqual({ ids: ["Dragon"] });
  });

  it("does not touch decisions that are not named picks (opponent choice, modes)", () => {
    const p = { id: "x", kind: "choose_option", player: "agent", prompt: { title: "Choose an opponent", instruction: "Choose an opponent." }, options: [{ id: "a", label: "a" }, { id: "b", label: "b" }], min: 1, max: 1, cancellable: false } as PendingView;
    const t = mini(["human", "agent"]);
    expect(policyAnswer(p, t.state, ctx, "agent")).toEqual({ ids: ["a"] });
  });
});

describe("AI answers to 'choose a colour' / land type", () => {
  const colorPending = (): PendingView => ({ id: "c", kind: "choose_color", player: "agent", prompt: { title: "Source: choose a color", instruction: "Choose a color." }, options: ["W", "U", "B", "R", "G"].map((c) => ({ id: c, label: c })), min: 1, max: 1, cancellable: false });
  it("prefers the colour of the seat's cards", () => {
    const t = mini(["human", "agent"]);
    t.give("agent", "Shivan Dragon", "hand"); t.give("agent", "Shivan Dragon", "battlefield");
    expect(policyAnswer(colorPending(), t.state, ctx, "agent")).toEqual({ ids: ["R"] });
  });
  it("with no signal keeps the ordinary default", () => {
    const t = mini(["human", "agent"]);
    expect(policyAnswer(colorPending(), t.state, ctx, "agent")).toEqual(defaultAnswer(colorPending(), t.state, "agent"));
  });
});
