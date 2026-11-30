// Prompt audit: read what the table SHOWS the human right now, through the same controller entry points the UI reads (table().decision, boardPick(), declaration(),
// combatProps(), priorityExplain(), commanderCast(), manaChoice(), handHints()), and put each distinct text in the book. No engine rules here, no answering.
import type { KernelGameController } from "@/components/game/kernelController";
import { classifyDecision, confirmLabel, numberHint, selectionHint } from "@/components/game/kernelDecisionView";
import { awayTitle, emptyPlacement, keepRestLabel, previewLine, putAwayLabel, putTopLabel, slotLabel, stackTitle } from "@/components/game/kernelPlacement";
import type { DecisionView } from "@/kernel/integration/tableState";
import type { PromptBook } from "./book";
import { shapeOfDecision, type PromptShape } from "./model";

export interface Renderer { (d: DecisionView): string | undefined }
export interface RecorderOptions { unit: string; seed: number; render?: Renderer; /** is this string a card name (to read the card out of a "Card: question" title when the decision names no source) */ isCardName?: (s: string) => boolean; /** keep the real markup of a prompt when this says so (a few representatives) */ keepHtml?: (shape: PromptShape) => boolean }

/** "Cast Sol Ring" -> "Sol Ring" */
export function cardOfPayment(what: string): string {
  const m = /^(?:Cast|Activate|Pay for|Play|Unlock|Turn|Pay|Attack tax|Block tax)\s+(.+?)(?:\s*\(.*)?$/i.exec(what.trim());
  return (m?.[1] ?? what).replace(/'s (?:ability|abilities)$/i, "").trim() || "(payment)";
}
const norm = (s: string): string => s.replace(/#\d+/g, "#").replace(/\d+/g, "N");

export class Recorder {
  private lastVer = -1;
  /** run-level problems the audit itself noticed (a prompt that cannot be answered, the engine degrading) */
  readonly issues: Array<{ card: string; message: string; seed: number; turn: number; unit: string }> = [];
  /** cards the human had a prompt for (source card), for the coverage section */
  readonly promptedCards = new Set<string>();
  constructor(readonly book: PromptBook, readonly o: RecorderOptions) {}

  private add(shape: PromptShape, turn: number, extra?: { html?: string; key?: string }): void {
    const { record, isNew } = this.book.add(shape, { unit: this.o.unit, seed: this.o.seed, turn }, { ...(extra?.html !== undefined ? { html: extra.html } : {}), keepHtml: !!this.o.keepHtml?.(shape), ...(extra?.key ? { key: extra.key } : {}) });
    void isNew; void record;
    if (shape.card !== "(none)") this.promptedCards.add(shape.card);
  }

  /** everything the table shows the human in the current state (cheap when the game version did not change) */
  observe(c: KernelGameController): void {
    const ks = c.ks;
    if (ks.version === this.lastVer) return;
    this.lastVer = ks.version;
    const turn = ks.state.turn.number;
    const tb = c.table();
    const d = tb.decision;
    if (d) this.decision(c, d, turn);
    else this.surfaces(c, turn);
  }

  private notesSeen = new Set<string>();
  /** the controller's own messages to the player ("Can't do that: ...", "That choice was refused: ...", "The kernel game is waiting: ...", toasts): shown on screen, so reviewed here too. Returns the newest one. */
  observeNotes(c: KernelGameController): string | undefined {
    const evs = c.table().session.events as unknown as Array<{ id: string; message: string; detail?: string }>;
    let newest: string | undefined;
    for (const e of evs) {
      if (!String(e.id).startsWith("kernel-note-")) continue;
      newest ??= e.message;
      if (this.notesSeen.has(e.id)) continue;
      this.notesSeen.add(e.id);
      this.add({ surface: "message", kind: `message_${(e.detail ?? "note").toLowerCase()}`, card: "(message)", title: e.message, instruction: "", options: [], optionCount: 0, subjects: [], buttons: [], extra: {} }, c.ks.state.turn.number, { key: norm(e.message) });
    }
    return newest;
  }

  private decision(c: KernelGameController, d: DecisionView, turn: number): void {
    const cls = classifyDecision(d);
    const shape = shapeOfDecision(d, { layout: cls.layout, label: cls.label, board: cls.board });
    if (shape.card === "(none)") { const pre = /^(.+?): /.exec(d.title)?.[1]; if (pre && this.o.isCardName?.(pre)) { shape.card = pre; if (!d.sourceCard) shape.sourceMissing = true; } }
    const nameOf = (id: string): string => d.options.find((o) => o.id === id)?.label ?? id;
    const ex = shape.extra;
    if (cls.layout === "place") {
      const empty = emptyPlacement();
      ex["placement: keep-rest button"] = keepRestLabel(d);
      ex["placement: stack title"] = stackTitle(d);
      ex["placement: away title"] = awayTitle(d);
      ex["placement: put-on-top button"] = putTopLabel(d, empty);
      ex["placement: put-away button"] = putAwayLabel(d) ?? "(none)";
      ex["placement: slots"] = [0, 1, 2].map((i) => slotLabel(d, i)).join(" | ");
      ex["placement: preview"] = previewLine(d, empty, nameOf);
      shape.buttons.push(keepRestLabel(d), putTopLabel(d, empty), ...(putAwayLabel(d) ? [putAwayLabel(d)!] : []), "Reset", "Undo", "Confirm");
    } else if (cls.layout === "pick") {
      ex["selection hint"] = selectionHint(d, []);
      ex["confirm button"] = confirmLabel(d, []);
    } else if (cls.layout === "number") ex["number hint"] = numberHint(d);
    const pick = cls.board ? c.boardPick() : undefined;
    if (pick) {
      ex["board banner title"] = pick.title;
      ex["board banner instruction"] = pick.instruction;
      ex["board banner hint"] = pick.summary;
      ex["board confirm button"] = pick.confirmLabel;
      shape.boardCancel = !!pick.onCancel;
    }
    let html: string | undefined;
    try { html = this.o.render?.(d); } catch (e) { this.issues.push({ card: shape.card, message: `the dialog failed to render: ${String(e).slice(0, 160)}`, seed: this.o.seed, turn, unit: this.o.unit }); }
    this.add(shape, turn, { ...(html !== undefined ? { html } : {}) });
  }

  /** the table screens that are not a dialog: payment banner, attack / block declaration, priority window, commander, mana choice, hand hints */
  private surfaces(c: KernelGameController, turn: number): void {
    const blank = (s: Partial<PromptShape> & Pick<PromptShape, "surface" | "kind" | "card" | "title" | "instruction">): PromptShape => ({ options: [], optionCount: 0, subjects: [], buttons: [], extra: {}, ...s });
    // payment banner
    const pay = c.paymentPick();
    if (pay) {
      const pend = c.ks.state.pending;
      const what = pend?.pay?.what ?? pay.title;
      const tax = !pend?.pay;
      this.add(blank({ surface: tax ? "attack_tax" : "payment", kind: tax ? "declaration_tax" : "pay_mana", card: tax ? "(combat)" : cardOfPayment(what), title: pay.title, instruction: pay.instruction, buttons: [pay.confirmLabel, ...(pay.onCancel ? ["Cancel"] : [])], extra: { "banner summary": pay.summary, "confirm button": pay.confirmLabel }, cancellable: !!pay.onCancel, boardCancel: !!pay.onCancel }), turn, { key: norm(`${what}|${pay.title}|${pay.instruction}`) });
    }
    // attack / block declarations
    const decl = c.declaration();
    if (decl?.kind === "attackers") {
      for (const a of decl.attackers) {
        const labels = a.defenders.map((x) => `Attack ${x.label}`);
        this.add(blank({ surface: "attack", kind: "attack_target", card: a.name, title: `Attack with ${a.name}`, instruction: a.mustAttack ? "must attack if able" : "", options: a.defenders.map((x) => ({ id: x.id, label: x.label, hasCard: false })), optionCount: a.defenders.length, buttons: [...labels, "Do not attack", "Continue (declare)"], extra: { "attack target buttons": labels.join(" | "), "must attack": a.mustAttack ? "yes" : "no" } }), turn);
      }
    } else if (decl?.kind === "blockers") {
      const bc = c.combatProps().blockChoice as { attackerName: string; defenderName: string; attackingCard: { name: string }; blockers: Array<{ name: string }> } | undefined;
      if (bc) this.add(blank({ surface: "block", kind: "block_choice", card: bc.attackingCard.name, title: `Block ${bc.attackingCard.name}?`, instruction: `${bc.attackerName} attacks ${bc.defenderName}`, options: bc.blockers.map((b) => ({ id: b.name, label: b.name, hasCard: true })), optionCount: bc.blockers.length, buttons: ["Confirm blockers", "Do not block"], extra: { "attacker (player)": bc.attackerName, "defender (player)": bc.defenderName } }), turn);
    }
    // priority window: why am I stopped
    const px = c.priorityExplain();
    if (px) this.add(blank({ surface: "priority", kind: `priority_${px.reason}`, card: "(priority window)", title: px.headline, instruction: px.responses.length ? `You can respond with: ${px.responses.join(", ")}${px.more ? ` (+${px.more} more)` : ""}` : "Nothing to respond with", extra: { responses: px.responses.join(" | ") } }), turn, { key: norm(`${px.reason}|${px.headline}`) });
    // commander
    const cmd = c.commanderCast();
    if (!cmd.castable && cmd.reason) this.add(blank({ surface: "commander", kind: "commander_cast", card: "(commander)", title: "Commander cannot be cast", instruction: cmd.reason }), turn, { key: norm(`commander|${cmd.reason}`) });
    // "which mana?" chooser
    const mc = c.manaChoice();
    if (mc) this.add(blank({ surface: "mana_choice", kind: "mana_choice", card: mc.cardName, title: "Which mana?", instruction: "", options: (mc.choices as unknown as string[]).map((k) => ({ id: k, label: mc.hints[k] ? `${k} (${mc.hints[k]})` : k, hasCard: false })), optionCount: mc.choices.length, extra: { hints: Object.values(mc.hints).join(" | ") } }), turn);
    // why a hand card is not castable (tooltip)
    const hints = c.handHints();
    const hand = c.table().session.seats.find((x) => x.id === c.human)?.board.hand ?? [];
    for (const [id, reason] of Object.entries(hints.reasons)) {
      const name = hand.find((x) => x.id === id)?.name;
      if (name) this.add(blank({ surface: "hand_hint", kind: "hand_hint", card: "(hand tooltip)", title: "Not castable", instruction: reason }), turn);
    }
  }
}
