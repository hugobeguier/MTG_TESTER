import { describe, expect, it } from "vitest";
import { displayedChoice, initialDisplayOrder, moveDisplayed, ordinal, orderHint, reversedForDisplay, slotLabel } from "./orderListModel";

const opt = (id: string, group?: string) => ({ id, label: id, ...(group ? { group } : {}) });
const trig = (ids: string[]) => ({ kind: "order_triggers", max: ids.length, options: ids.map((i) => opt(i)) }) as never;

describe("trigger order list is displayed in resolution order", () => {
  it("default display is the engine default reversed; confirming unchanged gives back the engine default", () => {
    const d = trig(["a", "b", "c"]);
    expect(initialDisplayOrder(d)).toEqual(["c", "b", "a"]);
    expect(displayedChoice(d, initialDisplayOrder(d))).toEqual({ ids: ["a", "b", "c"] });
  });
  it("top of the displayed list = last id of the engine answer (resolves first)", () => {
    const d = trig(["a", "b", "c"]);
    expect(displayedChoice(d, ["b", "a", "c"])).toEqual({ ids: ["c", "a", "b"] }); // b resolves first = placed last
  });
  it("Up / Down / drag on the displayed list produce the matching answer", () => {
    const d = trig(["a", "b", "c"]);
    let list = initialDisplayOrder(d); // c b a
    list = moveDisplayed(list, 2, 0); // Up twice on a: a c b
    expect(displayedChoice(d, list)).toEqual({ ids: ["b", "c", "a"] });
    list = moveDisplayed(list, 0, 1); // Down on a: c a b
    expect(displayedChoice(d, list)).toEqual({ ids: ["b", "a", "c"] });
  });
  it("merged identical rows keep every id", () => {
    const d = { kind: "order_triggers", max: 3, options: [opt("q1", "g"), opt("q2"), opt("q3", "g")] } as never;
    expect(initialDisplayOrder(d)).toEqual(["q2", "q1"]);
    expect(displayedChoice(d, ["q1", "q2"])).toEqual({ ids: ["q2", "q1", "q3"] });
  });
  it("order_replacements is not reversed (the top one applies first)", () => {
    const d = { kind: "order_replacements", max: 1, options: [opt("x"), opt("y")] } as never;
    expect(reversedForDisplay(d)).toBe(false);
    expect(initialDisplayOrder(d)).toEqual(["x", "y"]);
    expect(displayedChoice(d, ["y", "x"])).toEqual({ ids: ["y"] });
    expect(slotLabel(d, 0, 2)).toBe("Applies first");
  });
  it("labels", () => {
    const d = { kind: "order_triggers", max: 4 } as never;
    expect([0, 1, 2, 3].map((i) => slotLabel(d, i, 4))).toEqual(["Resolves 1st", "Resolves 2nd", "Resolves 3rd", "Resolves last"]);
    expect(ordinal(11)).toBe("11th");
    expect(orderHint(d)).toContain("Top of the list resolves first");
  });
});
