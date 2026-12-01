// UI model + controller wiring of the loop shortcut (CR 731): the number box clamp, which control the dock shows, the host controller running a shortcut, and a friend's
// interrupt marker coming in as the intent onSetLoopMarker (and the friend running one for the host the same way).
import { describe, expect, it } from "vitest";
import { famCards } from "@/kernel/engine/famkit";
import { ctxOf, realTable } from "@/kernel/engine/testdb";
import { checkKernelIntent } from "@/lib/multiplayer/kernelIntentSpecs";
import { clampRounds, shortcutPanel } from "./loopShortcutModel";
import { pairFromState } from "./kernelParityKit";

function arcadeState(archons: number) {
  const t = realTable(["p1", "p2"], { ...famCards });
  t.lands("p1", "Plains", 6); t.give("p2", "Fill A", "battlefield");
  for (let i = 0; i < archons; i++) t.give("p1", "Archon of Sun's Grace", "battlefield");
  t.ok({ type: "castSpell", player: "p1", cardId: t.give("p1", "Secret Arcade", "hand"), face: "Secret Arcade" });
  return t;
}

describe("shortcut panel model", () => {
  it("clamps the number box to 1..1000 and garbage to 10", () => {
    expect([clampRounds(0), clampRounds(-5), clampRounds(7.9), clampRounds(5000), clampRounds(NaN)]).toEqual([1, 1, 7, 1000, 10]);
  });
  it("priority holder runs, the others set a marker, an empty stack shows nothing", () => {
    expect(shortcutPanel({ stackSize: 3, hasPriority: true, canRun: true, canMark: true, draft: 25 })).toMatchObject({ kind: "run", rounds: 25, label: "Resolve 25 times" });
    expect(shortcutPanel({ stackSize: 3, hasPriority: false, canRun: true, canMark: true, marker: 4, draft: 25 })).toMatchObject({ kind: "marker", marker: 4 });
    expect(shortcutPanel({ stackSize: 0, hasPriority: true, canRun: true, canMark: true, draft: 5 }).kind).toBe("none");
    expect(shortcutPanel({ stackSize: 2, hasPriority: true, canRun: false, canMark: false, draft: 5 }).kind).toBe("none"); // not a kernel table
  });
});

describe("intents", () => {
  it("are validated: whole numbers in range, no seat argument to forge", () => {
    expect(checkKernelIntent("onResolveRounds", [50], "p2")).toEqual({ ok: true, args: [50] });
    expect(checkKernelIntent("onResolveRounds", [0], "p2").ok).toBe(false);
    expect(checkKernelIntent("onResolveRounds", [1001], "p2").ok).toBe(false);
    expect(checkKernelIntent("onResolveRounds", [2.5], "p2").ok).toBe(false);
    expect(checkKernelIntent("onSetLoopMarker", [0], "p2")).toEqual({ ok: true, args: [0] });
    expect(checkKernelIntent("onSetLoopMarker", [-1], "p2").ok).toBe(false);
  });
});

describe("controller + friend", () => {
  it("the host resolves 20 rounds in one click; the friend's marker at round 3 stops it and gives the friend priority", () => {
    const t = arcadeState(2);
    const p = pairFromState(t.state, ctxOf(t) as never);
    const host = p.group.host;
    const props = p.src.tableProps() as Record<string, (...a: unknown[]) => void>;
    // friend (p2) leaves a marker through the intent; it shows in the friend's own table state only
    props.onSetLoopMarker(3);
    p.sync();
    expect(p.mpKs.state.loopMarkers).toEqual({ p2: 3 });
    expect(p.src.table().loopMarker).toBe(3);
    const stackBefore = p.mpKs.state.stack.length;
    expect(stackBefore).toBeGreaterThan(0);
    host.resolveRounds(20);
    p.sync();
    expect(p.mpKs.state.priority).toBe("p2");
    expect(p.mpKs.state.loopMarkers).toBeUndefined();
    expect(host.table().session.events.some((e) => /Shortcut stopped after 3 of 20 rounds/.test(e.message))).toBe(true);
    expect(p.src.table().loopMarker).toBeUndefined();
  }, 60000);

  it("the friend (priority holder) runs a shortcut through the intent and the host's marker interrupts it", () => {
    const t = arcadeState(2);
    t.state = { ...t.state, priority: "p2", passes: [] };
    const p = pairFromState(t.state, ctxOf(t) as never);
    p.group.host.setLoopMarker(2);
    (p.src.tableProps() as Record<string, (...a: unknown[]) => void>).onResolveRounds(15);
    p.sync();
    expect(p.mpKs.state.priority).toBe("p1");
    expect(p.mpKs.state.loopMarkers).toBeUndefined();
  }, 60000);

  it("without priority the click is refused with a note and the game does not move", () => {
    const t = arcadeState(1);
    const p = pairFromState(t.state, ctxOf(t) as never);
    const v = p.mpKs.version;
    (p.src.tableProps() as Record<string, (...a: unknown[]) => void>).onResolveRounds(5);
    p.sync();
    expect(p.mpKs.version).toBe(v);
  });
});
