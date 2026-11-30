// Soak pod rotation: which decks sit at the table in each game of a batch. Pure and deterministic from the base seed.
// Coverage-aware: every game picks the decks that have appeared least so far in the batch (ties broken by a seeded PRNG), so a long batch touches every deck about equally.
// Prefix-stable: the pods of games 0..k-1 do not depend on how many games the batch has.

/** small seeded PRNG (mulberry32) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(xs: readonly T[], rng: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * Pods for `games` games: game i (seed baseSeed + i) seats `min(size, pool.length)` DIFFERENT decks, in seat order (p1 first).
 * A deck never appears twice in one pod (a pool smaller than the pod just gives a smaller pod).
 */
export function drawPods(pool: readonly string[], size: number, games: number, baseSeed: number): string[][] {
  const uniq = [...new Set(pool)];
  const n = Math.min(size, uniq.length);
  const used = new Map<string, number>(uniq.map((d) => [d, 0]));
  const pods: string[][] = [];
  for (let i = 0; i < games; i++) {
    const rng = mulberry32((baseSeed + i) * 2654435761 + 12345);
    // shuffle first so the (stable) sort breaks ties randomly but reproducibly; fewest appearances first
    const order = shuffled(uniq, rng).sort((a, b) => used.get(a)! - used.get(b)!);
    const pod = shuffled(order.slice(0, n), rng); // seat order is seeded too
    for (const d of pod) used.set(d, used.get(d)! + 1);
    pods.push(pod);
  }
  return pods;
}
