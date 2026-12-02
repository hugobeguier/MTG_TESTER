"use client";
// The table for a game running on the kernel engine (dev flag ?engine=kernel): the unchanged 3D table fed by the controller's derived TableState and intent API,
// plus the generic decision dialog (the legacy table has no kernel-shaped UI for that).
// Combat uses the LEGACY UI only: attack targets in the card inspector + Continue, the per-attacker block panel; there is no kernel-only declaration bar.
// Priority uses the LEGACY UI only (the stack dock with Pass Priority / Respond Selected, Space to pass, the glowing hand cards); there is no second panel.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { SeatClocks } from "@/lib/multiplayer/seatClockPlates";
import { escapeToggles, hideHint, initialVisibility, isHidden, keyAnswers, setHidden as setHiddenState, showLabel, toggleHidden, type DialogVisibility } from "./game/kernelDialogVisibility";
import type { KernelBoardPick } from "./ThreeGameTable";
import { classifyDecision } from "./game/kernelDecisionView";
import type { KernelGameController } from "./game/kernelController";
import type { KernelTableSource } from "./game/kernelTableSource";
import type { KernelSeatGroup } from "./game/kernelSeats";
import { useKernelDriver } from "./game/useKernelGame";
import { PACE_SPEEDS, type PaceSpeed } from "./game/kernelPacing";
import { ThreeGameTable } from "./ThreeGameTable";
import { GameOverDialog } from "./GameOverDialog";
import { KernelDecisionDialog } from "./KernelDecisionDialog";
import { KernelStackLog } from "./KernelStackLog";
import { KernelDebugPanel, KernelDebugToggle } from "./KernelDebugPanel";
import { RefusalToast } from "./RefusalToast";
import { BuildStamp } from "./BuildStamp";

/** Enter confirms a click-on-the-board pick while its banner shows (the dialog handles its own Enter). Cancel is the banner's button, never a key. */
function useDecisionKeys(pick: KernelBoardPick | undefined, hidden: boolean): void {
  useEffect(() => {
    if (!pick) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return;
      if (keyAnswers(e.key, hidden) && pick.canConfirm) { e.preventDefault(); pick.onConfirm(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick, hidden]);
}

/** Esc hides / shows whatever decision window or board-pick banner is up (the legacy "Minimize choice"); the state is per decision id, so a new decision shows itself */
function useDecisionVisibility(decisionId: string | undefined): { hidden: boolean; toggle: () => void; setHidden: (h: boolean) => void } {
  const [vis, setVis] = useState<DialogVisibility>(initialVisibility);
  const hidden = isHidden(vis, decisionId);
  useEffect(() => {
    if (decisionId === undefined) return;
    const onKey = (e: KeyboardEvent) => {
      // Esc belongs to the card inspector / zone viewer when one is open on top
      const overlay = !!document.querySelector(".card-inspector-backdrop:not(.kernel-layer)");
      if (!escapeToggles(e, overlay)) return;
      e.preventDefault();
      setVis((v) => toggleHidden(v, decisionId));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [decisionId]);
  return { hidden, toggle: () => setVis((v) => toggleHidden(v, decisionId)), setHidden: (h) => setVis((v) => setHiddenState(v, decisionId, h)) };
}

/** L opens / closes the stack log (ignored while typing or with a modifier key held) */
function useStackLogKey(toggle: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "l" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);
}

const PACE_LABELS: Record<PaceSpeed, string> = { off: "Off", fast: "Fast", normal: "Normal", slow: "Slow" };

/** Space / Enter speeds past a pacing wait (captured before the table's own Space = pass priority); other times the keys behave as before */
function usePacingSkipKey(controller: KernelTableSource): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== " " && e.key !== "Enter") || !controller.isPacing()) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA" || t.tagName === "BUTTON")) return;
      e.preventDefault(); e.stopPropagation();
      controller.skipPacing();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [controller]);
}

