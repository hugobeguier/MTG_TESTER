// Measures AI attack behaviour at a multiplayer table: every seat is the kernel AI, the seating is rotated so seat order and deck identity separate.
//   npx vite-node -c vitest.config.ts scripts/kernel-ai-targeting.ts -- --games 24 --seed 100 --turns 16 --decks "Aminatou;Saheeli;Meren of Clan Nel Toth Built on my Own;The Ur Dragon"
// Reports (all counted per attacking CREATURE declared at a player defender):
//   - attackers per defender seat / per deck, and the attacker-seat x defender-seat matrix
//   - how much of it went to the LEADER (strongest opponent of the attacker by kernel/ai/threat.ts at declaration time), to the TRAILING player (the weakest one) and to the rest
//   - concentration = the largest share any single player received (1/3 would be perfectly even at a four-player table)
//   - restraint: attackers declared / attackers that could have been (the AI only attacks when it is worth it), declarations with nobody attacking
//   - the table ledger totals (attackers, combat damage, spells / abilities that targeted a player, per "from>to") and the end of each game (turn, living players, life)
import { KernelSession } from "../src/kernel/integration/kernelSession";
import { ctx, deckNames } from "../src/kernel/integration/testgame";
import { chooseAiAction, freshMemory, type AiMemory } from "../src/components/game/kernelAi";
import { freshLedger, observeTable } from "../src/kernel/ai/table";
import { threatTable } from "../src/kernel/ai/threat";
import type { PlayerId } from "../src/kernel/engine/types";

