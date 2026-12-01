// Run11 log gaps: phasing and edict "nothing to sacrifice" are logged instead of "No visible effect".
import { describe, expect, it } from "vitest";
import { G, base, lands } from "./aminatoukit";
import { formatEvent } from "../integration/eventLog";

const names = { player: (p: unknown) => String(p), card: (c: unknown) => String(c) } as never;

describe("run11 log lines", () => {
  it("phased_out / phased_in / sacrifice_none have log lines", () => {
    expect(formatEvent({ type: "phased_out", id: "#1" } as never, names)?.message).toMatch(/phases out/);
    expect(formatEvent({ type: "phased_in", id: "#1" } as never, names)?.message).toMatch(/phases in/);
    expect(formatEvent({ type: "sacrifice_none", player: "p2", source: "#3" } as never, names)?.message).toMatch(/no permanent to sacrifice/);
  });
  it("Vanishing: the enchanted creature phases out and the stack log says so", () => {
    const m = base();
    lands(m, "p1", "Island", "Island");
    const c = m.give("p1", "Ledger Shredder", "battlefield");
    const aura = m.give("p1", "Vanishing", "battlefield");
    const st = m.state; st.objects[aura].attachedTo = c; st.objects[aura].attachedToTs = st.objects[c].timestamp;
    const g = new G(m);
    const act = g.chars(aura).abilities.find((a) => a.kind === "activated")!;
    g.act("p1", aura, act.id);
    expect((g.s.phased ?? []).map((x) => x.id)).toContain(c);
    const text = g.ks.stackLog("p1").groups.flatMap((x) => x.lines.map((l) => l.text)).join("\n");
    expect(text).toMatch(/phases out/);
    expect(text).not.toMatch(/No visible effect/);
  });
});
