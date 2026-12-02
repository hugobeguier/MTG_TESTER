"use client";
// The left-panel forward button of the kernel table: with an empty stack it names where it leads ("Go to combat", "End turn", "Let upkeep pass"); with something on
// the stack it keeps the old "Pass to next step" (pass once and stop at the next window). Turn-ending uses a distinct colour. Labels come from forwardButton.ts.
import type { ForwardButton } from "./forwardButton";

export function ForwardStepButton(props: { forward?: ForwardButton; disabled: boolean; passTitle: string; onStep?: () => void; onEndTurn?: () => void }) {
  const f = props.forward;
  const endsTurn = f?.mode === "endTurn";
  return (
    <button
      type="button"
      data-testid="forward-step"
      data-mode={f?.mode ?? "pass"}
      className={`forward-step${endsTurn ? " is-end-turn" : ""}`}
      title={f && f.mode !== "pass" ? f.title : props.passTitle}
      disabled={props.disabled}
      style={endsTurn ? { background: "#9c3b2e", borderColor: "#d96d5f", color: "#fff", fontWeight: 700 } : { fontWeight: 700 }}
      onClick={endsTurn ? props.onEndTurn : props.onStep}
    >
      {f && f.mode !== "pass" ? f.label : "Pass to next step"}
    </button>
  );
}
