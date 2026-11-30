// Kernel PROMPT audit: what a human (and a friend on multiplayer) is SHOWN when the kernel asks them something, checked unattended (ZERO LLM calls).
//
//   npm run kernel:prompt-audit -- [--games 6] [--seed 1000] [--turns 30] [--pool all|"A;B;C;D"] [--pod 4] [--decks "A;B;C"] [--no-rotate] [--jobs 1] [--watchdog-ms 300000] [--out dir]
//   npm run kernel:prompt-audit -- --cards "Lim-Dul's Vault;Cultivate"        scenarios: the card in the human's hand / on the battlefield, lots of mana, targets around
//   npm run kernel:prompt-audit -- --deck "Aminatou"                          scenarios for every non-land card of a deck
//
// Seat p1 is a scripted HUMAN driven through KernelGameController (the table's own data path and entry points: decision view, board pick, payment banner, declarations,
// priority explain); the other seats are kernel AI as in the soak. Every distinct prompt is recorded and quality-checked (leaks of internal ids, yes/no without the cards
// they are about, empty instructions, ...). Output: data/soak/prompt-<timestamp>/{gallery.html, digest.md, batch.json, <unit>/{prompts.json, summary.json, replay.json}}.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { drawPods } from "../src/kernel/soak/pods";
import { ctx, deckNames } from "../src/kernel/integration/testgame";
import { PromptBook } from "../src/kernel/promptaudit/book";
import { coverageRows, promptReasons } from "../src/kernel/promptaudit/coverage";
import { renderDigest } from "../src/kernel/promptaudit/digest";
import { renderGallery } from "../src/kernel/promptaudit/gallery";
import { imageOf, packDeck, readyDecks, decksWith } from "../src/kernel/promptaudit/packs";
import { checkEnv, playUnit, unitName, type Unit, type UnitResult } from "../src/kernel/promptaudit/runner";

const READY = "@@ready", BEAT = "@@hb ", START = "@@unit ", DONE = "@@done ";
const tell = (line: string): void => { try { fs.writeSync(1, `${line}\n`); } catch { /* parent gone */ } };

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) { const n = argv[i + 1]; if (n !== undefined && !n.startsWith("--")) { out[argv[i].slice(2)] = n; i++; } else out[argv[i].slice(2)] = "1"; }
  return out;
}
const slugOf = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const args = parseArgs(process.argv.slice(2));

// ------------------------------------------------------------------ child: play the given units one after the other
if (args.child) {
  tell(READY);
  const units = JSON.parse(args.child) as Unit[];
  units.forEach((u, i) => {
    tell(`${START}${i}`);
    try { playUnit(u, (turn, steps) => tell(`${BEAT}${turn} ${steps}`)); tell(`${DONE}${i} ok`); }
    catch (e) { tell(`${DONE}${i} error ${String(e instanceof Error ? e.stack ?? e.message : e).replace(/\s+/g, " ").slice(0, 400)}`); }
  });
  process.exit(0);
}

// ------------------------------------------------------------------ parent
interface Outcome { unit: Unit; ok: boolean; problem?: string }

/** One child for a chunk of units. A unit that hangs (no heartbeat for stallMs) or kills the child is reported and the rest of the chunk is re-run in a fresh child. */
async function runChunk(units: Unit[], stallMs: number, startupMs: number, done: (o: Outcome) => void): Promise<void> {
  let remaining = [...units];
  let startupRetries = 0;
  while (remaining.length) {
    const batch = remaining;
    const finishedHere = new Set<number>();
    let current = -1, err = "", ready = false, ended: string | undefined;
    await new Promise<void>((resolve) => {
      const child = spawn(process.execPath, [path.join("node_modules", "vite-node", "vite-node.mjs"), "-c", "vitest.config.ts", "scripts/kernel-prompt-audit.ts", "--", "--child", JSON.stringify(batch)], { stdio: ["ignore", "pipe", "pipe"] });
      let timer: ReturnType<typeof setTimeout>;
      const finish = (why?: string): void => { if (ended !== undefined) return; ended = why ?? "exit"; clearTimeout(timer); try { child.kill("SIGKILL"); } catch { /* gone */ } resolve(); };
      const arm = (): void => { clearTimeout(timer); timer = setTimeout(() => finish(ready ? "hang" : "startup"), ready ? stallMs : startupMs); };
      arm();
      child.stderr!.on("data", (b: Buffer) => { err = (err + b.toString()).slice(-2000); });
      createInterface({ input: child.stdout! }).on("line", (line) => {
        arm();
        if (line === READY) ready = true;
        else if (line.startsWith(START)) current = Number(line.slice(START.length));
        else if (line.startsWith(DONE)) { const [idx, status, ...rest] = line.slice(DONE.length).split(" "); const i = Number(idx); finishedHere.add(i); done({ unit: batch[i], ok: status === "ok", ...(status === "ok" ? {} : { problem: `the unit threw: ${rest.join(" ")}` }) }); if (finishedHere.size === batch.length) finish("all done"); }
      });
      child.on("exit", () => setTimeout(() => finish("exit"), 200));
    });
    if (finishedHere.size === batch.length) return;
    // the child ended early: blame the unit it was playing, retry the ones it never reached
    if (!ready && ended === "startup") { if (startupRetries++ < 1) continue; for (const [i, u] of batch.entries()) if (!finishedHere.has(i)) done({ unit: u, ok: false, problem: `the child never reported ready (${err.replace(/\s+/g, " ").slice(-160) || "no stderr"})` }); return; }
    const bad = current >= 0 && !finishedHere.has(current) ? current : batch.findIndex((_, i) => !finishedHere.has(i));
    done({ unit: batch[bad], ok: false, problem: ended === "hang" ? `no progress for ${stallMs} ms (hang inside one engine / policy step)` : `the game process died: ${err.replace(/\s+/g, " ").slice(-300)}` });
    remaining = batch.filter((_, i) => !finishedHere.has(i) && i !== bad);
  }
}

