// The prompt audit's quality checks and the book (dedupe / merge): pure, no engine.
import { describe, expect, it } from "vitest";
import { PromptBook } from "./book";
import { checkPrompt, leakFindings } from "./checks";
import { coverageRows, promptReasons } from "./coverage";
import { keyOf, type PromptShape } from "./model";

const base = (o: Partial<PromptShape> = {}): PromptShape => ({
  surface: "decision", kind: "choose_yes_no", card: "Some Card", title: "Some Card: optional", instruction: "Do you want to draw a card and lose 2 life?", layout: "yes_no", layoutLabel: "Yes or no", board: false,
  options: [], optionCount: 0, subjects: [], min: 1, max: 1, cancellable: false, buttons: ["No", "Yes"], extra: {}, ...o
});
const codes = (p: PromptShape, env = {}): string[] => checkPrompt(p, env).map((f) => f.code);

describe("leaks of internal ids into visible text", () => {
  it.each([
    ["an object id", "Pick #272", "leak_object_id"],
    ["a __ label", "Choose __c", "leak_double_underscore"],
    ["a granted ability id", "Resolve ga:#272:x now", "leak_granted_ability"],
    ["a trigger id", "trigger_etb_1 resolves", "leak_trigger_id"],
    ["an ability: prefix", "ability:a1 asks", "leak_ability_prefix"],
    ["undefined", "You get undefined life", "leak_undefined"],
    ["null", "Target null", "leak_null"],
    ["[object", "[object Object]", "leak_object_object"],
    ["a $-template", "Pay $amount mana", "leak_template"],
    ["a raw ability id", "Activate a1", "leak_raw_ability_id"],
    ["a raw seat id", "Give it to p2", "leak_seat_id"],
    ["snake_case", "Choose choose_targets", "leak_snake_case"],
    ["camelCase", "Use castSpellFromHand", "leak_camel_case"]
  ])("flags %s", (_n, text, code) => {
    expect(codes(base({ instruction: text }))).toContain(code);
  });
  it("flags a leak in an option label, a button label and an extra text", () => {
    expect(leakFindings(base({ options: [{ id: "x", label: "ga:#5:x", hasCard: false }] })).map((f) => f.code)).toContain("leak_granted_ability");
    expect(leakFindings(base({ yesLabel: "Pay undefined" })).map((f) => f.code)).toContain("leak_undefined");
    expect(leakFindings(base({ extra: { "banner summary": "tap #12 for mana" } })).map((f) => f.code)).toContain("leak_object_id");
  });
  it("leaves normal text alone: mana symbols, card names, d20, keyword words, the nothing-found cases", () => {
    const ok = base({ instruction: "Pay {2}{U}: draw a card, then roll a d20. Mana value 3 or less (up to two).", card: "AEther Flux", title: "AEther Flux: pay?" });
    expect(leakFindings(ok, { isCardName: (s) => s === "AEther Flux" })).toEqual([]);
    expect(leakFindings(base({ instruction: "Choose Prosper, Tome-Bound or Plains." }))).toEqual([]);
  });
  it("does not take a card name for camelCase when the audit knows it is one", () => {
    const p = base({ instruction: "Cast the card exiled with it?", options: [{ id: "o1", label: "aetherVial", hasCard: true }] });
    expect(codes(p)).toContain("leak_camel_case");
    expect(codes(p, { isCardName: (s: string) => s === "aetherVial" })).not.toContain("leak_camel_case");
  });
});

describe("yes / no checks", () => {
  it("a question about 'these cards' with no subjects is a warning; with subjects it is fine", () => {
    const text = { title: "Vault", instruction: "Do you want to keep these cards on top?" };
    expect(codes(base(text))).toContain("yes_no_subjects_missing");
    expect(codes(base({ ...text, subjects: [{ name: "Island", zone: "library", owner: "Alex" }] }))).not.toContain("yes_no_subjects_missing");
  });
  it("'the card exiled' / 'those creatures' count as being about cards", () => {
    expect(codes(base({ instruction: "Cast the card exiled with Mind's Dilation?" }))).toContain("yes_no_subjects_missing");
    expect(codes(base({ instruction: "Sacrifice those creatures?" }))).toContain("yes_no_subjects_missing");
  });
  it("generic Yes / No with a very short question is flagged, custom labels or a longer text are not", () => {
    expect(codes(base({ instruction: "Shuffle?" }))).toContain("yes_no_vague");
    expect(codes(base({ instruction: "Shuffle?", yesLabel: "Shuffle", noLabel: "Don't shuffle" }))).not.toContain("yes_no_vague");
    expect(codes(base({ instruction: "Do you want to shuffle your library?" }))).not.toContain("yes_no_vague");
  });
});

