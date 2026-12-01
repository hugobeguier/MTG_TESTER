// Soak-test per-card trigger audit. HEURISTIC, deliberately simple: for each triggered ability of a drafted permanent that is on the battlefield, count
//   met   = log events that look like the trigger's condition (same event kind, subject controller / card types / "another" / token, as far as the draft states them)
//   fired = `trigger_on_stack` events the engine really produced for that ability
// "met > 0 and fired = 0" = the engine may be missing a trigger (or an intervening-if / replacement / Torpor Orb-like effect legitimately stopped it); "fired > 0 and
// met = 0" is only informational (the audit does not model alsoOn, nth, batches, ...). Abilities whose condition uses anything the audit does not model are
// listed as unaudited and never flagged. Pure: it reads the state and the full events of each action; no fs.
import type { Ability, ObjectFilter, PlayerRef } from "../schema";
import type { EngineContext, GameEvent, GameState, ObjId } from "../engine/types";
import { effectiveView } from "../engine/legal";

interface Stat { card: string; ability: string; text: string; met: number; fired: number; audited: boolean; firstMetAt?: number }
export interface AuditRow { card: string; ability: string; text: string; met: number; fired: number; /** false = the audit does not model this condition: never flag it */ audited: boolean }

const FILTER_KEYS = new Set(["types", "notTypes", "controller", "another", "token"]);
/** trigger event name -> the engine event type that records it, and where the acting player / object are */
const EVENT_MAP: Record<string, { type: string; player: "player" | "controller" | "owner"; obj?: "id" }> = {
  etb: { type: "etb", player: "player", obj: "id" },
  dies: { type: "dies", player: "player", obj: "id" },
  cast: { type: "cast", player: "player", obj: "id" },
  draw: { type: "draw", player: "player" },
  gain_life: { type: "life_gain", player: "player" },
  lose_life: { type: "life_loss", player: "player" },
  token_created: { type: "token_created", player: "player", obj: "id" },
  discard: { type: "discard", player: "player", obj: "id" },
  sacrifice: { type: "sacrificed", player: "player", obj: "id" },
  mill: { type: "mill", player: "player", obj: "id" }
};
const PLAYER_SUBJECTS = new Set(["you", "opponent", "each_opponent", "each_player"]);

export class TriggerAudit {
  private readonly stats = new Map<string, Stat>();
  private readonly unaudited = new Set<string>();
  constructor(private readonly ctx: EngineContext) {}

  private abilitiesOf(cardName: string): Ability[] { return this.ctx.cards(cardName)?.kernel?.abilities ?? []; }

  /** call after every accepted action with the state AFTER it and that action's full events; `at` = the log index of the action (for the excerpt) */
  observe(s: GameState, events: readonly GameEvent[], at: number): void {
    // what fired. A trigger removed for lack of a legal target ("trigger_removed", no ability id) also counts: the engine saw it
    const removed = new Set(events.filter((e) => e.type === "trigger_removed").map((e) => e.source as string));
    for (const ev of events) {
      if (ev.type !== "trigger_on_stack" || typeof ev.source !== "string" || typeof ev.ability !== "string") continue;
      const st = this.stat(s, ev.source, ev.ability);
      if (st) st.fired += typeof ev.count === "number" ? ev.count : 1; // a batch of identical triggers is one stack item standing for `count`
    }
    // what was met: for every audited ability of every battlefield permanent (plus the dying / leaving permanent itself)
    // a trigger that waited behind a decision (ordering several triggers, another trigger's target) is removed in a LATER action than the one that met its condition:
    // credit it to the earlier "met" of that card (otherwise the audit says "the trigger never went on the stack" although the engine saw it and found no legal target)
    for (const src of removed) {
      const o = s.objects[src];
      if (!o || o.token) continue;
      const open = [...this.stats.values()].find((st) => st.card === o.cardName && st.met > st.fired && /\btarget\b/i.test(st.text));
      if (open) open.fired++;
    }
    const interesting = events.filter((e) => EVENT_MAP[evName(e)] !== undefined || false);
    if (!interesting.length) return;
    const sources = new Set<ObjId>(s.battlefield);
    for (const ev of events) if ((ev.type === "dies" || ev.type === "leaves") && typeof ev.id === "string") sources.add(ev.id);
    for (const src of sources) {
      const o = s.objects[src];
      if (!o || o.token) continue; // tokens carry their abilities in the token def: not audited
      for (const ab of this.abilitiesOf(o.cardName)) {
        if (ab.kind !== "triggered" || !ab.trigger) continue;
        if (ab.zone && ab.zone !== "battlefield") continue; // a zone-restricted trigger (Bloodghast's landfall works from the GRAVEYARD) cannot fire from the battlefield: it is not audited here
        const map = EVENT_MAP[ab.trigger.event];
        const key = `${o.cardName}:${ab.id}`;
        if (!map || !this.simple(ab)) { this.unaudited.add(key); continue; }
        for (const ev of events) {
          if (ev.type !== map.type) continue;
          // a dying permanent still "sees" its own dies trigger; every other event needs the source on the battlefield after the action
          if (o.zone !== "battlefield" && !(ev.type === "dies" && ev.id === src)) continue;
          // the game ended in this very action (the last creature died to the lethal combat damage): its trigger can never be put on the stack
          if (s.gameOver && events.some((e) => e.type === "game_over")) continue;
          // Elesh Norn, Mother of Machines: "Permanents entering don't cause abilities of permanents your opponents control to trigger" (their own enters-triggers included)
          if (ev.type === "etb" && this.etbSuppressed(s, o.controller)) continue;
          if (this.matches(s, ab, o.controller, src, ev, map)) {
            // an Imprisoned-in-the-Moon / Pacifism-style "loses all abilities" permanent has no such trigger any more: the engine rightly never fires it
            if (o.zone === "battlefield" && !this.hasAbility(s, src, ab.id)) continue;
            const st = this.stat(s, src, ab.id);
            if (st) { st.met++; if (removed.has(src)) st.fired++; st.firstMetAt ??= at; }
          }
        }
      }
    }
  }

