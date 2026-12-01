// Keywords the engine implements by SYNTHESISING the abilities the rules text stands for (kernel step 8).
// A printed `keyword: {name}` ability, or a keyword granted by a static effect (grantKeyword in layers.ts), brings the abilities below along.
// Their ids start with "kw:" so core.moveObject remembers them in `leftWith` (a creature that dies with a granted undying still triggers).

import type { Ability } from "../schema";

const dies = (name: string, counter: "+1/+1" | "-1/-1", text: string): Ability => ({
  id: `kw:${name}`, kind: "triggered", text,
  // interveningIf "if it had no <counter> counters on it": last-known information (query.ts matches / countersLeft)
  trigger: { event: "dies", subject: "self", interveningIf: { not: { check: "matches", obj: "event_object", filter: { hasCounter: counter } } } },
  steps: [{ kind: "move_card_zone", target: "event_object", moveFrom: "graveyard", moveTo: "battlefield", withCounters: { kind: counter, count: 1 } }]
} as unknown as Ability);

const RULES: Record<string, (param?: unknown) => Ability[]> = {
  // Decayed (CR 702.147): it cannot block, and attacking schedules its sacrifice for the beginning of end of combat.
  // The blocking restriction is read directly by combat.ts; this is the triggered half of the keyword.
  decayed: () => [{
    id: "kw:decayed", kind: "triggered", text: "Decayed (This creature can't block. When it attacks, sacrifice it at end of combat.)",
    trigger: { event: "attack", subject: "self" },
    steps: [{ kind: "create_delayed_trigger", trigger: { event: "begin_step", step: "end_of_combat", whose: "each" }, steps: [{ kind: "sacrifice_permanent", target: "self" }] }]
  } as unknown as Ability],
  undying: () => [dies("undying", "+1/+1", "Undying (When this creature dies, if it had no +1/+1 counters on it, return it to the battlefield under its owner's control with a +1/+1 counter on it.)")],
  // Devour N (CR 702.82): as it enters, sacrifice any number of other creatures; it enters with N +1/+1 counters for each
  devour: (param) => [{
    id: "kw:devour", kind: "replacement", text: `Devour ${String(param ?? 1)} (As this creature enters, you may sacrifice any number of creatures. This creature enters with that many +1/+1 counters on it.)`,
    replacement: { event: "would_enter", subject: "self", result: { mode: "also", steps: [
      // Save the objects under the engine's standard `chosen` reference, while `dv` records how many
      // were selected for the following step_result quantity.
      { kind: "choose", id: "dv", who: "you", from: { types: ["creature"], controller: "you", another: true }, anyNumber: true, saveAs: "chosen", prompt: { title: `Devour ${String(param ?? 1)}`, instruction: `Choose any number of other creatures you control to sacrifice. This creature enters with ${String(param ?? 1)} +1/+1 counter${Number(param ?? 1) === 1 ? "" : "s"} for each creature sacrificed this way.` } },
      { kind: "sacrifice_permanent", target: "chosen" },
      { kind: "add_counters", on: "self", counterKind: "+1/+1", amount: { math: "*", args: [Number(param ?? 1), { ref: "step_result", step: "dv" }] } }
    ] } }
  } as unknown as Ability],
  // Riot (CR 702.136): as it enters, choose a +1/+1 counter or haste (a chosen haste is read back by layers.computeChars0)
  riot: () => [{
    id: "kw:riot", kind: "replacement", text: "Riot (This creature enters with your choice of a +1/+1 counter or haste.)",
    replacement: { event: "would_enter", subject: "self", result: { mode: "also", steps: [
      { kind: "choose", choice: "mode", options: ["+1/+1 counter", "haste"], remember: true, who: "you", prompt: { title: "Riot", instruction: "Choose one: a +1/+1 counter or haste." } },
      { kind: "add_counters", on: "self", counterKind: "+1/+1", amount: 1, condition: { when: "on_resolution", if: { check: "chosen_is", kind: "mode", value: "+1/+1 counter" } } }
    ] } }
  } as unknown as Ability],
  // Ward (a GRANTED "ward {2}": a printed ward is drafted as this same trigger)
  ward: (param) => [{
    id: "kw:ward", kind: "triggered", text: `Ward ${String(param ?? "")}`, keyword: { name: "ward", param: String(param ?? "") },
    trigger: { event: "becomes_target", subject: "self" },
    steps: [{ kind: "counter_spell", target: "event_object", unlessPay: { payer: "that_player", cost: [{ mana: String(param ?? "{1}") }] } }]
  } as unknown as Ability],
  // Station (CR 702.184): tap another creature you control: put charge counters equal to its power on this permanent, only as a sorcery. The tapped creature's power is read as `sacrificed` (resolve.payAbilityCosts records the tapped creature of a station cost there)
  station: () => [{
    id: "kw:station", kind: "activated", text: "Station (Tap another creature you control: Put charge counters equal to its power on this permanent. Station only as a sorcery.)", keyword: { name: "station" },
    costs: [{ tapOther: { types: ["creature"], controller: "you" }, count: 1 }], timing: { speed: "sorcery" },
    steps: [{ kind: "add_counters", on: "self", counterKind: "charge", amount: { ref: "stat", of: "sacrificed", stat: "power" } }]
  } as unknown as Ability],
  // Exalted (CR 702.83): every instance triggers separately, so Merchant of Truth's Clues add one +1/+1 each
  exalted: () => [{
    id: "kw:exalted", kind: "triggered", text: "Exalted (Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.)", keyword: { name: "exalted" },
    trigger: { event: "attack", subject: { types: ["creature"], controller: "you" }, alone: true },
    steps: [{ kind: "grant_effect", target: "event_object", modify: [{ pt: { power: 1, toughness: 1 } }], duration: "until_end_of_turn" }]
  } as unknown as Ability],
  // Read ahead (CR 702.155): as the Saga enters, choose a chapter (1..param) and start with that many lore counters; the chapters before it are skipped
  read_ahead: (param) => [{
    id: "kw:read_ahead", kind: "replacement", text: "Read ahead (Choose a chapter and start with that many lore counters. Add one after your draw step. Skipped chapters don't trigger. Sacrifice after the last chapter.)",
    replacement: { event: "would_enter", subject: "self", result: { mode: "also", steps: [
      { kind: "choose", choice: "number", id: "ra", min: 1, max: Number(param ?? 3), who: "you", prompt: { title: "Read ahead", instruction: "Choose a chapter: the Saga starts with that many lore counters." } },
      { kind: "add_counters", on: "self", counterKind: "lore", amount: { ref: "step_result", step: "ra" } }
    ] } }
  } as unknown as Ability],
  // Vanishing N (CR 702.63): enters with N time counters; at the beginning of your upkeep remove one; when the last is removed, sacrifice it (modelled in the same trigger)
  vanishing: (param) => [{
    id: "kw:vanishing", kind: "replacement", text: `Vanishing ${String(param ?? 1)} (This permanent enters with ${String(param ?? 1)} time counters on it.)`,
    replacement: { event: "would_enter", subject: "self", result: { mode: "also", steps: [{ kind: "add_counters", on: "self", counterKind: "time", amount: Number(param ?? 1) }] } }
  } as unknown as Ability, {
    id: "kw:vanishing_upkeep", kind: "triggered", text: "At the beginning of your upkeep, if this permanent has a time counter on it, remove a time counter from it. When the last is removed, sacrifice it.",
    trigger: { event: "begin_step", step: "upkeep", whose: "yours", interveningIf: { check: "matches", obj: "self", filter: { hasCounter: "time" } } },
    steps: [{ kind: "remove_counters", on: "self", counterKind: "time", amount: 1 }, { kind: "if_else", if: { not: { check: "matches", obj: "self", filter: { hasCounter: "time" } } }, then: [{ kind: "sacrifice_permanent", target: "self" }] }]
  } as unknown as Ability],
  // Unearth (CR 702.84): {cost}: return this card from your graveyard to the battlefield; it gains haste; exile it at the beginning of the next end step or if it would leave the battlefield. Sorcery speed.
  unearth: (param) => [{
    id: "kw:unearth", kind: "activated", zone: "graveyard", text: `Unearth ${String(param ?? "")}`, keyword: { name: "unearth", param: String(param ?? "") },
    timing: { speed: "sorcery" }, costs: [{ mana: String(param ?? "{0}") }],
    steps: [
      { kind: "move_card_zone", target: "self", from: "graveyard", moveTo: "battlefield", saveAs: "chosen", exileIfLeaves: true },
      { kind: "grant_effect", target: "chosen", modify: [{ grant: "haste" }], duration: "until_end_of_turn" },
      { kind: "create_delayed_trigger", at: { event: "begin_step", step: "end_step", whose: "each", next: true }, steps: [{ kind: "exile_target", target: "chosen" }] }
    ]
  } as unknown as Ability],
  // Modular N (CR 702.43): enters with N +1/+1 counters; when it dies, you may put its +1/+1 counters on target artifact creature
  modular: (param) => [{
    id: "kw:modular", kind: "replacement", text: `Modular ${String(param ?? 1)} (This permanent enters with ${String(param ?? 1)} +1/+1 counter${Number(param ?? 1) === 1 ? "" : "s"} on it.)`,
    replacement: { event: "would_enter", subject: "self", result: { mode: "also", steps: [{ kind: "add_counters", on: "self", counterKind: "+1/+1", amount: Number(param ?? 1) }] } }
  } as unknown as Ability, {
    id: "kw:modular_dies", kind: "triggered", text: "Modular (When this permanent dies, you may put its +1/+1 counters on target artifact creature.)",
    trigger: { event: "dies", subject: "self" },
    targets: [{ id: "t1", what: "object", filter: { types: ["artifact", "creature"] }, count: { min: 0, max: 1 } }],
    steps: [{ kind: "add_counters", on: "t1", counterKind: "+1/+1", amount: { ref: "counters", kind: "+1/+1", on: "self" } }]
  } as unknown as Ability],
  persist: () => [dies("persist", "-1/-1", "Persist (When this creature dies, if it had no -1/-1 counters on it, return it to the battlefield under its owner's control with a -1/-1 counter on it.)")]
};

/** Keywords whose abilities are synthesised here (support.ts treats them as implemented). */
export const SYNTHESISED_KEYWORDS: ReadonlySet<string> = new Set(Object.keys(RULES));

/** The extra abilities a keyword stands for (empty for keywords the engine reads directly). */
export function keywordExtras(name: string, param?: unknown): Ability[] {
  const l = name.toLowerCase();
  if (RULES[l]) return RULES[l](param);
  const sp = l.indexOf(" "); // a granted keyword with its parameter in the name: "ward {2}"
  return sp > 0 && RULES[l.slice(0, sp)] ? RULES[l.slice(0, sp)](name.slice(sp + 1)) : [];
}

/** `abilities` plus the synthesised abilities of the keywords among them (no duplicates). */
export function withKeywordExtras(abilities: Ability[]): Ability[] {
  let out = abilities;
  for (const a of abilities) {
    if (a.kind !== "keyword") continue;
    const kn = typeof a.keyword === "string" ? a.keyword : a.keyword?.name;
    for (const x of kn ? keywordExtras(kn, typeof a.keyword === "object" ? a.keyword?.param : undefined) : []) if (!out.some((y) => y.id === x.id)) out = [...out, x];
  }
  return out;
}
