// Prompt audit: what a human is SHOWN when the kernel asks them something, as plain JSON (so a child process can hand it to the parent), plus the findings about it.
// Pure types and the "shape" extractors; no engine, no React, no fs.
import type { DecisionView } from "../integration/tableState";

export type Sev = "error" | "warn" | "info";
export const SEV_ORDER: Record<Sev, number> = { error: 0, warn: 1, info: 2 };

export interface PromptFinding { severity: Sev; code: string; why: string }

/** which screen of the table the text came from */
export type Surface = "decision" | "message" | "payment" | "attack_tax" | "attack" | "block" | "priority" | "mana_choice" | "commander" | "hand_hint";

export interface OptionShape {
  id: string;
  label: string;
  /** the option shows a card (tile with art / text) */
  hasCard: boolean;
  /** zone / owner of that card, when it has one (to tell two identically named cards apart) */
  zone?: string;
  seat?: boolean;
  /** extra text the option carries (ordering entries: the ability's text) */
  text?: string;
}
export interface SubjectShape { name: string; zone: string; owner: string }

/** everything the audit keeps about one prompt as shown */
export interface PromptShape {
  surface: Surface;
  /** decision kind (choose_targets, choose_yes_no, ...) or the surface's own name (payment, attackers, blockers, ...) */
  kind: string;
  /** the card the prompt comes from ("(none)" when the prompt does not say) */
  card: string;
  ability?: string;
  title: string;
  instruction: string;
  /** the dialog layout (classifyDecision) and whether the options can be clicked on the board */
  layout?: string;
  layoutLabel?: string;
  board?: boolean;
  options: OptionShape[];
  optionCount: number;
  subjects: SubjectShape[];
  min?: number;
  max?: number;
  repeatable?: boolean;
  numeric?: boolean;
  cancellable?: boolean;
  yesLabel?: string;
  noLabel?: string;
  /** the buttons the dialog shows, as the UI would label them */
  buttons: string[];
  /** every other piece of text the screen shows, by name (placement button labels, payment summary, attack / block hint, ...) */
  extra: Record<string, string>;
  /** the dialog shows a card as its header (source card with art) */
  hasSourceCard?: boolean;
  /** the title names the card ("Ponder: order the cards") but the decision carries no source card: the dialog shows no card header / art */
  sourceMissing?: boolean;
  /** a board pick offers Cancel */
  boardCancel?: boolean;
}

export interface PromptRecord extends PromptShape {
  /** dedupe key: card | kind | title | instruction */
  key: string;
  count: number;
  /** where it was first shown: "g03-s1002" or "scenario Foo (hand)" */
  first: { unit: string; seed: number; turn: number };
  findings: PromptFinding[];
  /** the real React dialog markup (renderToStaticMarkup), kept for a few representative prompts only */
  html?: string;
  /** distinct option labels seen over all occurrences (capped), so the gallery shows variety */
  moreLabels?: string[];
}

export const MAX_OPTION_SHAPES = 40;

/** the DecisionView -> PromptShape extraction (pure) */
export function shapeOfDecision(d: DecisionView, layout: { layout: string; label: string; board: boolean }): PromptShape {
  const opts: OptionShape[] = d.options.slice(0, MAX_OPTION_SHAPES).map((o) => ({
    id: o.id, label: o.label, hasCard: !!o.card,
    ...(o.card ? { zone: String((o.card as { zone?: string }).zone ?? "") } : {}),
    ...(o.seatId ? { seat: true } : {}),
    ...(o.text ? { text: o.text } : {})
  }));
  const pay = d.kind === "pay_unless";
  const buttons: string[] = [];
  if (layout.layout === "yes_no") buttons.push(d.noLabel ?? (pay ? "Don't pay" : "No"), d.yesLabel ?? (pay ? "Pay" : "Yes"));
  else if (layout.layout === "pick") buttons.push(d.min === 0 ? "None / Confirm" : "Confirm");
  else if (layout.layout === "number" || layout.layout === "order" || layout.layout === "split") buttons.push("Confirm");
  if (d.cancellable && layout.layout !== "place") buttons.unshift("Cancel");
  return {
    surface: "decision", kind: d.kind, card: d.source?.card ?? "(none)", ...(d.source?.ability ? { ability: d.source.ability } : {}),
    title: d.title, instruction: d.instruction, layout: layout.layout, layoutLabel: layout.label, board: layout.board,
    options: opts, optionCount: d.options.length,
    subjects: (d.subjects ?? []).map((s) => ({ name: s.card.name, zone: s.zone, owner: s.ownerName })),
    min: d.min, max: d.max, ...(d.repeatable ? { repeatable: true } : {}), ...(d.numeric ? { numeric: true } : {}), cancellable: d.cancellable,
    ...(d.yesLabel ? { yesLabel: d.yesLabel } : {}), ...(d.noLabel ? { noLabel: d.noLabel } : {}),
    buttons, extra: {}, ...(d.sourceCard ? { hasSourceCard: true } : {})
  };
}

export const keyOf = (p: Pick<PromptShape, "card" | "kind" | "title" | "instruction">): string => [p.card, p.kind, p.title, p.instruction].join("␟");

/** "g03-s1002 T4" for the digest */
export const whereOf = (r: PromptRecord): string => `${r.first.unit} (seed ${r.first.seed}, turn ${r.first.turn})`;
