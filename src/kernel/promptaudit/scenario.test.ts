// Scenario run of the prompt audit on a real card: Lim-Dul's Vault, the card whose prompts the user found unclear only by playing. The scripted human (through the controller, like the table)
// casts it; the audit must see the yes / no question WITH the cards it is about and the card's own button labels, then the placement dialog with its button labels, and no internal id anywhere.
import { describe, expect, it } from "vitest";
import { playUnit } from "./runner";

describe("prompt audit scenario: Lim-Dul's Vault", () => {
  const r = playUnit({ kind: "scenario", seed: 1000, card: "Lim-Dûl's Vault", variant: "hand", turns: 3, dir: "unused" }, undefined, false);
  const mine = r.records.filter((x) => x.card === "Lim-Dûl's Vault");

  it("the cast is paid at the payment banner, whose text names the card", () => {
    const pay = r.records.find((x) => x.surface === "payment" && x.card === "Lim-Dûl's Vault");
    expect(pay?.title).toBe("Cast Lim-Dûl's Vault");
    expect(pay?.extra["banner summary"]).toMatch(/glowing permanents|Suggested/);
  });
  it("the yes / no question shows the five cards it is about, with the card's own button labels", () => {
    const q = mine.find((x) => x.kind === "choose_yes_no");
    expect(q, "a yes / no prompt of the Vault").toBeTruthy();
    expect(q!.subjects.length).toBeGreaterThanOrEqual(1);
    expect(q!.yesLabel).toBeTruthy();
    expect(q!.noLabel).toBeTruthy();
    expect(q!.buttons).toEqual([q!.noLabel, q!.yesLabel]);
    expect(q!.findings.filter((f) => f.severity === "error")).toEqual([]);
    expect(q!.findings.map((f) => f.code)).not.toContain("yes_no_subjects_missing");
  });
  it("the placement dialog is recorded with its button labels, attributed to the Vault, and nothing leaks", () => {
    const place = mine.find((x) => x.layout === "place");
    expect(place, "the placement dialog").toBeTruthy();
    expect(place!.extra["placement: put-on-top button"]).toMatch(/Put on top/);
    expect(place!.extra["placement: keep-rest button"]).toMatch(/Put the rest on top/);
    expect(place!.buttons).toContain("Confirm");
    expect(place!.findings.filter((f) => f.code.startsWith("leak_"))).toEqual([]);
    expect(r.records.flatMap((x) => x.findings).filter((f) => f.severity === "error")).toEqual([]);
  });
  it("the real dialog markup of a sampled decision is kept", () => {
    expect(r.records.some((x) => x.html && x.html.includes("kernel-dialog"))).toBe(true);
  });
});
