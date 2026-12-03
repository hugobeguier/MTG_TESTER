// AUDIT (documents current behaviour, not a spec): who holds priority after the human's own actions (engine) and whether the kernel table's client layer SHOWS the window or
// auto-passes it (kernelStops.evaluateWindow + the controller's humanAutoAction). 4 seats: p1 human, p2..p4 agents. Prints a table with console.log.
import { describe, expect, it } from "vitest";
import { ctx, mini } from "@/kernel/integration/testgame";
import { KernelSession } from "@/kernel/integration/kernelSession";
import type { PlayerId } from "@/kernel/engine/types";
import { KernelGameController } from "./kernelController";
import { DEFAULT_STOP_SETTINGS, type PriorityStopSettings } from "@/lib/priorityStops";
import { payIfAsked } from "./kernelPaymentKit";

const IDS: PlayerId[] = ["p1", "p2", "p3", "p4"];
interface Setup { active?: PlayerId; phase?: string; hand?: string[]; board?: string[]; oppHand?: Record<string, string[]>; oppBoard?: Record<string, string[]>; settings?: PriorityStopSettings; extraLands?: string[] }
function table(o: Setup = {}) {
  const t = mini(IDS, { phase: "precombat_main" });
  for (const id of IDS) { for (let i = 0; i < 12; i++) t.give(id, "Swamp", "library"); for (let i = 0; i < 4; i++) t.give(id, "Swamp", "battlefield"); }
  for (const n of o.hand ?? []) t.give("p1", n, "hand");
  for (const n of o.board ?? []) t.give("p1", n, "battlefield", { fresh: false });
  for (const [p, l] of Object.entries(o.oppHand ?? {})) for (const n of l) t.give(p, n, "hand");
  for (const [p, l] of Object.entries(o.oppBoard ?? {})) for (const n of l) t.give(p, n, "battlefield", { fresh: false });
  const active = o.active ?? "p1";
  t.state = { ...t.state, turn: { ...t.state.turn, active, number: IDS.indexOf(active) + 1, phase: (o.phase ?? "precombat_main") as never }, priority: active, passes: [] };
  const ks = KernelSession.fromState(t.state, { ctx, seats: { p1: { kind: "human" }, p2: { kind: "agent" }, p3: { kind: "agent" }, p4: { kind: "agent" } } });
  const c = new KernelGameController(ks, { human: "p1", pace: () => 0, stops: o.settings ?? DEFAULT_STOP_SETTINGS });
  if (o.settings?.fullControl) c.toggleFullControl(); // the controller starts every game with Full Control off
  return { ks, c };
}
type Env = ReturnType<typeof table>;
const optOf = (e: Env, kind: string, name: string) => e.c.options().find((a) => a.kind === kind && ((a.objectId && e.ks.state.objects[a.objectId]?.cardName === name) || a.label.includes(name)));
function pick(e: Env, kind: string, name: string): boolean {
  const a = optOf(e, kind, name);
  if (!a) throw new Error(`no ${kind} ${name}; options: ${e.c.options().map((x) => `${x.kind}:${x.label}`).join(" | ")}`);
  const ok = e.c.doOption(a.id);
  for (let i = 0; i < 6; i++) {
    const d = e.c.table().decision;
    if (d && d.kind === "choose_targets") { const cand = (d as { options?: Array<{ id: string }> }).options?.[0]; e.c.answer(d.id, { ids: cand ? [cand.id] : [] }); }
    else if (d) { const opts = (d as { options?: Array<{ id: string }> }).options ?? []; e.c.answer(d.id, opts.length ? { ids: [opts[opts.length - 1].id] } : { yes: true }); }
    payIfAsked(e.c);
  }
  return ok;
}
/** what the engine + client say right now */
function probe(e: Env) {
  const s = e.ks.state;
  const holder = s.priority ?? (s.pending ? `decision:${s.pending.player}` : "none");
  const stack = s.stack.map((i) => `${i.kind}:${s.objects[i.sourceId]?.cardName ?? i.sourceId}`).join(",") || "empty";
  let client = "-";
  if (s.priority === "p1" && !s.pending) client = e.c.needsStep() ? "AUTO-PASS" : `SHOWN(${e.c.stopReason()})`;
  else if (s.priority && s.priority !== "p1") client = "(AI holds)";
  const resp = s.priority === "p1" && !s.pending ? e.c.options().filter((a) => a.kind !== "playLand").map((a) => a.label.slice(0, 18)).join("/") : "";
  return `holder=${holder} stack=[${stack}] client=${client} legalResponses=[${resp}]`;
}
const rows: string[] = [];
const row = (name: string, e: Env) => { const r = `${name.padEnd(46)} ${probe(e)}`; rows.push(r); return r; };

