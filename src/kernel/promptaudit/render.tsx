// Prompt audit: the REAL dialog markup of a decision (KernelDecisionDialog, which includes the placement body) through react-dom/server, no DOM needed.
// Kept in its own file so the pure audit modules stay importable without React.
import { renderToStaticMarkup } from "react-dom/server";
import { KernelDecisionDialog } from "../../components/KernelDecisionDialog";
import { classifyDecision } from "../../components/game/kernelDecisionView";
import type { DecisionView } from "../integration/tableState";

export function renderDecisionHtml(d: DecisionView): string {
  return renderToStaticMarkup(<KernelDecisionDialog decision={d} onAnswer={() => undefined} onBoard={classifyDecision(d).board ? () => undefined : undefined} />);
}
