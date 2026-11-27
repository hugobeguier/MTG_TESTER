// The kernel-side multiplayer seam. The relay may send `view()` to one guest and feed that
// guest's tiny, seat-bound intents back through `dispatch()`. Raw GameState and raw Actions never
// cross the wire: KernelSession performs hidden-information filtering and the bridge resolves a
// legal-action id again against the current state before executing it.
import type { Choice, PlayerId } from "../engine/types";
import type { LegalAction } from "../engine/legal";
import { KernelSession, SPECTATOR } from "./kernelSession";
import type { DecisionView, TableState } from "./tableState";

export const KERNEL_REMOTE_VERSION = 1 as const;

/** The safe subset of a LegalAction needed by a remote table. It deliberately contains no Action. */
export interface KernelRemoteAction {
  id: string;
  kind: LegalAction["kind"];
  label: string;
  objectId?: string;
  abilityId?: string;
  face?: string;
  zone?: string;
  isMana?: boolean;
  manaOptions?: string[];
}

export interface KernelRemoteView {
  v: typeof KERNEL_REMOTE_VERSION;
  engine: "kernel";
  version: number;
  viewer: PlayerId;
  table: TableState;
  /** Empty for spectators and while another player owns the current window. */
  actions: KernelRemoteAction[];
}

export type KernelRemoteIntent =
  | { type: "legalAction"; actionId: string }
  | { type: "answerDecision"; decisionId: string; choice: Choice };

export type KernelRemoteResult =
  | { ok: true; version: number }
  | { ok: false; version: number; stale?: boolean; reason: string };

function remoteAction(action: LegalAction, session: KernelSession): KernelRemoteAction {
  const objectId = action.objectId ? session.legacyIdOf(action.objectId) ?? action.objectId : undefined;
  return {
    id: action.id,
    kind: action.kind,
    label: action.label,
    ...(objectId ? { objectId } : {}),
    ...(action.abilityId ? { abilityId: action.abilityId } : {}),
    ...(action.face ? { face: action.face } : {}),
    ...(action.zone ? { zone: action.zone } : {}),
    ...(action.isMana !== undefined ? { isMana: action.isMana } : {}),
    ...(action.manaOptions ? { manaOptions: [...action.manaOptions] } : {})
  };
}

function ownDecision(table: TableState, viewer: PlayerId): DecisionView | undefined {
  return table.decision?.player === viewer ? table.decision : undefined;
}

export class KernelMultiplayerBridge {
  constructor(readonly session: KernelSession) {}

  /** Build one already-redacted, JSON-safe view. A spectator id receives no private actions. */
  view(viewer: PlayerId = SPECTATOR, pre?: { table?: TableState; legal?: readonly LegalAction[] }): KernelRemoteView {
    // `pre` lets a caller that already holds this seat's decorated table / legal list (the seat controller's caches) skip recomputing them; both must be for `viewer`
    const table = pre?.table ?? this.session.tableState(viewer);
    const actions = viewer === SPECTATOR ? [] : (pre?.legal ?? this.session.legal(viewer)).map((action) => remoteAction(action, this.session));
    return { v: KERNEL_REMOTE_VERSION, engine: "kernel", version: this.session.version, viewer, table, actions };
  }

  /**
   * Apply a guest intent strictly as `viewer`.
   *
   * Legal actions are looked up again in the current position, so a forged or stale id cannot
   * smuggle an Action or act for another seat. Decisions also carry their monotonic id; a late
   * answer is returned as `stale` and cannot land on the next prompt.
   */
  dispatch(viewer: PlayerId, intent: KernelRemoteIntent): KernelRemoteResult {
    if (viewer === SPECTATOR || !this.session.state.players.some((player) => player.id === viewer)) {
      return { ok: false, version: this.session.version, reason: "spectators cannot act" };
    }
    if (intent.type === "answerDecision") {
      const decision = ownDecision(this.session.tableState(viewer), viewer);
      if (!decision || decision.id !== intent.decisionId) {
        return { ok: false, version: this.session.version, stale: true, reason: "that decision is no longer waiting for you" };
      }
      const result = this.session.decide(viewer, intent.decisionId, intent.choice);
      return result.ok
        ? { ok: true, version: result.version }
        : { ok: false, version: result.version, ...(result.stale ? { stale: true } : {}), reason: result.error?.message ?? "decision was refused" };
    }

    const legal = this.session.legal(viewer).find((entry) => entry.id === intent.actionId);
    if (!legal?.action) return { ok: false, version: this.session.version, reason: "that action is no longer legal" };
    const result = this.session.dispatch(viewer, legal.action);
    return result.ok
      ? { ok: true, version: result.version }
      : { ok: false, version: result.version, ...(result.stale ? { stale: true } : {}), reason: result.error?.message ?? "action was refused" };
  }
}
