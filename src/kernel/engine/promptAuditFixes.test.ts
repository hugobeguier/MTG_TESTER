// Prompt-audit wording fixes: "any target" nouns, vague replacement questions, dredge / as-enters sources, named player targets, colliding option labels.
import { describe, expect, it } from "vitest";
import { loadDraftLookup } from "@/kernel/observer/draftLookup";
import { describeTarget, promptForReplacement } from "@/kernel/prompts";
import { toTableState } from "@/kernel/integration/tableState";
import { ctx, mini } from "@/kernel/integration/testgame";
import { disambiguateOptions } from "./resolve";
import type { Ability } from "@/kernel/schema";

const dl = loadDraftLookup();

function instructionsOf(name: string): string[] {
  const def = dl.lookup(name);
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === "object") {
      const o = n as Record<string, unknown>;
      if (typeof o.instruction === "string") out.push(o.instruction);
      Object.values(o).forEach(walk);
    }
  };
  walk(def?.kernel);
  return out;
}

describe("target wording", () => {
  it("describes an any-target spec with its noun", () => {
    expect(describeTarget({ id: "t1", what: "any", count: { min: 1, max: 1 } })).toBe("any target");
    expect(describeTarget({ id: "t1", what: "any", count: { min: 0, max: 2 } })).toBe("up to two targets");
  });
  it("no real card prompt ends with a bare 'target'", () => {
    for (const n of ["Lightning Bolt", "Scourge of Valkas", "Swords to Plowshares", "Counterspell", "Go for the Throat", "Fireball", "Leyline Tyrant", "Dragon Tempest", "Terror of the Peaks"]) {
      const ins = instructionsOf(n);
      if (n !== "Fireball" && n !== "Terror of the Peaks") expect(ins.length, n).toBeGreaterThan(0);
      for (const i of ins) {
        expect(i, `${n}: ${i}`).not.toMatch(/(?<!any )\btarget[.?]?\s*$/);
        expect(i, `${n}: ${i}`).not.toMatch(/^Choose target\.?$/);
      }
    }
    expect(instructionsOf("Lightning Bolt")).toContain("Choose any target.");
  });
});

describe("replacement questions", () => {
  it("Cursed Mirror says what the optional replacement does", () => {
    const ab = dl.lookup("Cursed Mirror")!.kernel!.abilities.find((a: Ability) => a.replacement)!;
    const p = promptForReplacement("Cursed Mirror", ab.replacement!);
    expect(p.instruction).toMatch(/enter as a copy of a creature on the battlefield until end of turn, except it has haste/);
    expect(p.instruction).not.toMatch(/apply this replacement|also:/);
    expect(p.yesLabel).toBeTruthy();
    expect(p.noLabel).toBeTruthy();
  });
});

describe("decision sources", () => {
  it("names the dredge card as the source of the dredge question", () => {
    const t = mini(["human", "agent"], { phase: "precombat_main" });
    const loam = t.give("human", "Life from the Loam", "graveyard");
    for (let i = 0; i < 6; i++) t.give("human", "Forest", "library");
    const spell = t.give("human", "Brainstorm", "hand");
    for (let i = 0; i < 2; i++) t.give("human", "Island", "battlefield");
    t.ok({ type: "castSpell", player: "human", cardId: spell, autoPay: true });
    t.settle();
    const d = toTableState(t.state, "human", { ctx }).decision!;
    expect(d.title).toMatch(/Life from the Loam/);
    expect(d.sourceCard?.name).toBe("Life from the Loam");
    expect(d.options.some((o) => o.id === loam)).toBe(true);
    expect(t.state.pending!.prompt.instruction).toMatch(/Life from the Loam \(dredge 3\)/);
  });
  it("Devour keeps naming the creature as its source", () => {
    const t = mini(["human", "agent"], { phase: "precombat_main" });
    t.give("human", "Grizzly Bears", "battlefield");
    for (let i = 0; i < 5; i++) t.give("human", "Forest", "battlefield");
    const r = t.give("human", "Ribtruss Roaster", "hand");
    t.ok({ type: "castSpell", player: "human", cardId: r, autoPay: true });
    t.settle();
    expect(t.state.pending!.prompt.source?.card).toBe("Ribtruss Roaster");
  });
});

describe("player target in a yes / no question", () => {
  it("names the targeted opponent", () => {
    const t = mini(["human", "agent"], { phase: "precombat_main" });
    const id = t.give("human", "Mister Negative", "hand");
    for (let i = 0; i < 7; i++) { t.give("human", "Plains", "battlefield"); t.give("human", "Swamp", "battlefield"); }
    t.ok({ type: "castSpell", player: "human", cardId: id, autoPay: true });
    for (let i = 0; i < 10; i++) { const p = t.state.pending; if (p?.kind === "choose_yes_no") break; if (p) t.answer({ ids: [p.options[0].id] }); else t.settle(); }
    const p = t.state.pending;
    expect(p?.kind).toBe("choose_yes_no");
    expect(p!.prompt.instruction).toMatch(/exchange life totals with agent/i);
    expect(p!.prompt.instruction).not.toMatch(/target player/);
  });
});

describe("colliding option labels", () => {
  it("adds owner and zone when two cards share a name", () => {
    const t = mini(["human", "agent"], { phase: "precombat_main" });
    const a = t.give("human", "Grizzly Bears", "graveyard");
    const b = t.give("agent", "Grizzly Bears", "graveyard");
    const c = t.give("agent", "Forest", "graveyard");
    const run = { s: t.state } as never;
    const spec = disambiguateOptions(run, { kind: "choose_targets", player: "human", prompt: { title: "x", instruction: "y" }, options: [{ id: a, label: "Grizzly Bears" }, { id: b, label: "Grizzly Bears" }, { id: c, label: "Forest" }], min: 1, max: 1 });
    const labels = spec.options.map((o) => o.label);
    expect(labels[0]).not.toBe(labels[1]);
    expect(labels[0]).toMatch(/Grizzly Bears \(.*graveyard\)/);
    expect(labels[2]).toBe("Forest");
  });
});
