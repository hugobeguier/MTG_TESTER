// Kernel soak test: many unattended kernel AI-vs-AI games (ZERO LLM calls), per-game logs + replay files, automatic detectors, one compact digest.
//
//   npm run kernel:soak -- [--games 6] [--seed 1000] [--turns 40] [--decks "Tatyova, Benthic Druid;Sigarda, Host of Herons;Edric, Spymaster of Trest"]
//                          [--pool all|"A;B;C;D;E" [--pod 4]] (pod rotation: each game draws --pod decks from the pool, balanced + seeded) [--no-rotate] (keep --decks order)
//                          [--fourth ["The Ur Dragon"]] [--watchdog-ms 300000 (silence, not game length)] [--startup-ms 120000] [--jobs 2] [--out data/soak/<timestamp>]
// Game i uses seed S + i and rotates the seating. Every game runs in its own child process under a no-progress watchdog (heartbeats every 25 steps; a child that never reports ready is retried once and reported as a startup failure).
// Output (see src/kernel/integration/README.md): <out>/digest.md (read this), <out>/g<NN>-s<seed>/{replay.json, stacklog.txt, game.log.txt, summary.json, findings.json, coverage.json}.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KernelSession } from "../src/kernel/integration/kernelSession";
import { ctx, deckNames } from "../src/kernel/integration/testgame";
import { chooseAiAction, freshMemory, type AiMemory } from "../src/components/game/kernelAi";
import { evaluate } from "../src/kernel/ai/evaluate";
import { freshLedger, observeTable } from "../src/kernel/ai/table";
import { buildReplayFile } from "../src/kernel/integration/replayFile";
import { stackLogText } from "../src/kernel/integration/stackLog";
import { formatEvent, type LogNames } from "../src/kernel/integration/eventLog";
import { draftHash } from "../src/kernel/integration/draftHash";
import { SPECTATOR } from "../src/kernel/integration/toSession";
import { checkInvariants, countCards } from "../src/kernel/soak/invariants";
import { FindingCollector, type Finding } from "../src/kernel/soak/findings";
import { drawPods } from "../src/kernel/soak/pods";
import { TriggerAudit } from "../src/kernel/soak/triggerAudit";
import { effectiveView } from "../src/kernel/engine/legal";
import { renderDigest, type CardUse, type GameCoverage, type GameInfo } from "../src/kernel/soak/digest";
import type { Action, GameEvent, GameState, PlayerId } from "../src/kernel/engine/types";

