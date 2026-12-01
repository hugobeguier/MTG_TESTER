// Prompt audit: the scripted HUMAN. It plays seat `c.human` only through the controller's own entry points (the ones the table's clicks call): doOption (cast / activate / land),
// boardPick toggles + confirm, answer() for dialogs, declareAttackers / blockers, the payment banner's Auto-pay, advanceTurn / passPriority. It is not meant to play well; it is meant
// to EXERCISE prompts: cast and activate whatever it can, attack and block, say yes to "may" questions about half the time, choose modes, pick small valid selections.
// Deterministic from its seed. Before every move it lets the Recorder read what the table shows.
import type { KernelGameController } from "@/components/game/kernelController";
import {
  classifyDecision, clampNumber, defaultDamageSplit, entriesChoice, orderEntries, pickChoice, splitChoice, splitModel, toggleSelection
} from "@/components/game/kernelDecisionView";
import { canSendAway, keepAllAnswer, placementChoice, sendAway, emptyPlacement } from "@/components/game/kernelPlacement";
import { timeoutChoice } from "@/lib/multiplayer/decisionTimer";
import type { Choice } from "@/kernel/engine/types";
import type { LegalAction } from "@/kernel/engine/legal";
import type { DecisionView } from "@/kernel/integration/tableState";
import { mulberry32 } from "../soak/pods";
import type { Recorder } from "./capture";

export interface PolicyOptions {
  seed: number;
  /** scenario mode: actions on this card come first, and its prompts are what the run is for */
  focus?: string;
  /** human actions per turn before it just passes (default 10) */
  turnBudget?: number;
}

export type ActResult = "acted" | "waiting" | "stuck";

export class HumanPlayer {
  private rng: () => number;
  private turn = -1;
  private spent = 0;
  private banned = new Set<string>();
  private done = new Map<string, number>();
  private lastVer = -1;
  private samePos = 0;
  /** decisions the human was shown, by kind: the scenario run stops when the focus card has prompted enough */
  /** cards the human cast / activated / played (by name) */
  readonly used = new Set<string>();
  readonly answered: Array<{ kind: string; card: string; layout: string }> = [];
  constructor(private readonly c: KernelGameController, private readonly rec: Recorder, private readonly o: PolicyOptions) { this.rng = mulberry32(o.seed * 7919 + 17); }

  private budget(): number { return this.o.turnBudget ?? 10; }
  private chance(p: number): boolean { return this.rng() < p; }
  private pickOne<T>(xs: readonly T[]): T { return xs[Math.floor(this.rng() * xs.length)]; }

  /** one move for the human; "waiting" = it is not the human's move (or nothing to do), "stuck" = the position did not change after several tries */
  act(): ActResult {
    const c = this.c, ks = c.ks, s = ks.state;
    if (s.gameOver) return "waiting";
    if (s.turn.number !== this.turn) { this.turn = s.turn.number; this.spent = 0; this.banned.clear(); this.done.clear(); }
    if (ks.actor !== c.human) return "waiting";
    this.rec.observe(c);
    if (ks.version === this.lastVer) this.samePos++; else { this.samePos = 0; this.lastVer = ks.version; }
    if (this.samePos >= 6) return "stuck";
    const fallback = this.samePos >= 2; // the last tries did not move the game: take the plain way out
    if (s.pending) return this.pending(fallback);
    if (c.declaration()) return c.paying() ? this.pay(fallback) : this.declare(fallback); // a refused declaration with an attack / block tax keeps its banner up
    if (c.manaChoice()) { const k = (c.manaChoice()!.choices as unknown as string[])[0]; c.chooseMana(k); return "acted"; }
    return this.window(fallback);
  }