const argv = process.argv.slice(2); const args: Record<string, string> = {};
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--") && argv[i + 1] && !argv[i + 1].startsWith("--")) { args[argv[i].slice(2)] = argv[i + 1]; i++; }
const games = Number(args.games ?? 6), seed = Number(args.seed ?? 100), turns = Number(args.turns ?? 12);
const decks = (args.decks ?? "Aminatou;Saheeli;Meren of Clan Nel Toth Built on my Own").split(/;/).map((d) => d.trim()).filter(Boolean);
const bySeat: number[] = decks.map(() => 0), byDeck: Record<string, number> = {};
let planeswalker = 0, totalAtt = 0, legalAtt = 0, decl = 0, emptyDecl = 0, atLeader = 0, atTrailing = 0, atMiddle = 0, twoOpp = 0;
const matrix: number[][] = decks.map(() => decks.map(() => 0));
const totals = { attackers: {} as Record<string, number>, damage: {} as Record<string, number>, targeted: {} as Record<string, number> };
const concentrationPerGame: number[] = [];
const ends: string[] = [];
let refusedDecl = 0; const refusedWhy: string[] = [];
let finished = 0, sumTurn = 0, sumAlive = 0, sumLife = 0, sumLifeN = 0;
const t0 = Date.now();
for (let g = 0; g < games; g++) {
  const rot = g % decks.length; const order = [...decks.slice(rot), ...decks.slice(0, rot)];
  const players = order.map((d, i) => { const { cards, commander } = deckNames(d); return { id: `p${i + 1}`, name: d, deck: cards, ...(commander ? { commander } : {}), kind: "agent" as const }; });
  const ks = KernelSession.fromDecks({ ctx, decks: players, seed: seed + g, startPhase: "precombat_main" });
  const mem: Record<string, AiMemory> = {}; let memTurn = -1, steps = 0;
  const table = freshLedger(); // one ledger for the whole table, like the controller's shared memory
  const gameAtt: number[] = decks.map(() => 0);
  while (!ks.gameOver && steps++ < 30000 && ks.state.turn.number <= turns) {
    const s = ks.state;
    if (memTurn !== s.turn.number) { for (const k of Object.keys(mem)) mem[k] = freshMemory(mem[k]); memTurn = s.turn.number; }
    const actor = ks.actor; if (!actor) break;
    mem[actor] ??= { banned: new Set() };
    mem[actor].table = table;
    observeTable(table, s);
    const acts = ks.legal(actor);
    const action = chooseAiAction(acts, s, ctx, actor, mem[actor]);
    if (!action) break;
    let count: (() => void) | undefined; // counted only when the engine accepted the declaration
    const tt = action.type === "declareAttackers" ? threatTable(s, ctx, actor as PlayerId) : undefined;
    if (action.type === "declareAttackers" && tt) count = () => {
      const a = Number(actor.slice(1)) - 1;
      const first = acts.find((x) => x.kind === "declareAttackers");
      legalAtt += first?.attackers?.length ?? 0;
      decl++;
      if (!action.attackers.length) emptyDecl++;
      for (const at of action.attackers) {
        totalAtt++;
        const di = players.findIndex((p) => p.id === at.defender);
        if (di < 0) { planeswalker++; continue; }
        bySeat[di]++; byDeck[players[di].name] = (byDeck[players[di].name] ?? 0) + 1; matrix[a][di]++; gameAtt[di]++;
        if (tt.ranking.length >= 3) { if (at.defender === tt.ranking[0]) atLeader++; else if (at.defender === tt.ranking[tt.ranking.length - 1]) atTrailing++; else atMiddle++; }
        else twoOpp++;
      }
    };
    const res = ks.dispatch(actor, action);
    if (res.ok) count?.();
    if (!res.ok && action.type === "declareAttackers") { refusedDecl++; if (refusedWhy.length < 5) refusedWhy.push(`game ${g + 1} ${actor}: ${res.error?.code} ${res.error?.message} :: ${JSON.stringify(action.attackers)}`); if (refusedDecl > 5 && ks.state.combat?.expect) break; }
    if (!res.ok) { const pass = acts.find((x) => x.kind === "passPriority")?.action ?? { type: "passPriority" as const, player: actor as PlayerId }; if (ks.state.pending) break; ks.dispatch(actor, pass); }
  }
  observeTable(table, ks.state);
  for (const k of ["attackers", "damage", "targeted"] as const) for (const [key, n] of Object.entries(table.totals[k])) totals[k][key] = (totals[k][key] ?? 0) + n;
  const gt = gameAtt.reduce((x, y) => x + y, 0);
  if (gt >= 4) concentrationPerGame.push(Math.max(...gameAtt) / gt);
  const alive = ks.state.players.filter((p) => !p.hasLost);
  sumTurn += ks.state.turn.number; sumAlive += alive.length; for (const p of alive) { sumLife += p.life; sumLifeN++; }
  if (ks.gameOver) finished++;
  ends.push(`${order.join(">")}: t${ks.state.turn.number} alive ${alive.map((p) => `${p.id}:${p.life}`).join(",")}${ks.gameOver ? ` WIN ${ks.gameOver.winner}` : ""}`);
  process.stderr.write(`game ${g + 1}/${games} order ${order.join(">")} turn ${ks.state.turn.number}\n`);
}
const pct = (n: number, d: number): string => (d ? (100 * n / d).toFixed(1) + "%" : "-");
const seatTotal = bySeat.reduce((a, b) => a + b, 0);
console.log(`decks ${decks.join(" | ")} games ${games} turns<=${turns} seed ${seed} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
console.log(`attackers declared at each seat (p1..): ${JSON.stringify(bySeat)} (non-player defenders ${planeswalker}, total ${totalAtt}); max seat share ${pct(Math.max(...bySeat), seatTotal)}`);
console.log(`attackers declared at each deck: ${JSON.stringify(byDeck)}`);
console.log(`attacker seat x defender seat matrix: ${JSON.stringify(matrix)}`);
console.log(`share of attackers (declarers with 3+ opponents) at the LEADER ${pct(atLeader, atLeader + atTrailing + atMiddle)}, at the TRAILING player ${pct(atTrailing, atLeader + atTrailing + atMiddle)}, at the middle ${pct(atMiddle, atLeader + atTrailing + atMiddle)} (counted ${atLeader + atTrailing + atMiddle}, fewer-opponent declarations ${twoOpp})`);
console.log(`concentration (largest share on one player, per game, mean over ${concentrationPerGame.length} games with 4+ attackers): ${concentrationPerGame.length ? (concentrationPerGame.reduce((a, b) => a + b, 0) / concentrationPerGame.length).toFixed(2) : "-"}`);
console.log(`restraint: attackers declared ${totalAtt} of ${legalAtt} able (${pct(totalAtt, legalAtt)}); attack declarations ${decl}, with nobody attacking ${emptyDecl} (${pct(emptyDecl, decl)})`);
console.log(`ledger totals: ${JSON.stringify(totals)}`);
console.log(`games finished ${finished}/${games}, mean last turn ${(sumTurn / games).toFixed(1)}, mean living players at the end ${(sumAlive / games).toFixed(2)}, mean life of the living ${(sumLife / Math.max(1, sumLifeN)).toFixed(1)}`);
console.log(`refused attack declarations: ${refusedDecl}`);
for (const w of refusedWhy) console.log(`  ${w}`);
if (args.ends) console.log(ends.join("\n"));
process.exit(0);