/** the pacing speed picker and the Skip button (shown while the table is holding on a cast / trigger / resolution) */
function PacingControls({ controller }: { controller: KernelTableSource }) {
  const clock = controller.pacing;
  if (!clock) return null;
  return (
    <div data-testid="kernel-pacing" className="kernel-pacing">
      <label>
        Speed{" "}
        <select value={clock.speed} aria-label="Game speed" data-testid="kernel-pace-speed" onChange={(e) => { clock.setSpeed(e.target.value as PaceSpeed); controller.skipPacing(); }}>
          {PACE_SPEEDS.map((s) => <option key={s} value={s}>{PACE_LABELS[s]}</option>)}
        </select>
      </label>
      {controller.isPacing() ? <button type="button" data-testid="kernel-pace-skip" onClick={controller.skipPacing} title="Skip the wait (Space)">Skip (Space)</button> : null}
    </div>
  );
}

/**
 * `controller` is anything that can feed the table (kernelTableSource.ts): the host's KernelGameController, or a friend's RemoteKernelSource (`remote`: no driver, no debug panel,
 * a read-only stack log, no "Save game log"; every click is an intent to the host). `group` = the host of a multiplayer game (drives the friends' seats + the decision timer); `timer` = which seats have a clock plate on the board and the current wait.
 */