  // ------------------------------------------------------------------ a pending decision
  private pending(fallback: boolean): ActResult {
    const c = this.c;
    if (c.paying()) return this.pay(fallback);
    const d = c.table().decision;
    if (!d) return "waiting";
    this.answered.push({ kind: d.kind, card: d.source?.card ?? "(none)", layout: classifyDecision(d).layout });
    if (fallback) { if (c.answer(d.id, timeoutChoice(d))) return "acted"; const cp = c.boardPick(); if (cp?.onCancel) { cp.onCancel(); return "acted"; } return "acted"; }
    // sometimes back out of a cancellable question (casting / activating can be cancelled): exercises the Cancel path
    if (d.cancellable && this.chance(0.07)) { c.answer(d.id, { cancel: true }); return "acted"; }
    const cls = classifyDecision(d);
    // board-clickable picks go through the board banner (toggle + confirm) like a click on the table; the list dialog answers directly
    const choice = this.choiceFor(d, cls.layout);
    if (cls.board && choice.ids && this.chance(0.7)) {
      const pick = c.boardPick();
      if (pick) {
        const model = this.optionTargets(d);
        for (const id of choice.ids) { const t = model.get(id); if (t?.card) pick.onToggleCard(t.card); else if (t?.seat) pick.onToggleSeat(t.seat); }
        if (c.boardPick()?.canConfirm || choice.ids.length === 0) { c.boardPick()?.onConfirm(); return "acted"; }
      }
    }
    c.answer(d.id, choice);
    return "acted";
  }

  /** option id -> the table card id / seat id that a board click uses */
  private optionTargets(d: DecisionView): Map<string, { card?: string; seat?: string }> {
    const m = new Map<string, { card?: string; seat?: string }>();
    for (const o of d.options) m.set(o.id, o.seatId ? { seat: o.seatId } : o.card ? { card: o.card.id } : {});
    return m;
  }

  /** a valid answer for the decision, small and varied */
  private choiceFor(d: DecisionView, layout: string): Choice {
    const ids = d.options.map((o) => o.id);
    if (layout === "yes_no") return { yes: this.chance(0.5) };
    if (layout === "number") {
      const hi = Math.min(d.max, d.min + 3);
      return { number: clampNumber(d, d.min + Math.floor(this.rng() * (hi - d.min + 1))) };
    }
    if (layout === "split") {
      const m = splitModel(d);
      if (d.kind === "assign_damage") return splitChoice(m, defaultDamageSplit(m, d.amounts?.lethal ?? {}));
      if (d.kind === "assign_mana") return splitChoice(m, { [m.ids[0]]: m.total ?? 0 });
      const vals: Record<string, number> = {};
      let left = m.min;
      for (const id of m.ids) { const put = Math.min(m.caps[id] ?? 0, left); vals[id] = put; left -= put; }
      return splitChoice(m, vals);
    }
    if (layout === "order") return entriesChoice(d, this.shuffle(orderEntries(d).map((e) => e.key)));
    if (layout === "place") {
      let p = emptyPlacement();
      if (canSendAway(d)) for (const id of ids) if (this.chance(0.4)) p = sendAway(d, p, id);
      return placementChoice(d, keepAllAnswer(d, p));
    }
    // pick N of the options: the smallest valid count, sometimes one more ("up to")
    const want = d.min > 0 ? d.min : this.chance(0.7) ? Math.min(1, d.max) : 0;
    const k = Math.min(d.max, d.min > 0 && this.chance(0.25) ? d.min + 1 : want, d.repeatable ? d.max : ids.length);
    let picked: string[] = [];
    const pool = this.shuffle(ids);
    for (let i = 0; i < 50 && picked.length < k && pool.length; i++) picked = toggleSelection(d, picked, pool[i % pool.length]);
    return pickChoice(picked);
  }