const ALL_STOPS: PriorityStopSettings = { ...DEFAULT_STOP_SETTINGS, stopOnOwnTrigger: true };
const NO_STACK_STOP: PriorityStopSettings = { ...DEFAULT_STOP_SETTINGS, stopOnStackResponse: false };
const FULL: PriorityStopSettings = { ...DEFAULT_STOP_SETTINGS, fullControl: true };
const SETTINGS: Array<[string, PriorityStopSettings]> = [["default", DEFAULT_STOP_SETTINGS], ["ownTrigger", ALL_STOPS], ["noStackResp", NO_STACK_STOP], ["fullControl", FULL]];

describe("kernel priority audit (prints a table)", () => {
  for (const [sn, settings] of SETTINGS) {
    it(`own turn main 1 [${sn}]`, () => {
      // S1 cast a creature, with and without another instant in hand
      let e = table({ settings, hand: ["Undead Augur"] }); pick(e, "castSpell", "Undead Augur"); row(`[${sn}] S1 cast creature (no instant held)`, e);
      e = table({ settings, hand: ["Undead Augur", "Go for the Throat"], oppBoard: { p2: ["Gravecrawler"] } }); pick(e, "castSpell", "Undead Augur"); row(`[${sn}] S1b cast creature (instant held)`, e);
      // S2 cast a sorcery-speed/instant spell
      e = table({ settings, hand: ["Night's Whisper"] }); pick(e, "castSpell", "Night's Whisper"); row(`[${sn}] S2 cast sorcery Night's Whisper (nothing else)`, e);
      e = table({ settings, hand: ["Night's Whisper", "Go for the Throat"] }); pick(e, "castSpell", "Night's Whisper"); row(`[${sn}] S2b cast sorcery (instant held)`, e);
      // S3 non-mana ability: Mind Stone {1},T,sac: draw (source leaves), Viscera Seer-like outlet stays
      e = table({ settings, board: ["Mind Stone"] }); pick(e, "activateAbility", "Sacrifice"); row(`[${sn}] S3 Mind Stone {1},T,sac: draw`, e);
      e = table({ settings, board: ["Viscera Seer", "Gravecrawler", "Gravecrawler", "Gravecrawler"] }); pick(e, "activateAbility", "Scry"); row(`[${sn}] S3b Viscera Seer sac: scry (outlet stays)`, e);
      e = table({ settings, board: ["Carrion Feeder", "Gravecrawler", "Gravecrawler", "Gravecrawler"] }); pick(e, "activateAbility", "counter"); row(`[${sn}] S10 Carrion Feeder (outlet stays)`, e);
      // S4 mana ability
      e = table({ settings, board: ["Sol Ring"] }); const before = probe(e); { const m = e.c.legalNow().find((a) => a.kind === "activateAbility" && a.isMana && a.action); e.ks.dispatch("p1", m!.action!); } row(`[${sn}] S4 Sol Ring mana ability (before: ${before.split(" client")[0]})`, e);
      // S5 land
      e = table({ settings, hand: ["Forest"], board: ["Rampaging Baloths"] }); pick(e, "playLand", "Forest"); row(`[${sn}] S5 play land + landfall trigger`, e);
      e = table({ settings, hand: ["Forest"] }); pick(e, "playLand", "Forest"); row(`[${sn}] S5b play land (no trigger)`, e);
      expect(true).toBe(true);
    });
  }
  it("resolve & ETB & opponent turn", () => {
    for (const [sn, settings] of SETTINGS) {
      // S6/S7: creature with ETB resolves
      let e = table({ settings, hand: ["Phyrexian Rager"] }); pick(e, "castSpell", "Phyrexian Rager");
      // human passes; AIs pass; spell resolves; ETB goes on the stack
      e.c.passPriority(); for (let i = 0; i < 8 && e.c.needsStep(); i++) e.c.step();
      for (let i = 0; i < 12 && e.ks.state.priority !== "p1" && e.ks.state.stack.length; i++) e.c.step();
      row(`[${sn}] S6 after Phyrexian Rager resolved (ETB)`, e);
      for (let i = 0; i < 20 && (e.ks.state.stack.length || e.ks.state.priority !== "p1"); i++) { if (e.c.needsStep()) e.c.step(); else if (e.ks.state.priority === "p1") e.c.passPriority(); else break; }
      row(`[${sn}] S7 after ETB resolved, empty stack`, e);
      // S8 opponent casts a spell; human holds nothing / an instant
      for (const held of [false, true]) {
        const ee = table({ settings, active: "p2", oppHand: { p2: ["Undead Augur"] }, hand: held ? ["Go for the Throat"] : [], board: ["Gravecrawler"] });
        for (let i = 0; i < 60 && ee.c.needsStep() && !ee.ks.state.stack.length; i++) ee.c.step();
        for (let i = 0; i < 20 && ee.c.needsStep(); i++) ee.c.step();
        row(`[${sn}] S8 opp casts creature (human ${held ? "holds instant" : "holds nothing"})`, ee);
      }
      // S9 respond to opponent's spell with an ability (Carrion Feeder on board holds an ability) then check
      const e9 = table({ settings, active: "p2", oppHand: { p2: ["Undead Augur"] }, board: ["Carrion Feeder", "Gravecrawler", "Gravecrawler", "Gravecrawler"] });
      for (let i = 0; i < 60 && e9.c.needsStep() && !e9.ks.state.stack.length; i++) e9.c.step();
      for (let i = 0; i < 20 && e9.c.needsStep(); i++) e9.c.step();
      row(`[${sn}] S9a opp creature on stack, human has outlet`, e9);
      if (e9.ks.state.priority === "p1" && !e9.c.needsStep()) { pick(e9, "activateAbility", "counter"); row(`[${sn}] S9b after human activates Carrion Feeder in response`, e9);
        for (let i = 0; i < 6 && e9.c.needsStep(); i++) e9.c.step(); row(`[${sn}] S9c ... after client autoplay settles`, e9); }
    }
    for (const [sn, settings] of SETTINGS) {
      // S9d/e: respond to the opponent's spell with an INSTANT while holding a second one (spell vs ability symmetry)
      const e = table({ settings, active: "p2", oppHand: { p2: ["Undead Augur"] }, oppBoard: { p3: ["Gravecrawler", "Gravecrawler"] }, hand: ["Go for the Throat", "Go for the Throat"] });
      for (let i = 0; i < 60 && e.c.needsStep() && !e.ks.state.stack.length; i++) e.c.step();
      for (let i = 0; i < 20 && e.c.needsStep(); i++) e.c.step();
      row(`[${sn}] S9d opp creature on stack, human holds 2 instants`, e);
      if (e.ks.state.priority === "p1" && !e.c.needsStep()) { pick(e, "castSpell", "Go for the Throat"); row(`[${sn}] S9e after human casts instant in response`, e); }
      // S11: own end step (not a ticked stop by default)
      const f1 = table({ settings, phase: "end_step", board: ["Carrion Feeder", "Gravecrawler", "Gravecrawler", "Gravecrawler"] });
      row(`[${sn}] S11a own end step, empty stack`, f1);
      if (f1.ks.state.priority === "p1") { pick(f1, "activateAbility", "counter"); row(`[${sn}] S11b own end step, outlet activated (another left)`, f1); }
      const f2 = table({ settings, phase: "end_step", oppBoard: { p2: ["Gravecrawler", "Gravecrawler"] }, hand: ["Go for the Throat", "Go for the Throat"] });
      if (f2.ks.state.priority === "p1") { pick(f2, "castSpell", "Go for the Throat"); row(`[${sn}] S11c own end step, instant cast (another held)`, f2); }
    }
    console.log("\n" + rows.join("\n"));
    expect(rows.length).toBeGreaterThan(10);
  });
});
