import { describe, expect, it } from "vitest";
import { promptForOptionalAbility } from "./prompts";

describe("optional modal trigger yes/no question", () => {
  it("asks about choosing the modes, without the whole modal text or a dangling 'target'", () => {
    const text = "At the beginning of combat on your turn, you may choose two. Each mode must target a different player.\n• Target player creates a 2/1 Inkling.\n• Target player draws a card.";
    const p = promptForOptionalAbility("Shadrix Silverquill", text);
    expect(p.instruction).toBe("Do you want to choose two modes? (each mode picks a different player)");
    expect(p.instruction).not.toMatch(/\btarget\b/i);
  });
  it("plain 'you may choose one or more' without distinct wording", () => {
    const p = promptForOptionalAbility("X", "When X enters, you may choose one or more.\n• Draw a card.\n• Gain 1 life.");
    expect(p.instruction).toBe("Do you want to choose one or more of the modes?");
  });
  it("non-modal optional text is unchanged", () => {
    expect(promptForOptionalAbility("X", "you may exile this enchantment. If you do, return it.").instruction).toBe("Do you want to exile this enchantment? If you do, return it.");
  });
});
