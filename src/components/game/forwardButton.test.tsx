// The kernel table's one forward control: "Pass priority" only with a non-empty stack; with an empty stack a button naming where it leads (User report: passing
// priority on an empty stack by mistake changed the phase, and from main 2 it ended the turn).
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StackDock } from "../ThreeGameTable";
import { ForwardStepButton } from "./ForwardStepButton";
import { forwardButton, passHintFor, shouldSpacePass } from "./forwardButton";
import { buildIndicatorView } from "./turnIndicatorView";
import { priorityShortcut } from "@/lib/yieldShortcuts";

const own = (phase: string, stackLen = 0) => forwardButton({ stackLen, phase, activeSeatId: "me", viewerSeatId: "me" });

describe("forwardButton label + mode", () => {
  it("non-empty stack: Pass priority (Space), whoever's turn and whatever the step", () => {
    expect(own("precombat_main", 1)).toMatchObject({ mode: "pass", label: "Pass priority (Space)" });
    expect(forwardButton({ stackLen: 2, phase: "upkeep", activeSeatId: "opp", viewerSeatId: "me" }).mode).toBe("pass");
  });
  it("empty stack on my turn names the destination; from main 2 on it says End turn", () => {
    expect(own("precombat_main")).toMatchObject({ mode: "step", label: "Go to combat" });
    expect(own("main")).toMatchObject({ mode: "step", label: "Go to combat" });
    expect(own("draw").label).toBe("Go to main phase");
    expect(own("end_of_combat").label).toBe("Go to second main");
    for (const p of ["postcombat_main", "end_step", "cleanup"]) expect(own(p)).toMatchObject({ mode: "endTurn", label: "End turn" });
  });
  it("legacy phase strings give the same answers as kernel ids", () => {
    expect(own("postcombat main phase")).toEqual(own("postcombat_main"));
    expect(own("precombat main phase")).toEqual(own("precombat_main"));
  });
  it("on an opponent's turn with an empty stack: Let <step> pass", () => {
    expect(forwardButton({ stackLen: 0, phase: "upkeep", activeSeatId: "opp", viewerSeatId: "me" })).toMatchObject({ mode: "letPass", label: "Let upkeep pass" });
    expect(forwardButton({ stackLen: 0, phase: "declare_blockers", activeSeatId: "opp", viewerSeatId: "me" }).label).toBe("Let declare blockers pass");
  });
  it("friend parity: the label depends only on snapshot facts (stack length, step, active seat, viewer)", () => {
    const host = forwardButton({ stackLen: 0, phase: "precombat_main", activeSeatId: "p2", viewerSeatId: "p2" });
    const guest = forwardButton({ stackLen: 0, phase: "precombat_main", activeSeatId: "p2", viewerSeatId: "p2" });
    expect(guest).toEqual(host);
  });
});

describe("Space key gating", () => {
  it("passes only with a non-empty stack in kernel mode; empty stack gives a hint, or advances when opted in", () => {
    expect(shouldSpacePass({ kernel: true, stackLen: 1, holdsPriority: true })).toBe("pass");
    expect(shouldSpacePass({ kernel: true, stackLen: 0, holdsPriority: true })).toBe("hint");
    expect(shouldSpacePass({ kernel: true, stackLen: 0, holdsPriority: true, spaceAdvances: true })).toBe("advance");
    expect(shouldSpacePass({ kernel: true, stackLen: 1, holdsPriority: false })).toBe("none");
  });
  it("the legacy table keeps Space = pass", () => {
    expect(shouldSpacePass({ kernel: false, stackLen: 0, holdsPriority: true })).toBe("pass");
  });
  it("Shift+Space (yield) is unchanged", () => {
    const ev = { key: " ", shiftKey: true, ctrlKey: false, metaKey: false, altKey: false };
    expect(priorityShortcut(ev, { active: true, canPass: true, promptOpen: false })).toBe("yield");
  });
});

describe("hint texts", () => {
  it("stack: Space / Pass priority to let it resolve; empty: use the forward button", () => {
    expect(passHintFor(2, "x")).toBe("Press Space or click Pass priority to let it resolve.");
    expect(passHintFor(0, "Go to combat")).toBe('Use "Go to combat" when you are done.');
  });
  it("the Your priority box carries it", () => {
    const base = { seats: [{ id: "me", name: "Me" }], humanSeatId: "me", activeSeatId: "me", prioritySeatId: "me", phase: "precombat_main", turnNumber: 1, explainLine: "Your own turn", forwardLabel: "Go to combat" };
    expect(buildIndicatorView({ ...base, stackSize: 0 }).passHint).toBe('Use "Go to combat" when you are done.');
    expect(buildIndicatorView({ ...base, stackSize: 1, forwardLabel: "Pass priority (Space)" }).passHint).toBe("Press Space or click Pass priority to let it resolve.");
  });
});

// The stack dock only renders while something is on the stack (it returns null for an empty stack), so the empty-stack forward button lives in the left panel.
describe("left panel forward button markup", () => {
  const html = (phase: string, stackLen: number) => renderToStaticMarkup(<ForwardStepButton forward={own(phase, stackLen)} disabled={false} passTitle="t" />);
  it("empty stack on main 1: Go to combat, no Pass priority button", () => {
    const h = html("precombat_main", 0);
    expect(h).toContain("Go to combat");
    expect(h).not.toContain("Pass priority");
  });
  it("empty stack on main 2: End turn, flagged as turn-ending", () => {
    const h = html("postcombat_main", 0);
    expect(h).toContain(">End turn<");
    expect(h).toContain("is-end-turn");
  });
  it("opponent's turn: Let <step> pass", () => {
    expect(renderToStaticMarkup(<ForwardStepButton forward={forwardButton({ stackLen: 0, phase: "end_step", activeSeatId: "o", viewerSeatId: "me" })} disabled={false} passTitle="t" />)).toContain("Let end step pass");
  });
  it("legacy (no forward) keeps Pass to next step", () => {
    expect(renderToStaticMarkup(<ForwardStepButton disabled={false} passTitle="t" />)).toContain("Pass to next step");
  });
});

describe("dock footer markup", () => {
  const item = { id: "s1", type: "spell", cardName: "Opt", controllerId: "me", cardId: "c1" } as never;
  const base = { items: [item], feed: [], events: [], seats: [], requiredPasses: [], passedSeatIds: [], humanSeatId: "me", humanHasPriority: true, prompts: {}, live: true, canRespondSelected: false, passLabel: "Pass priority (Space)" };
  it("non-empty stack: Pass priority (Space)", () => {
    const h = renderToStaticMarkup(<StackDock {...base} forward={own("precombat_main", 1)} />);
    expect(h).toContain("Pass priority (Space)");
    expect(h).not.toContain("Go to combat");
  });
  it("legacy dock (no forward prop) is unchanged", () => {
    expect(renderToStaticMarkup(<StackDock {...base} passLabel={undefined} />)).toContain("Pass Priority");
  });
});