  private shuffle<T>(xs: readonly T[]): T[] { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // ------------------------------------------------------------------ the payment banner
  private pay(fallback: boolean): ActResult {
    const c = this.c;
    let pick = c.boardPick();
    if (!pick) return "waiting";
    if (fallback || this.chance(0.06)) { pick.onCancel?.(); return "acted"; }
    if (/^Tap sources for the tax/.test(pick.summary)) {
      // the attack / block tax banner: like a player, click glowing sources until the pool covers the tax (the first tries tap a couple, later ones more), then "Declare again"
      const want = 2 + 2 * Math.min(this.samePos, 4);
      for (const id of pick.legalCardIds.slice(0, want)) { pick.onToggleCard(id); const mc = c.manaChoice(); if (mc) c.chooseMana((mc.choices as unknown as string[])[0]); pick = c.boardPick() ?? pick; }
      pick.onConfirm(); return "acted";
    }
    if (/^Suggested/.test(pick.summary) && pick.canConfirm) { pick.onConfirm(); return "acted"; }
    if (/^No automatic suggestion/.test(pick.summary)) {
      // tap the glowing sources one by one, like clicking them
      for (const id of pick.legalCardIds) { pick.onToggleCard(id); if (c.manaChoice()) return "acted"; if (!c.paying()) return "acted"; pick = c.boardPick() ?? pick; }
      pick.onCancel?.(); return "acted";
    }
    pick.onConfirm(); // "Auto-pay (suggest)": the suggestion appears first, tapped at the next confirm
    return "acted";
  }

  // ------------------------------------------------------------------ attackers / blockers
  private declare(fallback: boolean): ActResult {
    const c = this.c;
    const d = c.declaration()!;
    if (d.kind === "attackers") {
      if (fallback) { c.noAttack(); return "acted"; }
      const tid = (k: string): string => c.ks.legacyIdOf(k) ?? k;
      for (const a of d.attackers) {
        // look at the attacker's own target list (the chooser the table opens when you click it)
        if (!c.canUntapForMana(tid(a.id))) { const vc = c.findCard(tid(a.id)); if (vc) c.inspectCard(vc); c.combatProps(); }
      }
      c.closeInspect();
      for (const a of d.attackers) if (a.mustAttack || this.chance(0.65)) { const players = a.defenders.filter((x) => !x.id.startsWith("#")); const def = this.chance(0.8) ? this.pickOne(players.length ? players : a.defenders) : this.pickOne(a.defenders); if (def) c.toggleAttacker(a.id, def.id); }
      const ok = c.confirmAttackers();
      if (!ok) c.noAttack();
      return "acted";
    }
    // blockers: the legacy modal asks about one attacker at a time
    if (fallback) { c.passBlocks(); return "acted"; }
    for (let i = 0; i < 12; i++) {
      const decl = c.declaration();
      if (decl?.kind !== "blockers") break;
      this.rec.observe(c);
      const bc = c.combatProps().blockChoice as { blockers: Array<{ id: string }> } | undefined;
      if (!bc) { c.passBlocks(); break; }
      for (const b of bc.blockers) if (this.chance(0.45)) c.toggleBlocker(b.id);
      const sel = (c.combatProps().selectedBlockerIds as string[] | undefined) ?? [];
      if (sel.length) c.confirmCurrentBlock(); else c.passCurrentBlock();
    }
    return "acted";
  }

  // ------------------------------------------------------------------ a priority window
  private window(fallback: boolean): ActResult {
    const c = this.c, s = c.ks.state;
    const own = s.turn.active === c.human;
    const opts = c.options().filter((a) => !this.banned.has(a.id) && (this.done.get(a.id) ?? 0) < 2);
    const left = this.budget() - this.spent;
    if (!fallback && left > 0 && opts.length) {
      const a = this.choose(opts, own);
      if (a) {
        this.spent++;
        this.done.set(a.id, (this.done.get(a.id) ?? 0) + 1);
        const nm = a.objectId ? c0(c, a.objectId) : undefined;
        if (nm) this.used.add(nm);
        const before = c.ks.version;
        const ok = c.doOption(a.id);
        if (!ok && c.ks.version === before) this.banned.add(a.id);
        return "acted";
      }
    }
    // nothing (more) to do: pass. With a stack, a plain pass; otherwise move on one step (the table's Pass / Continue)
    const before = c.ks.version;
    if (s.stack.length || !own) c.passPriority(); else c.advanceTurn();
    if (c.ks.version === before) { c.passPriority(); if (c.ks.version === before) c.endTurn(); }
    return "acted";
  }

  private choose(opts: LegalAction[], own: boolean): LegalAction | undefined {
    const focus = this.o.focus;
    const mine = focus ? opts.filter((a) => (a.objectId ? c0(this.c, a.objectId) === focus : false) || a.label.includes(focus)) : [];
    if (mine.length) return mine.find((a) => a.kind === "castSpell" || a.kind === "playLand") ?? this.pickOne(mine);
    const land = opts.find((a) => a.kind === "playLand");
    if (land && own) return land;
    if (!own && !this.chance(0.5)) return undefined; // on somebody else's turn: respond only now and then
    return this.chance(0.85) ? this.pickOne(opts) : undefined;
  }
}
const c0 = (c: KernelGameController, objectId: string): string | undefined => c.ks.state.objects[objectId]?.cardName;