  /** a permanent an opponent of `ctrl` controls says entering permanents don't make `ctrl`'s permanents trigger (scripted handler suppress_opponent_etb) */
  private etbSuppressed(s: GameState, ctrl: string): boolean {
    return s.battlefield.some((id) => {
      const o = s.objects[id];
      return !!o && !o.token && o.controller !== ctrl && this.abilitiesOf(o.cardName).some((a) => (a as { scripted?: { handler?: string } }).scripted?.handler === "suppress_opponent_etb");
    });
  }

  private hasAbility(s: GameState, src: ObjId, abilityId: string): boolean {
    try { return effectiveView(s, src, this.ctx).abilities.some((a) => a.id === abilityId); } catch { return true; }
  }

  private simple(ab: Ability): boolean {
    const t = ab.trigger!;
    if (t.interveningIf || t.nth || t.batch || t.alsoOn?.length || t.minCount || t.alone || t.fromZone || t.toZone || t.notFromZone || t.damageSource || t.toPlayer || t.spellTargets || t.defender || t.whose) return false;
    const sub = t.subject;
    if (sub === undefined) return false;
    if (typeof sub === "string") return sub === "self" || PLAYER_SUBJECTS.has(sub);
    return Object.keys(sub).every((k) => FILTER_KEYS.has(k));
  }

  private matches(s: GameState, ab: Ability, ctrl: string, src: ObjId, ev: GameEvent, map: { player: string; obj?: string }): boolean {
    const sub = ab.trigger!.subject!;
    const actor = ev[map.player] as string | undefined;
    if (typeof sub === "string") {
      if (sub === "self") return ev.id === src;
      return playerOk(sub as PlayerRef, actor, ctrl);
    }
    const f = sub as ObjectFilter;
    const id = map.obj ? (ev[map.obj] as string | undefined) : undefined;
    if (!id) return false;
    if (f.another && id === src) return false;
    const eo = s.objects[id];
    if (f.controller === "you" && actor !== ctrl) return false;
    if (f.controller === "opponent" && (actor === ctrl || actor === undefined)) return false;
    const isToken = eo ? !!eo.token : ev.type === "token_created" || !!(ev.lki as { token?: boolean } | undefined)?.token; // a dead token no longer exists as an object: its last-known info says it was one
    if (f.token === true && !isToken) return false;
    if (f.token === false && isToken) return false;
    const types = eo ? (eo.token?.types ?? this.ctx.cards(eo.cardName)?.types ?? []).map((t) => t.toLowerCase()) : ((ev.lki as { types?: string[] } | undefined)?.types ?? []).map((t) => t.toLowerCase());
    if (f.types?.length && !f.types.every((t) => types.includes(t.toLowerCase()))) return false;
    if (f.notTypes?.some((t) => types.includes(t.toLowerCase()))) return false;
    return true;
  }

  private stat(s: GameState, src: ObjId, ability: string): Stat | undefined {
    const o = s.objects[src];
    if (!o || o.token) return undefined;
    const key = `${o.cardName}:${ability}`;
    let st = this.stats.get(key);
    if (!st) {
      const ab = this.abilitiesOf(o.cardName).find((a) => a.id === ability);
      if (!ab) return undefined;
      st = { card: o.cardName, ability, text: ab.text.replace(/\s+/g, " ").slice(0, 160), met: 0, fired: 0, audited: !!ab.trigger && !!EVENT_MAP[ab.trigger.event] && this.simple(ab) };
      this.stats.set(key, st);
    }
    return st;
  }

  rows(): AuditRow[] { return [...this.stats.values()].map(({ card, ability, text, met, fired, audited }) => ({ card, ability, text, met, fired, audited })); }
  firstMetAt(card: string, ability: string): number | undefined { return this.stats.get(`${card}:${ability}`)?.firstMetAt; }
}

const evName = (e: GameEvent): string => {
  for (const [k, v] of Object.entries(EVENT_MAP)) if (v.type === e.type) return k;
  return "";
};

function playerOk(ref: PlayerRef, actor: string | undefined, ctrl: string): boolean {
  if (!actor) return false;
  if (ref === "you") return actor === ctrl;
  if (ref === "opponent" || ref === "each_opponent") return actor !== ctrl;
  return true;
}