async function main(): Promise<void> {
  const turns = Number(args.turns ?? 30), seed = Number(args.seed ?? 1000), watchdog = Number(args["watchdog-ms"] ?? 300000), startupMs = Number(args["startup-ms"] ?? 120000);
  const jobs = Math.max(1, Number(args.jobs ?? Math.min(2, Math.max(1, os.cpus().length - 1), Math.max(1, Math.floor(os.freemem() / 2 ** 30)))));
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const out = path.resolve(args.out ?? path.join("data", "soak", `prompt-${stamp}`));
  fs.mkdirSync(out, { recursive: true });
  const wall0 = Date.now();

  // ---- what to run
  const units: Unit[] = [];
  let header: string[];
  let poolDecks: string[] = [];
  const scenarioCards: string[] = [];
  if (args.cards || args.deck) {
    if (args.deck) {
      const d = packDeck(args.deck.trim());
      if (!d) throw new Error(`no ready pack for deck "${args.deck}" (known: ${readyDecks().join(", ")})`);
      for (const c of d.cards) if (!scenarioCards.includes(c.name) && ctx.cards(c.name) && !ctx.cards(c.name)!.types.includes("land")) scenarioCards.push(c.name);
    }
    for (const n of (args.cards ?? "").split(";").map((x) => x.trim()).filter(Boolean)) { if (!ctx.cards(n)) throw new Error(`unknown card "${n}"`); if (!scenarioCards.includes(n)) scenarioCards.push(n); }
    scenarioCards.forEach((card, i) => {
      const def = ctx.cards(card)!;
      const permanent = def.types.some((x) => ["creature", "artifact", "enchantment", "planeswalker", "battle"].includes(x));
      const variants: Array<"hand" | "board"> = permanent ? ["hand", "board"] : ["hand"];
      for (const variant of variants) units.push({ kind: "scenario", seed: seed + i, card, variant, turns: Number(args.turns ?? 4), dir: path.join(out, `s${String(i + 1).padStart(3, "0")}-${slugOf(card)}-${variant}`) });
    });
    poolDecks = [...new Set(scenarioCards.flatMap((c) => decksWith(c)))];
    header = [`Run: ${new Date().toISOString()} | scenario mode: ${scenarioCards.length} card(s), ${units.length} scenario(s) | turn cap ${args.turns ?? 4} | jobs ${jobs}`];
  } else {
    const games = Number(args.games ?? 6), podSize = Math.max(2, Number(args.pod ?? 4));
    let pods: string[][];
    if (args.decks) {
      const order = args.decks.split(";").map((d) => d.trim()).filter(Boolean);
      for (const d of order) deckNames(d);
      pods = Array.from({ length: games }, (_, i) => (args["no-rotate"] ? order : [...order.slice(i % order.length), ...order.slice(0, i % order.length)]));
      poolDecks = order;
    } else {
      const wanted = !args.pool || args.pool === "all" || args.pool === "1" ? readyDecks() : args.pool.split(";").map((d) => d.trim()).filter(Boolean);
      poolDecks = wanted.filter((d) => { try { deckNames(d); return true; } catch (e) { process.stderr.write(`pool: excluding "${d}" (${e instanceof Error ? e.message : String(e)})\n`); return false; } });
      if (poolDecks.length < 2) throw new Error(`pool has ${poolDecks.length} usable deck(s); need at least 2`);
      pods = drawPods(poolDecks, podSize, games, seed);
    }
    pods.forEach((decks, i) => units.push({ kind: "game", seed: seed + i, decks, turns, dir: path.join(out, `g${String(i + 1).padStart(2, "0")}-s${seed + i}`) }));
    header = [`Run: ${new Date().toISOString()} | ${games} games, human = seat p1 (a scripted player), pods of ${Math.min(podSize, poolDecks.length)} from a pool of ${poolDecks.length} decks | seeds ${seed}..${seed + games - 1} | turn cap ${turns} | jobs ${jobs}`, `Pool: ${poolDecks.join(" | ")}`];
  }

  // ---- run (chunks: one game per child; up to 8 scenarios per child)
  const chunkSize = units[0]?.kind === "scenario" ? 8 : 1;
  const chunks: Unit[][] = [];
  for (let i = 0; i < units.length; i += chunkSize) chunks.push(units.slice(i, i + chunkSize));
  const book = new PromptBook(checkEnv);
  const results: UnitResult[] = [];
  const failures: Array<{ unit: Unit; problem: string }> = [];
  let next = 0, finished = 0;
  const onDone = (o: Outcome): void => {
    finished++;
    if (o.ok) {
      try { const r = JSON.parse(fs.readFileSync(path.join(o.unit.dir, "prompts.json"), "utf8")) as UnitResult; results.push(r); book.merge(r.records); process.stderr.write(`[${finished}/${units.length}] ${r.unit}: ${r.reason}, turn ${r.turns}, ${r.actions} actions, ${(r.ms / 1000).toFixed(1)}s, ${r.records.length} prompts\n`); return; }
      catch (e) { o.ok = false; o.problem = `result file unreadable: ${String(e).slice(0, 100)}`; }
    }
    failures.push({ unit: o.unit, problem: o.problem ?? "failed" });
    process.stderr.write(`[${finished}/${units.length}] ${unitName(o.unit)}: FAILED ${o.problem}\n`);
  };
  const worker = async (): Promise<void> => { for (;;) { const i = next++; if (i >= chunks.length) return; await runChunk(chunks[i], watchdog, startupMs, onDone); } };
  await Promise.all(Array.from({ length: Math.min(jobs, chunks.length) }, worker));
  const wallMs = Date.now() - wall0;

  // ---- reports
  const reproOf = (u: UnitResult): string | undefined => (u.kind === "game" ? `npm run kernel:prompt-audit -- --games 1 --seed ${u.seed} --turns ${turns} --no-rotate --decks "${(u.decks ?? []).join(";")}"` : `npm run kernel:prompt-audit -- --cards "${u.card}" --seed ${u.seed}`);
  const decks = poolDecks.map((d) => { const p = packDeck(d); return { deck: d, cards: [...(p?.cards.map((c) => c.name) ?? []), ...(p?.commander ? [p.commander] : [])] }; });
  const only = new Set(scenarioCards);
  const coverage = coverageRows({
    reasonsOf: (card) => (only.size && !only.has(card) ? [] : promptReasons(ctx.cards(card)?.kernel)),
    decks, humanDecks: new Set(results.map((r) => r.deck).filter((d): d is string => !!d)),
    prompted: new Set(results.flatMap((r) => r.prompted)), seen: new Set(results.flatMap((r) => r.seen)), used: new Set(results.flatMap((r) => r.used))
  });
  fs.writeFileSync(path.join(out, "coverage.json"), JSON.stringify(coverage, null, 1), "utf8");
  for (const f of failures) results.push({ unit: unitName(f.unit), kind: f.unit.kind, seed: f.unit.seed, reason: "FAILED", turns: 0, actions: 0, ms: 0, records: [], issues: [{ card: f.unit.kind === "scenario" ? f.unit.card : "(engine)", message: f.problem, seed: f.unit.seed, turn: 0, unit: unitName(f.unit) }], prompted: [], seen: [], used: [], ...(f.unit.kind === "game" ? { decks: f.unit.decks, deck: f.unit.decks[0] } : {}) });
  header.push(`Wall ${(wallMs / 1000).toFixed(0)}s | out ${path.relative(process.cwd(), out)}`);
  fs.writeFileSync(path.join(out, "digest.md"), renderDigest({ header, book, units: results, coverage, reproOf }), "utf8");
  fs.writeFileSync(path.join(out, "gallery.html"), renderGallery(book, { title: "Kernel prompt gallery", header, imageOf }), "utf8");
  fs.writeFileSync(path.join(out, "batch.json"), JSON.stringify({ units: results.map(({ records: _r, ...r }) => r), wallMs, turns, seed, pool: poolDecks, prompts: book.list().map(({ html: _h, ...r }) => r) }, null, 1), "utf8");

  const all = book.list().flatMap((r) => r.findings);
  const n = (s: string): number => all.filter((f) => f.severity === s).length;
  console.log(`\nkernel:prompt-audit ${results.length} unit(s) in ${(wallMs / 1000).toFixed(0)}s, ${failures.length} failed; ${book.list().length} distinct prompts, ${book.byCard().length} cards; findings: ${n("error")} error, ${n("warn")} warn, ${n("info")} info`);
  console.log(`gallery: ${path.relative(process.cwd(), path.join(out, "gallery.html"))}`);
  console.log(`digest:  ${path.relative(process.cwd(), path.join(out, "digest.md"))}`);
  process.exit(0);
}
void main();