export function KernelGameTable({ controller, onBack, onPlayAgain, setupMessage, group, remote = false, timer }: { controller: KernelTableSource; onBack: () => void; /** starts a new game with the same decks and seats (absent = the game-over dialog offers no restart) */ onPlayAgain?: () => unknown; setupMessage?: string; group?: KernelSeatGroup | null; remote?: boolean; timer?: SeatClocks | null }) {
  const [restarting, setRestarting] = useState(false);
  useSyncExternalStore(controller.subscribe, controller.getVersion, controller.getVersion);
  const full = remote ? null : (controller as KernelGameController);
  useKernelDriver(full, group);
  useEffect(() => { if (process.env.NODE_ENV !== "production" && full) (window as unknown as { __kc?: unknown }).__kc = full; }, [full]); // dev-only console hook (window.__kc)
  usePacingSkipKey(controller);
  const [stackLogOpen, setStackLogOpen] = useState(false);
  const [gameOverDismissed, setGameOverDismissed] = useState(false); // "Look at the board": hide the game-over dialog to inspect the final position (a pill brings it back)
  useStackLogKey(() => setStackLogOpen((o) => !o));
  const stackLog = controller.stackLogView(); // the host's / solo player's live log, or a friend's read-only copy (public events only); the debug panel stays solo-only
  const table = controller.table();
  const human = controller.human;
  const thinking = controller.thinkingSeat();
  const degraded = controller.degradedWhy();
  const pick = controller.boardPick();
  const hints = controller.handHints();
  const vis = useDecisionVisibility(table.decision?.id ?? (controller.paying() ? "kernel-payment" : undefined)); // the payment banner is one window across taps (each tap is a new decision id)
  useDecisionKeys(pick, vis.hidden);
  const onKernelCardAction = (id: string) => { controller.closeInspect(); controller.doOption(id); };
  return (
    <main className={`app-shell game-shell${vis.hidden ? " kernel-choice-hidden" : ""}`}>
      {table.decision || pick ? (
        <button type="button" className={`choice-minimize-toggle kernel-choice-toggle${vis.hidden ? " is-minimized" : ""}`} onClick={vis.toggle} data-testid="kernel-choice-toggle"
          title={vis.hidden ? "Show the choice again (Esc)" : `Hide the choice to look at the table; it stays pending. ${hideHint}`}>
          {vis.hidden ? showLabel(table.decision?.title ?? pick!.title) : "Hide choice (Esc)"}
        </button>
      ) : null}
      {table.session.status === "complete" && !gameOverDismissed ? (
        <GameOverDialog session={table.session} gameStarting={restarting} setupMessage={setupMessage} onPlayAgain={onPlayAgain && (async () => { setRestarting(true); try { await onPlayAgain(); } finally { setRestarting(false); } })} onDismiss={() => setGameOverDismissed(true)} onBackToSetup={onBack} />
      ) : null}
      {table.session.status === "complete" && gameOverDismissed ? (
        <button type="button" className="choice-minimize-toggle kernel-choice-toggle is-minimized" onClick={() => setGameOverDismissed(false)} data-testid="kernel-gameover-reopen" title="Show the game result again">
          Game over - show result
        </button>
      ) : null}
      <BuildStamp />
      <button className="game-back-button" type="button" onClick={onBack} aria-label="Back to setup">×</button>
      <ThreeGameTable
        kernelSeatClocks={timer}
        kernelHudExtras={(
          <div className="kernel-hud-extras">
            <div data-testid="kernel-badge" className="kernel-badge">
              Kernel engine ({remote ? "multiplayer" : group ? "multiplayer host" : "dev"}){degraded ? ` - degraded: ${degraded}` : ""}
            </div>
            <PacingControls controller={controller} />
            {stackLog ? <button type="button" className="kernel-small" data-testid="kernel-stack-log-toggle" aria-pressed={stackLogOpen} onClick={() => setStackLogOpen((o) => !o)} title="How spells and triggers resolved, step by step (L)">Stack log (L)</button> : null}
            {full && !group ? <KernelDebugToggle controller={full} /> : null}
            {full && !group ? <KernelDebugPanel controller={full} busy={!!table.decision || controller.paying()} /> : null}
          </div>
        )}
        stackFeed={controller.stackFeed()}
        session={table.session}
        prioritySeatId={table.prioritySeatId}
        pendingAction={table.pendingAction}
        stackActions={table.stackActions}
        requiredPasses={table.requiredPasses}
        priorityPasses={table.priorityPasses}
        manaPool={table.manaPools[human] as never}
        agentThinking={thinking ? { [thinking]: true } : undefined}
        gameStage="playing"
        priorityStopSettings={controller.stops()}
        yielding={controller.isYielding()}
        holdPriorityOnce={controller.isHoldArmed()}
        kernelTurnNumber={table.session.turn}
        kernelStepId={controller.turnPhase()}
        kernelWaiting={table.decision || controller.paying() ? { seatId: human, kind: "choice" } : table.waitingFor ? { seatId: table.waitingFor.player, kind: "choice" } : table.declaring?.players[0] ? { seatId: table.declaring.players[0], kind: table.declaring.kind } : undefined}
        kernelPick={pick}
        manaChoice={controller.manaChoice()}
        hoverLogCards
        kernelCastableIds={hints.castable}
        kernelHandReasons={hints.reasons}
        kernelPriorityExplain={controller.priorityExplain()}
        loopMarker={table.loopMarker}
        kernelCommanderCast={controller.commanderCast()}
        kernelCardActions={(id) => controller.cardActions(id)}
        onKernelCardAction={onKernelCardAction}
        selectedCardCanRespond={controller.selectedCanRespond()}
        selectedCardId={controller.selectedCardId}
        inspectedCard={controller.inspectedCard}
        {...(controller.tableProps() as object)}
        {...(controller.combatProps() as object)}
      />
      <RefusalToast refusal={controller.refusal} />
      {stackLogOpen && stackLog ? <KernelStackLog log={stackLog} session={table.session} onClose={() => setStackLogOpen(false)} {...(full ? { onSave: full.saveGameLog } : {})} /> : null}
      {table.decision && !pick ? <KernelDecisionDialog key={table.decision.id} decision={table.decision} hidden={vis.hidden} onHide={() => vis.setHidden(true)} onAnswer={controller.answer} sourceArt={controller.decisionSourceArt()} onBoard={classifyDecision(table.decision).board ? () => controller.showList(table.decision!.id, false) : undefined} /> : null}
    </main>
  );
}