describe("pick / number / cancel checks", () => {
  const pick = (o: Partial<PromptShape> = {}): PromptShape => base({ kind: "choose_cards", layout: "pick", layoutLabel: "Choose cards", title: "X: choose", instruction: "Choose a card to discard.", buttons: ["Confirm"], ...o });
  const opt = (id: string, label: string, hasCard = true, zone = "hand") => ({ id, label, hasCard, zone });
  it("a pick with no options is an error when something is required", () => {
    expect(checkPrompt(pick({ optionCount: 0, min: 1 })).find((f) => f.code === "pick_no_options")?.severity).toBe("error");
    expect(checkPrompt(pick({ optionCount: 0, min: 0 })).find((f) => f.code === "pick_no_options")?.severity).toBe("warn");
  });
  it("option labels that are bare ids are errors, colour letters are not", () => {
    const bad = pick({ optionCount: 2, options: [opt("#12", "#12"), opt("#13", "Plains")] });
    expect(codes(bad)).toContain("option_bare_id");
    const colours = pick({ kind: "choose_color", optionCount: 2, options: [opt("W", "W", false), opt("U", "U", false)] });
    expect(codes(colours)).not.toContain("option_bare_id");
  });
  it("two different permanents with one label and no owner / zone info (list dialog) is info; basic lands and board picks are fine", () => {
    const servos = pick({ optionCount: 2, options: [opt("#1", "Servo", true, "battlefield"), opt("#2", "Servo", true, "battlefield")] });
    expect(checkPrompt(servos).find((f) => f.code === "ambiguous_labels")?.severity).toBe("info");
    expect(codes({ ...servos, board: true })).not.toContain("ambiguous_labels");
    const plains = pick({ optionCount: 3, options: [opt("#1", "Plains"), opt("#2", "Plains"), opt("#3", "Plains")] });
    expect(codes(plains)).not.toContain("ambiguous_labels");
    const zones = pick({ optionCount: 2, options: [opt("#1", "Servo", true, "battlefield"), opt("#2", "Servo", true, "graveyard")] });
    expect(codes(zones)).not.toContain("ambiguous_labels");
  });
  it("choose-cards options that show no card are a warning", () => {
    expect(codes(pick({ optionCount: 2, options: [opt("a", "Card 1", false), opt("b", "Card 2", false)] }))).toContain("cards_hidden");
  });
  it("a numeric prompt needs a usable range", () => {
    const n = base({ kind: "choose_number", layout: "number", numeric: true, title: "N", instruction: "Pick a number.", min: 0, max: Number.NaN });
    expect(codes(n)).toContain("number_no_range");
    expect(codes({ ...n, max: 5 })).not.toContain("number_no_range");
  });
  it("cancellable with no Cancel in the real markup is a warning", () => {
    expect(codes({ ...base({ cancellable: true }), html: "<div><button>No</button><button>Yes</button></div>" } as PromptShape)).toContain("cancel_invisible");
    expect(codes({ ...base({ cancellable: true }), html: "<div><button>Cancel</button></div>" } as PromptShape)).not.toContain("cancel_invisible");
    expect(codes(base({ cancellable: true, buttons: ["Cancel", "No", "Yes"] }))).not.toContain("cancel_invisible");
  });
});

describe("text checks", () => {
  it("empty title / instruction", () => {
    expect(codes(base({ title: "" }))).toContain("no_title");
    expect(codes(base({ instruction: "" }))).toContain("no_instruction");
  });
  it("the card's rules text repeated as the prompt", () => {
    const oracle = "Whenever you cast a spell, you may pay {1}. If you do, copy that spell and you may choose new targets for the copy.";
    const p = base({ instruction: "Whenever you cast a spell, you may pay {1}. If you do, copy that spell and you may choose new targets for the copy." });
    expect(codes(p, { oracleOf: () => oracle })).toContain("oracle_text_as_prompt");
    expect(codes(base({ instruction: "Pay {1} to copy the spell?" }), { oracleOf: () => oracle })).not.toContain("oracle_text_as_prompt");
  });
  it("a very long instruction is info", () => {
    expect(checkPrompt(base({ instruction: "x ".repeat(250) })).find((f) => f.code === "long_instruction")?.severity).toBe("info");
  });
  it("a title that names the card while the decision has no source card is a warning", () => {
    expect(codes(base({ sourceMissing: true }))).toContain("source_card_missing");
  });
});

