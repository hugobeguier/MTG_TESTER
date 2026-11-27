// Per-seat PERSONALITY of the kernel AI (pure, deterministic): so the AI seats of one table do not all play the same way. The kind comes from the game seed and the seat's
// place in the seat list (rotated by the seed, so any four seats get four different kinds and a different game rotates them), and stays the same for the whole game.
// The numbers scale the attack decisions in attack.ts (how big a gain must be before the AI attacks at all, how much a grudge or a kill counts, how much it spreads).
import type { GameState, PlayerId } from "../engine/types";

export type PersonalityKind = "aggro" | "builder" | "opportunist" | "balanced";

export interface Personality {
  kind: PersonalityKind;
  /** multiplies the gain an attacker needs before it goes (low = attacks readily, high = builds first) */
  attackThreshold: number;
  /** multiplies the grudge bonus toward whoever hurt this seat */
  grudge: number;
  /** multiplies the bonus for a lethal / near-lethal attack on a player */
  kill: number;
  /** multiplies the penalty for piling on a player already under attack */
  spread: number;
  /** how much a weakly defended player attracts (few untapped blockers) */
  weakDefence: number;
}

const KINDS: PersonalityKind[] = ["aggro", "builder", "opportunist", "balanced"];

const TABLE: Record<PersonalityKind, Omit<Personality, "kind">> = {
  aggro: { attackThreshold: 0.6, grudge: 1.0, kill: 1.2, spread: 0.7, weakDefence: 0.1 },
  builder: { attackThreshold: 1.6, grudge: 0.6, kill: 0.9, spread: 1.2, weakDefence: 0 },
  opportunist: { attackThreshold: 1.0, grudge: 0.8, kill: 1.5, spread: 1.0, weakDefence: 0.25 },
  balanced: { attackThreshold: 1.0, grudge: 1.0, kill: 1.0, spread: 1.0, weakDefence: 0.05 }
};

/** FNV-1a 32 bit */
export function hash32(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Stable pseudo-random number in [0,1) from a string: the tie-break between equally attractive targets (never the seat order, which always favoured seat 0). */
export function hash01(key: string): number { return (hash32(key) % 100000) / 100000; }

export function personalityKind(state: Pick<GameState, "seed" | "players">, seat: PlayerId): PersonalityKind {
  const idx = Math.max(0, state.players.findIndex((p) => p.id === seat));
  return KINDS[(hash32(`personality:${state.seed}`) + idx) % KINDS.length];
}

export function personalityOf(state: Pick<GameState, "seed" | "players">, seat: PlayerId): Personality {
  const kind = personalityKind(state, seat);
  return { kind, ...TABLE[kind] };
}