const DEFAULT_DECKS = ["Tatyova, Benthic Druid", "Sigarda, Host of Herons", "Edric, Spymaster of Trest"];
const DEFAULT_FOURTH = "The Ur Dragon";
const EV = "@@res ";
const READY = "@@ready";
const BEAT = "@@hb ";
/** a line to the parent that reaches it NOW (the child plays synchronously, so an async stream write would wait for the end of the game) */
const tell = (line: string): void => { try { fs.writeSync(1, `${line}\n`); } catch { /* parent gone */ } };
const MAX_ACTIONS = 40000;
/** abilities whose resolution legitimately leaves no log line: they open a decision ("you may") or say "up to N target" (scry / surveil now log "X scries N: kept ..." themselves) */
const NOISE = /\bup to \w+ target|\bmay\b/i;

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) { const n = argv[i + 1]; if (n !== undefined && !n.startsWith("--")) { out[argv[i].slice(2)] = n; i++; } else out[argv[i].slice(2)] = "1"; }
  return out;
}
/** deck names of the kernel packs that are ready: every public/kernel-packs/<slug>.json (its `deck` / `decks[0]`), minus packs that index.json marks `ready: false` (index.json may list only some packs). */
function kernelReadyDecks(): string[] {
  const dir = path.resolve("public", "kernel-packs");
  let idx: Array<{ slug: string; ready?: boolean }> = [];
  try { idx = (JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")) as { packs: typeof idx }).packs; } catch { /* no index */ }
  const notReady = new Set(idx.filter((p) => p.ready === false).map((p) => p.slug));
  const out: string[] = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json") && x !== "index.json").sort()) {
    if (notReady.has(f.replace(/\.json$/, ""))) continue;
    try { const p = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as { deck?: string; decks?: Array<string | { name?: string }> }; const d0 = p.decks?.[0]; const name = p.deck ?? (typeof d0 === "string" ? d0 : d0?.name); if (name) out.push(name); } catch (e) { process.stderr.write(`pool: cannot read pack ${f} (${String(e).slice(0, 80)})\n`); }
  }
  return out;
}
const slugOf = (deck: string): string => deck.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

interface Spec { seed: number; decks: string[]; turns: number; dir: string }
interface ChildResult { info: GameInfo }

// ------------------------------------------------------------------------------------------------------------------------------ one game

function playGame(spec: Spec, beat?: (turn: number, actions: number) => void): GameInfo {
  const t0 = performance.now();
  const players = spec.decks.map((d, i) => { const { cards, commander } = deckNames(d); return { id: `p${i + 1}`, name: d, deck: cards, ...(commander ? { commander } : {}), kind: "agent" as const }; });
  const deckOf: Record<string, string> = Object.fromEntries(players.map((p) => [p.id, p.name]));
  const cc = new FindingCollector(spec.seed);
  const log: string[] = [];
  const at = (): number => Math.max(0, log.length - 1);
  const turnNo = (): number => ks.state.turn.number;
  const seatOf = (id: string): string => id;

  const ks: KernelSession = KernelSession.fromDecks({
    ctx, decks: players, seed: spec.seed, startPhase: "precombat_main", gameId: `soak-${spec.seed}`, deckNames: spec.decks,
    // the bridge: every distinct "could not resolve" occurrence of the engine
    sink: (rec) => {
      cc.add({ severity: rec.effect === "ignored" ? "suspicious" : "error", detector: "unresolved", card: rec.cardName, seat: rec.seat, turn: rec.turn, at: at(), message: `${rec.abilityKind}: ${rec.clause} [${rec.capability ?? "?"}, ${rec.effect ?? "?"}]` });
    }
  });
  const god = (s: GameState): LogNames => ({ card: (id) => { const o = id ? s.objects[id] : undefined; return o ? (o.token?.name ?? o.cardName) : "a card"; }, player: (id) => s.players.find((p) => p.id === id)?.name ?? id ?? "someone", seatCount: s.players.length });
  const nameOf = (id: string | undefined): string => { const o = id ? ks.state.objects[id] : undefined; return o ? (o.token?.name ?? o.cardName) : "(unknown)"; };

  const mem: Record<string, AiMemory> = {}; let memTurn = -1;
  const table = freshLedger();
  const audit = new TriggerAudit(ctx);
  const cardCounts = countCards(ks.state);
  const cov: GameCoverage = {};
  const useOf = (pid: string, card: string): CardUse | undefined => cov[deckOf[pid]]?.[card];
  for (const p of players) {
    const d = (cov[p.name] ??= {});
    for (const c of [...p.deck, ...(p.commander ? [p.commander] : [])]) (d[c] ??= { copies: 0, seen: 0, cast: 0, resolved: 0, etb: 0, trig: 0, act: 0 }).copies++;
  }
  const seenSet = new Set<string>();
  const markSeen = (): void => { for (const p of ks.state.players) for (const z of ["hand", "command", "battlefield"] as const) { const ids = z === "battlefield" ? ks.state.battlefield.filter((id) => ks.state.objects[id]?.owner === p.id) : p[z]; for (const id of ids) { const o = ks.state.objects[id]; if (!o || o.token) continue; const k = `${p.id}:${o.cardName}`; if (!seenSet.has(k)) { seenSet.add(k); const u = useOf(p.id, o.cardName); if (u) u.seen = 1; } } } };
  markSeen();

  let watch: { seat: PlayerId; id: string; sig: string; score: number; name: string; kind: string } | undefined;
  let casts = 0, noopCasts = 0, activations = 0;
  let turnSteps = 0, lastTurn = -1, total = 0, capHits = 0;
  let capFinding: Parameters<FindingCollector["add"]>[0] | undefined, capTurn = -1;
  let reason = "";
  const tm = { ai: 0, dispatch: 0, checks: 0 };
  const recentLabels: string[] = [];
  const scannedLines = new Set<string>();
  const resolvingSource = new Map<string, { source: string; ability: string; kind: string }>();
  const delayedLabels = new Map<string, string>(); // stack item -> the label of a delayed trigger ("Scurry of Squirrels: at the beginning of the end of combat, exile ..."), so a finding names it instead of "delayed"

  const describe = (a: Action, acts: ReturnType<KernelSession["legal"]>): string => {
    const hit = acts.find((x) => x.action === a);
    if (hit) return hit.label;
    if (a.type === "answerDecision") { const p = ks.state.pending; return `answer: ${p?.prompt?.title ?? p?.kind ?? "decision"}`; }
    return a.type;
  };
  const actionCard = (a: Action): string => {
    if (a.type === "castSpell") return nameOf(a.cardId);
    if (a.type === "activateAbility") return nameOf(a.sourceId);
    if (a.type === "playLand") return nameOf(a.cardId);
    if (a.type === "answerDecision") { const src = ks.state.pending?.prompt?.source?.card; return src ?? "(decision)"; }
    return "(engine)";
  };

  while (!ks.gameOver && total++ < MAX_ACTIONS) {
    const s = ks.state;
    if (beat && total % 25 === 1) beat(s.turn.number, total);
    if (s.turn.number > spec.turns) { reason = "turn cap"; break; }
    if (s.turn.number !== lastTurn) { lastTurn = s.turn.number; turnSteps = 0; }
    if (memTurn !== s.turn.number) { for (const k of Object.keys(mem)) mem[k] = freshMemory(mem[k]); memTurn = s.turn.number; }
    if (watch && !s.pending && s.stack.length === 0) {
      const ev = evaluate(s, ctx, watch.seat, watch.id);
      if (ev.sig === watch.sig) {
        noopCasts++;
        cc.add({ severity: watch.kind === "cast" ? "suspicious" : "info", detector: "noop_cast", card: watch.name, seat: watch.seat, turn: s.turn.number, at: at(), message: `${watch.kind === "cast" ? "spell" : "ability"} changed nothing the AI's evaluation can see (heuristic: it may only have affected something the evaluation does not look at)`, key: watch.kind });
      }
      watch = undefined;
    }
    const actor = ks.actor;
    if (!actor) { reason = "no actor"; cc.add({ severity: "error", detector: "stall", card: "(engine)", turn: s.turn.number, at: at(), message: "nobody is asked to act (no priority holder, decision or declaration) but the game is not over" }); break; }
    mem[actor] ??= { banned: new Set() };
    mem[actor].table = table;
    observeTable(table, s);
    const acts = ks.legal(actor);
    let action: Action | undefined;
    const tAi = performance.now();
    try { action = chooseAiAction(acts, s, ctx, actor, mem[actor]); }
    catch (e) {
      reason = "ai exception";
      cc.add({ severity: "error", detector: "exception", card: "(AI)", seat: actor, turn: s.turn.number, at: at(), message: `the AI threw while choosing: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}` });
      break;
    }
    tm.ai += performance.now() - tAi;
    if (!action) { reason = "no action"; cc.add({ severity: "error", detector: "stall", card: "(engine)", seat: actor, turn: s.turn.number, at: at(), message: `the AI found no action among ${acts.length} legal ones` }); break; }
    if (++turnSteps > 400) {
      capHits++;
      if (capHits === 1) {
        // blame the card whose event line repeats most in the recent log ("Scute Swarm enters the battlefield." x20), else the most repeated action label
        const tally = (xs: string[]) => [...xs.reduce((m, l) => m.set(l, (m.get(l) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0];
        const topEv = tally(log.slice(-150).filter((l) => l.startsWith("    ")).map((l) => l.trim()));
        const topAct = tally(recentLabels.slice(-30));
        const who = topEv ? /^(.+?) (?:enters the battlefield|resolves|dies|creates)/.exec(topEv[0])?.[1] : undefined;
        // decided at the end of the game: a turn that goes past 400 steps but ends by itself is a big legitimate combo (info), one that never ends is a loop (suspicious)
        capFinding = { severity: "suspicious", detector: "action_cap", card: who ?? "(engine)", seat: actor, turn: s.turn.number, at: at(), message: `more than 400 AI steps in one turn (most repeated event: ${topEv ? `"${topEv[0]}" x${topEv[1]}` : "?"}; most repeated action: ${topAct ? `${topAct[0]} x${topAct[1]}` : "?"})`, key: "cap" };
        capTurn = s.turn.number;
      }
      const pass = acts.find((a) => a.kind === "passPriority")?.action;
      if (pass && !s.pending) action = pass;
      if (turnSteps > 1200) { reason = "action cap"; break; }
    }
    const label = describe(action, acts);
    recentLabels.push(label);
    log.push(`T${s.turn.number} ${s.turn.phase} ${actor}: ${label}`);
    if (action.type === "castSpell" || action.type === "activateAbility") {
      const a = acts.find((x) => x.action === action);
      if (action.type === "castSpell") casts++; else activations++;
      if (!watch) { const ev = evaluate(s, ctx, actor, a?.objectId); watch = { seat: actor, id: a?.objectId ?? "", sig: ev.sig, score: ev.score, name: actionCard(action), kind: action.type === "castSpell" ? "cast" : "activate" }; }
    }
    const chosen: Action = action;
    const bareOf = (x: Action): string => JSON.stringify({ ...x, payWith: undefined, autoPay: undefined }); // the AI attaches its planned payment (payWith) to the offered action
    const legalOffered = acts.some((x) => x.action === chosen || (!!x.action && bareOf(x.action) === bareOf(chosen)));
    const before = s;
    const tDis = performance.now();
    const res = ks.dispatch(actor, action);
    tm.dispatch += performance.now() - tDis;
    const tChk = performance.now();
    const events: GameEvent[] = res.events;
    const after = ks.state;
    if (events.length) {
      const names = god(res.ok ? after : before);
      for (const ev of events) { const f = formatEvent(ev, names); if (f) log.push(`    ${f.message}`); }
    }
    if (ks.degraded) {
      reason = "degraded";
      cc.add({ severity: "error", detector: "exception", card: actionCard(action), seat: actor, turn: s.turn.number, at: at(), message: `engine threw: ${ks.degraded.slice(0, 240)} (while: ${label})`, key: ks.degraded.slice(0, 60) });
      break;
    }
    if (!res.ok) {
      log.push(`    REFUSED ${res.error?.code}: ${res.error?.message}`);
      watch = undefined; // a refused cast changed nothing by definition: it is reported as legal_refused, not as a no-op cast
      if (legalOffered && !res.stale) cc.add({ severity: "suspicious", detector: "legal_refused", card: actionCard(action), seat: actor, turn: s.turn.number, at: at(), message: `offered as legal but refused when dispatched: "${label}" -> ${res.error?.code}: ${(res.error?.message ?? "").slice(0, 160)}`, key: `${action.type}|${res.error?.code}|${label}` });
      const pass = acts.find((x) => x.kind === "passPriority")?.action ?? { type: "passPriority" as const, player: actor };
      if (s.pending || ks.state.pending) { reason = `refused decision`; cc.add({ severity: "error", detector: "stall", card: actionCard(action), seat: actor, turn: s.turn.number, at: at(), message: `the AI's answer to a decision was refused (${res.error?.code}: ${res.error?.message})`, key: `decision|${res.error?.code}` }); break; }
      ks.dispatch(actor, pass);
      continue;
    }

    // ---- per accepted action: events -> coverage, spell zones, trigger audit, stack log scan, invariants
    for (const ev of events) {
      const id = typeof ev.id === "string" ? ev.id : undefined;
      switch (ev.type) {
        case "cast": { const o = id ? after.objects[id] : undefined; if (o && !ev.copy) { const u = useOf(o.owner, o.cardName); if (u) u.cast++; } break; }
        case "spell_resolved": {
          const o = id ? after.objects[id] : undefined;
          if (!o) break;
          const u = useOf(o.owner, o.cardName); if (u) u.resolved++;
          const def0 = ctx.cards(o.cardName);
          const types = (o.face ? def0?.faces?.[o.face]?.types : undefined) ?? def0?.types ?? []; // the face that was cast (Turn Stones, the sorcery half of a prepared creature, is not a permanent spell)
          const permanent = types.some((t) => ["creature", "artifact", "enchantment", "planeswalker", "battle", "land"].includes(t));
          if (o.zone === "stack" && !after.pending && !after.stack.some((it) => it.objectId === id)) cc.add({ severity: "error", detector: "cast_zone", card: o.cardName, seat: o.controller, turn: after.turn.number, at: at(), message: "spell resolved but the card is still in the stack zone", key: "stuck" });
          else if (permanent && !o.isCopy && o.zone !== "battlefield" && !(o.zone === "exile" && o.onAdventure) && !o.mergedInto) cc.add({ severity: "info", detector: "cast_zone", card: o.cardName, seat: o.controller, turn: after.turn.number, at: at(), message: `permanent spell resolved but is now in ${o.zone} (legit if it died / was bounced / replaced at once; otherwise a bug)`, key: `perm->${o.zone}` });
          else if (!permanent && !o.isCopy && o.zone === "battlefield") cc.add({ severity: "suspicious", detector: "cast_zone", card: o.cardName, seat: o.controller, turn: after.turn.number, at: at(), message: "instant / sorcery resolved and is on the battlefield", key: "spell->bf" });
          break;
        }
        case "etb": { const o = id ? after.objects[id] : undefined; if (o && !o.token) { const u = useOf(o.owner, o.cardName); if (u) u.etb++; } break; }
        case "trigger_on_stack": { if (ev.delayed === true && typeof ev.item === "string" && typeof ev.label === "string") delayedLabels.set(ev.item, ev.label); const o = typeof ev.source === "string" ? after.objects[ev.source] : undefined; if (o && !o.token) { const u = useOf(o.owner, o.cardName); if (u) u.trig++; } break; }
        case "ability_activated": { const o = typeof ev.source === "string" ? after.objects[ev.source] : undefined; if (o && !o.token) { const u = useOf(o.owner, o.cardName); if (u) u.act++; } break; }
        case "resolving": if (typeof ev.item === "string") resolvingSource.set(ev.item, { source: String(ev.source ?? ""), ability: String(ev.ability ?? ""), kind: String(ev.kind ?? "") }); break;
        default: break;
      }
    }
    markSeen();
    audit.observe(after, events, at());
    // "No visible effect." lines of the stack log (a resolution that left no trace at all)
    const groups = ks.stackLog(SPECTATOR).groups;
    for (const g of groups.slice(-2)) for (const l of g.lines) {
      if (!l.text.includes("No visible effect") && !l.text.includes("No legal target")) continue;
      const k = `${g.id}:${l.id}`; if (scannedLines.has(k)) continue; scannedLines.add(k);
      const r = l.item ? resolvingSource.get(l.item) : undefined;
      const so = r ? after.objects[r.source] : undefined;
      const card = so ? (so.token?.name ?? so.cardName) : "(unknown source)";
      const ab = so ? (ctx.cards(so.cardName)?.kernel?.abilities?.find((a) => a.id === r!.ability) ?? (() => { try { return effectiveView(after, so.id, ctx).abilities.find((a) => a.id === r!.ability); } catch { return undefined; } })()) : undefined; // an ability copied from another card (Sarkhan becoming a copy of a Dragon) is not in its own draft
      // a trigger that opened a decision (scry, surveil, "you may", pick a land to return) shows no log line before it: not a finding; an "up to one target" / "may" ability with nothing to do is normal
      const benign = after.pending?.prompt?.source?.card === card || before.pending?.prompt?.source?.card === card || NOISE.test(ab?.text ?? "") || l.text.includes("No legal target"); // "No legal target": the ability asks for targets ("any number of", "up to") and none exist: normal
      // a granted ability has an internal id ("ga:<granting object>:x"): name the granting card instead of leaking the id
      const granted = /^ga:(#\d+):/.exec(r?.ability ?? "")?.[1];
      const delayedLabel = r?.ability === "delayed" && l.item ? delayedLabels.get(l.item) : undefined;
      const shown = delayedLabel ? `a delayed trigger, ${delayedLabel}` : ab?.text ? ab.text.replace(/\s+/g, " ").slice(0, 140) : r?.ability === "__miracle" ? `the miracle trigger of ${card}` : granted ? `an ability granted by ${after.objects[granted]?.cardName ?? "a card that has left the game"}` : r?.ability ?? "";
      cc.add({ severity: benign ? "info" : "suspicious", detector: benign ? "no_effect_decision" : "no_effect", card, seat: r ? after.objects[r.source]?.controller : undefined, turn: after.turn.number, at: at(), message: `${r?.kind ?? "ability"} resolved with "${l.text.replace(/.$/, "")}": ${shown}`, key: `${r?.kind}|${ab?.text?.slice(0, 80) ?? shown}` });
    }
    for (const v of checkInvariants(after, { cardCounts })) cc.add({ severity: v.severity, detector: "invariant", card: v.card, turn: after.turn.number, at: at(), message: `${v.code}: ${v.message}`, key: v.code });
    tm.checks += performance.now() - tChk;
  }
  if (!ks.gameOver && !reason) reason = total >= MAX_ACTIONS ? "step cap" : "stopped";
  // a mandatory infinite loop ends the game as a draw (CR 104.4b, resolve.ts watchLoop): a rules outcome, not a hang; the pod and seed identify the game
  if (ks.gameOver?.draw && /mandatory infinite loop/i.test(ks.gameOver.reason)) cc.add({ severity: "info", detector: "loop_draw", card: "(game)", turn: turnNo(), at: at(), message: `draw by mandatory infinite loop (pod: ${spec.decks.join(" vs ")}, seed ${spec.seed}): ${ks.gameOver.reason}; battlefield ${ks.state.battlefield.length} objects`, key: "loop_draw" });
  if (reason === "step cap") cc.add({ severity: "error", detector: "stall", card: "(engine)", turn: turnNo(), at: at(), message: `game still running after ${MAX_ACTIONS} actions (turn ${turnNo()})`, key: "step cap" });

  if (capFinding) {
    const ended = !!ks.gameOver || turnNo() !== capTurn;
    cc.add(ended ? { ...capFinding, severity: "info", message: `${capFinding.message}; the turn ended by itself, so this is a long but finite combo (not a loop)` } : { ...capFinding, message: `${capFinding.message}; the turn never ended within ${turnSteps} steps; battlefield now ${ks.state.battlefield.length} objects, stack ${ks.state.stack.length} (a huge and growing battlefield with a long stack = a token explosion that every player must pass through trigger by trigger, as in seed 2006's Scute Swarm; a small one = a loop)` });
  }

  // ---- end of game: trigger audit
  for (const r of audit.rows()) {
    if (!r.audited) continue;
    const idx = audit.firstMetAt(r.card, r.ability);
    if (r.met > 0 && r.fired === 0) cc.add({ severity: "suspicious", detector: "trigger_audit", card: r.card, ...(idx !== undefined ? { at: idx } : {}), message: `HEURISTIC: condition met ${r.met}x per the event log but the trigger never went on the stack: "${r.text}"`, key: `never|${r.ability}` });
    else if (r.fired > 0 && r.met === 0) cc.add({ severity: "info", detector: "trigger_audit", card: r.card, message: `HEURISTIC: triggered ${r.fired}x without a matching event in the audit's simplified model: "${r.text}"`, key: `spurious|${r.ability}` });
  }

  const ms = performance.now() - t0;
  const info: GameInfo = {
    seed: spec.seed, dir: path.basename(spec.dir), decks: spec.decks, finished: !!ks.gameOver, ...(ks.gameOver ? { winner: ks.gameOver.winner ? deckOf[ks.gameOver.winner] : "draw" } : {}),
    reason: ks.gameOver ? ks.gameOver.reason : reason, turns: ks.state.turn.number, actions: ks.recording().steps.length, ms, findings: cc.size, casts, noopCasts, replay: "replay.json"
  };
  const findings: Finding[] = cc.finish(log);
  info.findings = findings.length;
  fs.mkdirSync(spec.dir, { recursive: true });
  const w = (f: string, text: string): void => fs.writeFileSync(path.join(spec.dir, f), text, "utf8");
  try {
    const hashes: Record<string, string> = {};
    for (const d of spec.decks) { try { hashes[slugOf(d)] = draftHash(slugOf(d)); } catch { /* deck folder has another name */ } }
    w("replay.json", JSON.stringify(buildReplayFile(ks, { viewer: "p1", meta: { gameId: ks.gameId, decks: spec.decks, draftHashes: hashes, human: "p1" } })));
  } catch (e) { info.replay = undefined; w("replay-error.txt", String(e)); }
  w("stacklog.txt", stackLogText(ks.stackLog(SPECTATOR).groups));
  w("game.log.txt", log.slice(0, 250000).join("\n") + "\n");
  w("findings.json", JSON.stringify(findings, null, 1));
  w("coverage.json", JSON.stringify(cov));
  w("summary.json", JSON.stringify({ ...info, capHits, activations, aiMs: Math.round(tm.ai), dispatchMs: Math.round(tm.dispatch), detectorMs: Math.round(tm.checks), repro: `npm run kernel:soak -- --games 1 --seed ${spec.seed} --turns ${spec.turns} --no-rotate --decks "${spec.decks.join(";")}"` }, null, 1));
  return info;
}

// ------------------------------------------------------------------------------------------------------------------------------ batch

const args = parseArgs(process.argv.slice(2));
if (args.child) {
  tell(READY); // every import is done: the parent starts its no-progress watchdog now, not at spawn
  const info = playGame(JSON.parse(args.child) as Spec, (turn, actions) => tell(`${BEAT}${turn} ${actions}`));
  process.stdout.write(EV + JSON.stringify({ info } satisfies ChildResult) + "\n");
  process.exit(0);
}

interface RunResult { info: GameInfo; extra?: Finding }

/** One attempt. Three ways to end without a result: the child never said it was ready (startup failure: not a game problem), it went silent for `stallMs` after that (a real hang), or it exited. */
function runChildOnce(spec: Spec, stallMs: number, startupMs: number): Promise<RunResult & { startup?: boolean; tail: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join("node_modules", "vite-node", "vite-node.mjs"), "-c", "vitest.config.ts", "scripts/kernel-soak.ts", "--", "--child", JSON.stringify(spec)], { stdio: ["ignore", "pipe", "pipe"] });
    let done = false, errTail = "", ready = false, turn = 0, actions = 0;
    const t0 = Date.now();
    const base = { seed: spec.seed, dir: path.basename(spec.dir), decks: spec.decks, finished: false, findings: 1, casts: 0, noopCasts: 0 };
    const fail = (why: "hang" | "startup" | "child exited"): void => {
      const stall = why === "hang" ? stallMs : startupMs;
      const info: GameInfo = { ...base, reason: why === "startup" ? "startup failed" : why, turns: turn, actions, ms: Date.now() - t0 };
      const extra: Finding = why === "hang"
        ? { severity: "error", detector: "hang", card: "(engine)", message: `no progress for ${stall} ms after turn ${turn}, action ${actions} (hang inside one engine / AI step); rerun it alone with the repro command`, key: "hang", seed: spec.seed, count: 1 }
        : why === "startup"
          ? { severity: "info", detector: "startup", card: "(runner)", message: `the game process never reported ready within ${startupMs} ms (startup failure under load, not a game problem): ${errTail.replace(/\s+/g, " ").slice(-200) || "no stderr"}`, key: "startup", seed: spec.seed, count: 1 }
          : { severity: "error", detector: "crash", card: "(engine)", message: `game process died: ${errTail.replace(/\s+/g, " ").slice(-300)}`, key: "child exited", seed: spec.seed, count: 1 };
      finish({ info, extra, startup: why === "startup", tail: errTail });
    };
    const finish = (r: RunResult & { startup?: boolean; tail: string }): void => { if (done) return; done = true; clearTimeout(timer); try { child.kill("SIGKILL"); } catch { /* already gone */ } resolve(r); };
    // the watchdog restarts at every sign of life: it measures silence, not how long the game takes (a slow machine plays slowly, it does not hang)
    let timer: ReturnType<typeof setTimeout>;
    const arm = (): void => { clearTimeout(timer); timer = setTimeout(() => fail(ready ? "hang" : "startup"), ready ? stallMs : startupMs); };
    arm();
    child.stderr!.on("data", (b: Buffer) => { errTail = (errTail + b.toString()).slice(-2000); });
    createInterface({ input: child.stdout! }).on("line", (line) => {
      if (line === READY) { ready = true; arm(); }
      else if (line.startsWith(BEAT)) { const [t, a] = line.slice(BEAT.length).split(" ").map(Number); turn = t; actions = a; arm(); }
      else if (line.startsWith(EV)) finish({ info: (JSON.parse(line.slice(EV.length)) as ChildResult).info, tail: errTail });
    });
    child.on("exit", () => setTimeout(() => fail(ready ? "child exited" : "startup"), 200));
  });
}

/** A child that never reported ready is started once more (the machine was busy); a second failure is reported as a startup failure, never as a game hang. */
async function runChild(spec: Spec, stallMs: number, startupMs: number): Promise<RunResult> {
  let r = await runChildOnce(spec, stallMs, startupMs);
  if (r.startup) { process.stderr.write(`seed ${spec.seed}: child never reported ready (${r.tail.replace(/\s+/g, " ").slice(-160) || "no stderr"}); retrying once\n`); r = await runChildOnce(spec, stallMs, startupMs); }
  return r;
}

async function main(): Promise<void> {
  const games = Number(args.games ?? 6), seed = Number(args.seed ?? 1000), turns = Number(args.turns ?? 40), watchdog = Number(args["watchdog-ms"] ?? 300000), startupMs = Number(args["startup-ms"] ?? 120000);
  // default: 2 at most, fewer on a small / nearly full machine (a game child needs ~1 GB of RAM and a core; --jobs overrides)
  const jobs = Math.max(1, Number(args.jobs ?? Math.min(2, Math.max(1, os.cpus().length - 1), Math.max(1, Math.floor(os.freemem() / 2 ** 30)))));
  const poolMode = args.pool !== undefined;
  const podSize = Math.max(2, Number(args.pod ?? 4));
  let decks: string[];
  let pods: string[][] | undefined;
  if (poolMode) {
    // pod rotation: every game draws its decks from the pool (balanced, seeded); --decks / --fourth are ignored
    const wanted = args.pool === "all" || args.pool === "1" ? kernelReadyDecks() : args.pool.split(";").map((d) => d.trim()).filter(Boolean);
    decks = wanted.filter((d) => { try { deckNames(d); return true; } catch (e) { process.stderr.write(`pool: excluding "${d}" (${e instanceof Error ? e.message : String(e)})\n`); return false; } });
    if (decks.length < 2) throw new Error(`pool has ${decks.length} usable deck(s); need at least 2`);
    pods = drawPods(decks, podSize, games, seed);
  } else {
    decks = (args.decks ?? DEFAULT_DECKS.join(";")).split(/[;]/).map((d) => d.trim()).filter(Boolean);
    if (args.fourth) decks.push(args.fourth === "1" ? DEFAULT_FOURTH : args.fourth);
    for (const d of decks) deckNames(d); // fails early on an unknown deck
  }
  const noRotate = !!args["no-rotate"];
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const out = path.resolve(args.out ?? path.join("data", "soak", stamp));
  fs.mkdirSync(out, { recursive: true });
  const wall0 = Date.now();
  const infos: Array<GameInfo | undefined> = new Array(games).fill(undefined);
  const all: Finding[] = [];
  const covs: GameCoverage[] = [];
  const covBySeed = new Map<number, GameCoverage>();
  let next = 0, finished = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = next++;
      if (i >= games) return;
      const rot = pods || noRotate ? 0 : i % decks.length;
      const order = pods ? pods[i] : [...decks.slice(rot), ...decks.slice(0, rot)];
      const dir = path.join(out, `g${String(i + 1).padStart(2, "0")}-s${seed + i}`);
      const r = await runChild({ seed: seed + i, decks: order, turns, dir }, watchdog, startupMs);
      infos[i] = r.info;
      try { all.push(...(JSON.parse(fs.readFileSync(path.join(dir, "findings.json"), "utf8")) as Finding[])); } catch { /* hang / crash: no file */ }
      try { const cv = JSON.parse(fs.readFileSync(path.join(dir, "coverage.json"), "utf8")) as GameCoverage; covs.push(cv); covBySeed.set(seed + i, cv); } catch { /* same */ }
      if (r.extra) all.push(r.extra);
      if (r.info.reason === "hang" || r.info.reason === "child exited" || r.info.reason === "startup failed") r.info.replay = undefined;
      finished++;
      process.stderr.write(`[${finished}/${games}] seed ${r.info.seed}: ${r.info.finished ? `won by ${r.info.winner}` : r.info.reason}, turn ${r.info.turns}, ${r.info.actions} actions, ${(r.info.ms / 1000).toFixed(1)}s, ${r.info.findings} findings\n`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, games) }, worker));
  const wallMs = Date.now() - wall0;
  const list = infos.filter((x): x is GameInfo => !!x);
  const gpm = games / (wallMs / 60000);
  const { markdown, groups } = renderDigest(list, all, covs, {
    header: [
      poolMode
        ? `Run: ${new Date().toISOString()} | pod rotation: pool of ${decks.length} decks, pods of ${Math.min(podSize, decks.length)} | seeds ${seed}..${seed + games - 1} | turn cap ${turns} | jobs ${jobs} | wall ${(wallMs / 1000).toFixed(0)}s (${gpm.toFixed(1)} games/min)`
        : `Run: ${new Date().toISOString()} | decks: ${decks.join(" | ")} | seeds ${seed}..${seed + games - 1} | turn cap ${turns} | jobs ${jobs} | wall ${(wallMs / 1000).toFixed(0)}s (${gpm.toFixed(1)} games/min)`,
      ...(poolMode ? [`Pool: ${decks.join(" | ")}`] : []),
      `Out dir: ${path.relative(process.cwd(), out)} | rerun one game exactly (same pod, same seat order): the \`repro\` line of a finding, or \`npm run kernel:soak -- --games 1 --seed <seed> --turns ${turns} --no-rotate --decks "<decks in seat order, as listed under Games>"\`.`
    ],
    decksOfCard: (card, sd) => { const cv = covBySeed.get(sd); return cv ? Object.keys(cv).filter((d) => cv[d][card]) : []; },
    reproCommand: (g) => `npm run kernel:soak -- --games 1 --seed ${g.seed} --turns ${turns} --no-rotate --decks "${g.decks.join(";")}"`,
    oracle: (c) => ctx.db?.card(c)?.oracle,
    replayPath: (g) => (g.replay ? `npm run kernel:replay -- ${path.relative(process.cwd(), path.join(out, g.dir, g.replay)).replace(/\\/g, "/")}` : undefined)
  });
  fs.writeFileSync(path.join(out, "digest.md"), markdown, "utf8");
  fs.writeFileSync(path.join(out, "batch.json"), JSON.stringify({ games: list, wallMs, decks, seed, turns, ...(pods ? { pool: decks, podSize: Math.min(podSize, decks.length), pods } : {}) }, null, 1), "utf8");
  const c = (sev: string) => groups.reduce((n, g) => n + g.issues.filter((i) => i.severity === sev).length, 0);
  console.log(`\nkernel:soak ${list.length} games in ${(wallMs / 1000).toFixed(0)}s (${gpm.toFixed(1)} games/min), ${list.filter((g) => g.finished).length} finished, ${list.filter((g) => g.reason === "hang").length} hung, ${list.filter((g) => g.reason === "startup failed").length} startup failures`);
  console.log(`issues: ${c("error")} error, ${c("suspicious")} suspicious, ${c("info")} info; top cards: ${groups.slice(0, 6).map((g) => `${g.card} (${g.severity[0].toUpperCase()}${g.issues.length})`).join(", ") || "none"}`);
  console.log(`digest: ${path.relative(process.cwd(), path.join(out, "digest.md"))} (${(markdown.length / 1024).toFixed(1)} KB)`);
  process.exit(0);
}
if (!args.child) void main();