describe("sloppy generated wording (real findings of the Aminatou deck)", () => {
  it("'exile target?' lost its noun", () => {
    expect(codes(base({ title: "Return to Dust: optional", instruction: "Do you want to exile target?" }))).toContain("dangling_target");
    expect(codes(base({ instruction: "Do you want to exile target artifact?" }))).not.toContain("dangling_target");
  });
  it("'a enchantment' is a grammar slip", () => {
    expect(codes(base({ instruction: "Do you want to search your library for a enchantment, put it onto the library, then shuffle?" }))).toContain("grammar_a_an");
    expect(codes(base({ instruction: "Search your library for an enchantment or a creature?" }))).not.toContain("grammar_a_an");
  });
  it("'apply this replacement' does not say what it does; a yes / no about 'target ...' shows no target", () => {
    expect(codes(base({ instruction: "Do you want to apply this replacement?" }))).toContain("vague_replacement");
    expect(codes(base({ instruction: "Do you want to return target enchantment card in your graveyard to the battlefield?" }))).toContain("yes_no_target_not_shown");
    expect(codes(base({ instruction: "Do you want to return target enchantment card in your graveyard to the battlefield?", subjects: [{ name: "X", zone: "graveyard", owner: "Alex" }] }))).not.toContain("yes_no_target_not_shown");
  });
  it("a doubled full stop is info and is also found in the controller's own messages", () => {
    const msg = base({ surface: "message", kind: "message_rules", card: "(message)", title: "Can't do that: the tax is {2}. Tap sources, then declare again..", instruction: "", layout: undefined });
    expect(checkPrompt(msg).find((f) => f.code === "double_period")?.severity).toBe("info");
    expect(codes({ ...msg, title: "Can't do that: wait..." })).not.toContain("double_period");
  });
});

describe("the book", () => {
  const at = { unit: "g01", seed: 1, turn: 2 };
  it("dedupes by (card, kind, title, instruction), counts and keeps the first sighting", () => {
    const b = new PromptBook();
    const first = b.add(base(), at);
    const again = b.add(base({ options: [{ id: "q", label: "Other", hasCard: false }] }), { unit: "g02", seed: 9, turn: 5 });
    b.add(base({ title: "Different" }), at);
    expect(first.isNew).toBe(true);
    expect(again.isNew).toBe(false);
    expect(b.list()).toHaveLength(2);
    const r = b.records.get(keyOf(base()))!;
    expect(r.count).toBe(2);
    expect(r.first).toEqual(at);
    expect(r.moreLabels).toEqual(["Other"]);
  });
  it("runs the checks once, on the first sighting, and groups by card with the worst first", () => {
    const b = new PromptBook();
    b.add(base({ card: "Zed", instruction: "ok question to answer please?" }), at);
    b.add(base({ card: "Alpha", instruction: "Pick #5" }), at);
    expect(b.byCard().map((c) => c.card)).toEqual(["Alpha", "Zed"]);
    expect(b.records.get(keyOf(base({ card: "Alpha", instruction: "Pick #5" })))!.findings.some((f) => f.code === "leak_object_id")).toBe(true);
  });
  it("merges books of several games: counts add, earliest seed wins", () => {
    const a = new PromptBook(), c = new PromptBook();
    a.add(base(), { unit: "g02", seed: 5, turn: 1 });
    c.add(base(), { unit: "g01", seed: 3, turn: 7 });
    c.add(base(), { unit: "g01", seed: 3, turn: 8 });
    a.merge(c.list());
    const r = a.list()[0];
    expect(r.count).toBe(3);
    expect(r.first.seed).toBe(3);
  });
});

describe("coverage", () => {
  it("reads what can prompt out of the card JSON", () => {
    expect(promptReasons({ abilities: [{ kind: "spell_effect", steps: [{ kind: "damage_target", targets: [{ filter: {} }] }] }] })).toContain("targets");
    expect(promptReasons({ abilities: [{ kind: "triggered", steps: [{ kind: "scry", amount: 2 }] }] })).toContain("step:scry");
    expect(promptReasons({ abilities: [{ kind: "triggered", steps: [{ kind: "draw_cards", optional: true }] }] })).toContain("optional (may)");
    expect(promptReasons({ abilities: [{ kind: "static" }, { kind: "mana" }] })).toEqual([]);
  });
  it("sorts cards by how far the human got with them", () => {
    const rows = coverageRows({
      reasonsOf: () => ["targets"], decks: [{ deck: "D", cards: ["A", "B", "C", "E"] }], humanDecks: new Set(["D"]),
      prompted: new Set(["A"]), used: new Set(["B"]), seen: new Set(["B", "C"])
    });
    expect(Object.fromEntries(rows.map((r) => [r.card, r.status]))).toEqual({ A: "prompted", B: "used_silent", C: "seen_unused", E: "never_seen" });
  });
});
