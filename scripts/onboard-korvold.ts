// One-off, reproducible onboarding for the Korvold custom deck. Shared cards are copied from the
// canonical existing draft; new cards are expressed below and then normalized by validate-kernel-drafts.
import fs from "node:fs";
import path from "node:path";
import { cardUnsupported } from "../src/kernel/engine/support";

const ROOT = path.join("data", "kernel-drafts");
const OUT = path.join(ROOT, "korvold-fae-cursed-king");
const DECK = "Korvold, Fae-Cursed King";
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const card = (...abilities: any[]) => ({ schemaVersion: 2, abilities, review: { status: "draft" } });
const ability = (kind: string, text: string, extra: any = {}) => ({ id: "", kind, text, ...extra });
const kw = (text: string, name = text.toLowerCase()) => ability("keyword", text, { keyword: { name } });
const mana = (text: string, colors: string[], damage = 0) => ability("mana", text, {
  costs: [{ tap: "self" }], mana: { produces: colors.map((color) => ({ colors: `{${color}}` })) },
  ...(damage ? { srcs: [0], steps: [{ kind: "damage_target", who: "you", amount: damage, source: "self", src: 1 }] } : {})
});
const target = (filter: any, instruction: string, what = "object") => ({ id: "t1", what, filter, count: { min: 1, max: 1 }, prompt: { title: instruction, instruction } });
const token = (name: string, count: any = 1, more: any = {}) => ({ kind: "create_tokens", tokenName: name, tokenCount: count, ...more });
const review = (c: any) => ({ ...c, abilities: c.abilities.map((a: any, i: number) => ({ ...a, id: `a${i + 1}` })) });
const ignored = (c: any, ignore: Array<{ lexeme: string; reason: string }>) => ({ ...c, review: { ...(c.review ?? { status: "draft" }), ignore } });

const custom: Record<string, any> = {
  "Korvold, Fae-Cursed King": card(
    kw("Flying"),
    ability("triggered", "Whenever Korvold enters or attacks, sacrifice another permanent.", { trigger: { event: "etb", subject: "self", alsoOn: [{ event: "attack", subject: "self" }] }, steps: [{ kind: "sacrifice_permanent", who: "you", filter: { types: ["permanent"], controller: "you", another: true } }] }),
    ability("triggered", "Whenever you sacrifice a permanent, put a +1/+1 counter on Korvold and draw a card.", { trigger: { event: "sacrifice", subject: { types: ["permanent"], controller: "you" } }, steps: [{ kind: "add_counters", on: "self", counterKind: "+1/+1", amount: 1 }, { kind: "draw_cards", who: "you", amount: 1 }] })
  ),
  "Talisman of Indulgence": card(mana("{T}: Add {C}.", ["C"]), mana("{T}: Add {B} or {R}. This artifact deals 1 damage to you.", ["B", "R"], 1)),
  "Talisman of Impulse": card(mana("{T}: Add {C}.", ["C"]), mana("{T}: Add {R} or {G}. This artifact deals 1 damage to you.", ["R", "G"], 1)),
  "Three Visits": card(ability("spell_effect", "Search your library for a Forest card, put it onto the battlefield, then shuffle.", { steps: [{ kind: "search_library", who: "you", filter: { subtypes: ["Forest"] }, count: 1, to: "battlefield", shuffle: true }] })),
  "Nature's Lore": card(ability("spell_effect", "Search your library for a Forest card, put that card onto the battlefield, then shuffle.", { steps: [{ kind: "search_library", who: "you", filter: { subtypes: ["Forest"] }, count: 1, to: "battlefield", shuffle: true }] })),
  "Demonic Tutor": card(ability("spell_effect", "Search your library for a card, put that card into your hand, then shuffle.", { steps: [{ kind: "search_library", who: "you", filter: {}, count: 1, to: "hand", shuffle: true }] })),
  "Worldly Tutor": card(ability("spell_effect", "Search your library for a creature card, reveal it, then shuffle and put the card on top.", { steps: [{ kind: "search_library", who: "you", filter: { types: ["creature"] }, count: 1, to: "library", position: "top", reveal: true, shuffle: true }] })),
  "Bolas's Citadel": ignored(card(
    ability("scripted", "You may look at the top card of your library any time.", { optional: true, scripted: { handler: "look_at_top_card_any_time" } }),
    ability("scripted", "You may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.", { optional: true, scripted: { handler: "play_from_top_paying_life", params: { cost: "mana_value", from: "library" } } }),
    ability("activated", "{T}, Sacrifice ten nonland permanents: Each opponent loses 10 life.", { costs: [{ tap: "self" }, { sacrifice: { types: ["permanent"], notTypes: ["land"], controller: "you" }, count: 10 }], steps: [{ kind: "life_change", who: "each_opponent", lifeDelta: -10 }] })
  ), [{ lexeme: "if", reason: "The scripted top-library cast handler applies the alternate life payment only when a spell is cast through that permission." }, { lexeme: "quantity", reason: "The scripted handler parameter cost=mana_value carries the printed quantity." }]),
  "Trail of Crumbs": ignored(card(
    ability("triggered", "When this enchantment enters, create a Food token. (It's an artifact with \"{2}, {T}, Sacrifice this token: You gain 3 life.\")", { trigger: { event: "etb", subject: "self" }, steps: [token("Food")] }),
    ability("triggered", "Whenever you sacrifice a Food, you may pay {1}. If you do, look at the top two cards of your library. You may reveal a permanent card from among them and put it into your hand. Put the rest on the bottom of your library in any order.", { trigger: { event: "sacrifice", subject: { subtypes: ["Food"], controller: "you" } }, steps: [
      { kind: "look_top", amount: 2, optionalCost: [{ mana: "{1}" }] },
      { kind: "choose", fromLooked: true, from: { types: ["permanent"] }, min: 0, max: 1, saveAs: "chosen", prompt: { title: "Trail of Crumbs", instruction: "You may choose a permanent card to reveal and put into your hand." } },
      { kind: "reveal", target: "chosen", who: "each_player" },
      { kind: "move_card_zone", target: "chosen", moveFrom: "library", moveTo: "hand" },
      { kind: "move_card_zone", what: "rest_of_looked_cards", moveFrom: "library", moveTo: "library", position: "bottom", order: "chosen" }
    ] })
  ), [
    { lexeme: "may", reason: "The optionalCost payment and the choose step's minimum of zero encode both choices without adding a redundant may prompt." },
    { lexeme: "if", reason: "Declining optionalCost leaves no looked-at cards, so the following choose and move steps are deterministic no-ops." }
  ]),
  "Infernal Grasp": card(ability("spell_effect", "Destroy target creature. You lose 2 life.", { targets: [target({ types: ["creature"] }, "Choose target creature")], steps: [{ kind: "destroy_target", target: "t1" }, { kind: "life_change", who: "you", lifeDelta: -2 }] })),
  "Bitter Triumph": card(
    ability("scripted", "As an additional cost to cast this spell, discard a card or pay 3 life.", { scripted: { handler: "additional_cost_discard_or_life", params: { discard: "one_card", life: "three" } } }),
    ability("spell_effect", "Destroy target creature or planeswalker.", { targets: [target({ anyOf: [{ types: ["creature"] }, { types: ["planeswalker"] }] }, "Choose target creature or planeswalker")], steps: [{ kind: "destroy_target", target: "t1" }] })
  ),
  "Assassin's Trophy": card(ability("spell_effect", "Destroy target permanent an opponent controls. Its controller may search their library for a basic land card, put it onto the battlefield, then shuffle.", { targets: [target({ types: ["permanent"], controller: "opponent" }, "Choose an opponent's permanent")], steps: [{ kind: "destroy_target", target: "t1" }, { kind: "search_library", who: "controller_of_target", filter: { types: ["land"], supertypes: ["basic"] }, count: 1, to: "battlefield", shuffle: true, optional: true }] })),
  "Deadly Rollick": {
    ...card(ability("spell_effect", "Exile target creature.", { targets: [target({ types: ["creature"] }, "Choose target creature")], steps: [{ kind: "exile_target", target: "t1" }] })),
    abilities: [ability("cast_option", "If you control a commander, you may cast this spell without paying its mana cost.", { optional: true, conditions: [{ when: "on_cast", if: { check: "controls", filter: { isCommander: true, controller: "you" } } }] }), ability("spell_effect", "Exile target creature.", { targets: [target({ types: ["creature"] }, "Choose target creature")], steps: [{ kind: "exile_target", target: "t1" }] })],
    castOptions: [{ id: "c1", kind: "alternative", from: "hand", cost: [], replacesManaCost: true, optional: true, condition: { check: "controls", filter: { isCommander: true, controller: "you" } } }]
  },
  "Kolaghan's Command": card(ability("spell_effect", "Choose two —\n• Return target creature card from your graveyard to your hand.\n• Target player discards a card.\n• Destroy target artifact.\n• Kolaghan's Command deals 2 damage to any target.", { modes: { choose: { min: 2, max: 2 }, distinct: true, options: [
    { id: "m1", text: "Return target creature card from your graveyard to your hand.", targets: [target({ types: ["creature"], zone: "graveyard", owner: "you" }, "Choose a creature card")], steps: [{ kind: "move_card_zone", target: "t1", moveTo: "hand" }] },
    { id: "m2", text: "Target player discards a card.", targets: [target({}, "Choose target player", "player")], steps: [{ kind: "discard", who: "target_player", amount: 1 }] },
    { id: "m3", text: "Destroy target artifact.", targets: [target({ types: ["artifact"] }, "Choose target artifact")], steps: [{ kind: "destroy_target", target: "t1" }] },
    { id: "m4", text: "Kolaghan's Command deals 2 damage to any target.", targets: [target({}, "Choose any target", "any")], steps: [{ kind: "damage_target", target: "t1", amount: 2, source: "self" }] }
  ] } })),
  "Pernicious Deed": card(ability("activated", "{X}, Sacrifice this enchantment: Destroy each artifact, creature, and enchantment with mana value X or less.", { costs: [{ mana: "{X}" }, { sacrifice: "self", count: 1 }], xPrompt: { title: "Choose X", instruction: "Choose X." }, steps: [{ kind: "destroy_all", filter: { anyOf: [{ types: ["artifact"] }, { types: ["creature"] }, { types: ["enchantment"] }], mv: { op: "<=", value: { ref: "X" } } } }] })),
  "Goblin Bombardment": card(ability("activated", "Sacrifice a creature: This enchantment deals 1 damage to any target.", { costs: [{ sacrifice: { types: ["creature"], controller: "you" }, count: 1 }], targets: [target({}, "Choose any target", "any")], steps: [{ kind: "damage_target", target: "t1", amount: 1, source: "self" }] })),
  "Mayhem Devil": card(ability("triggered", "Whenever a player sacrifices a permanent, this creature deals 1 damage to any target.", { trigger: { event: "sacrifice", subject: { types: ["permanent"], controller: "any" }, whose: "each" }, targets: [target({}, "Choose any target", "any")], steps: [{ kind: "damage_target", target: "t1", amount: 1, source: "self" }] })),
  "Pitiless Plunderer": card(ability("triggered", "Whenever another creature you control dies, create a Treasure token. (It's an artifact with \"{T}, Sacrifice this token: Add one mana of any color.\")", { trigger: { event: "dies", subject: { types: ["creature"], controller: "you", another: true } }, steps: [token("Treasure")] })),
  "Grim Hireling": card(
    ability("triggered", "Whenever one or more creatures you control deal combat damage to a player, create two Treasure tokens.", { trigger: { event: "deals_combat_damage_to_player", subject: { types: ["creature"], controller: "you" }, batch: true }, steps: [token("Treasure", 2)] }),
    ability("activated", "{B}, Sacrifice X Treasures: Target creature gets -X/-X until end of turn. Activate only as a sorcery.", { timing: { speed: "sorcery" }, costs: [{ mana: "{B}" }, { sacrifice: { subtypes: ["Treasure"], controller: "you" }, count: { ref: "X" } }], targets: [target({ types: ["creature"] }, "Choose target creature")], steps: [{ kind: "pump_target", target: "t1", power: { math: "-", args: [0, { ref: "X" }] }, toughness: { math: "-", args: [0, { ref: "X" }] }, duration: "until_end_of_turn" }] })
  ),
  "Mahadi, Emporium Master": card(ability("triggered", "At the beginning of your end step, create a Treasure token for each creature that died this turn. (It's an artifact with \"{T}, Sacrifice this token: Add one mana of any color.\")", { trigger: { event: "begin_step", step: "end_step", whose: "yours" }, steps: [token("Treasure", { ref: "count_this_turn", event: "dies", filter: { types: ["creature"] } })] })),
  "Ziatora, the Incinerator": card(
    kw("Flying"),
    ability("triggered", "At the beginning of your end step, you may sacrifice another creature. When you do, Ziatora deals damage equal to that creature's power to any target and you create three Treasure tokens.", { trigger: { event: "begin_step", step: "end_step", whose: "yours" }, steps: [{ kind: "sacrifice_permanent", id: "sac", who: "you", filter: { types: ["creature"], controller: "you", another: true }, optional: true }, { kind: "damage_target", target: "t1", amount: { ref: "stat", of: "sacrificed", stat: "power" }, source: "self", reflexive: true, condition: { when: "on_resolution", if: { check: "step_done", step: "sac" } } }, token("Treasure", 3, { condition: { when: "on_resolution", if: { check: "step_done", step: "sac" } } })], targets: [target({}, "Choose any target", "any")] })
  ),
  "Jadar, Ghoulcaller of Nephalia": card(ability("triggered", "At the beginning of your end step, if you control no creatures with decayed, create a 2/2 black Zombie creature token with decayed. (It can't block. When it attacks, sacrifice it at end of combat.)", { trigger: { event: "begin_step", step: "end_step", whose: "yours", interveningIf: { not: { check: "controls", filter: { types: ["creature"], with: ["decayed"], controller: "you" } } } }, steps: [token("Zombie", 1, { tokenPower: 2, tokenToughness: 2, tokenColors: ["black"], tokenTypeLine: "Creature — Zombie", tokenAbilities: [{ id: "token-a1", kind: "keyword", text: "Decayed", keyword: { name: "decayed" } }] })] })),
  "Bitterblossom": card(ability("triggered", "At the beginning of your upkeep, you lose 1 life and create a 1/1 black Faerie Rogue creature token with flying.", { trigger: { event: "begin_step", step: "upkeep", whose: "yours" }, steps: [{ kind: "life_change", who: "you", lifeDelta: -1 }, token("Faerie Rogue", 1, { tokenPower: 1, tokenToughness: 1, tokenColors: ["black"], tokenTypeLine: "Creature — Faerie Rogue", tokenAbilities: [{ id: "token-a1", kind: "keyword", text: "Flying", keyword: { name: "flying" } }] })] })),
  "Ophiomancer": card(ability("triggered", "At the beginning of each upkeep, if you control no Snakes, create a 1/1 black Snake creature token with deathtouch.", { trigger: { event: "begin_step", step: "upkeep", whose: "each", interveningIf: { not: { check: "controls", filter: { subtypes: ["Snake"], controller: "you" } } } }, steps: [token("Snake", 1, { tokenPower: 1, tokenToughness: 1, tokenColors: ["black"], tokenTypeLine: "Creature — Snake", tokenAbilities: [{ id: "token-a1", kind: "keyword", text: "Deathtouch", keyword: { name: "deathtouch" } }] })] })),
  "Mirkwood Bats": card(kw("Flying"), ability("triggered", "Whenever you create or sacrifice a token, each opponent loses 1 life.", { trigger: { event: "token_created", subject: { controller: "you" }, alsoOn: [{ event: "sacrifice", subject: { token: true, controller: "you" } }] }, steps: [{ kind: "life_change", who: "each_opponent", lifeDelta: -1 }] })),
  "Life from the Loam": card(
    ability("spell_effect", "Return up to three target land cards from your graveyard to your hand.", { targets: [{ ...target({ types: ["land"], zone: "graveyard", owner: "you" }, "Choose up to three land cards"), count: { min: 0, max: 1 }, maxQuantity: 3 }], steps: [{ kind: "move_card_zone", target: "t1", moveTo: "hand" }] }),
    ability("keyword", "Dredge 3 (If you would draw a card, you may mill three cards instead. If you do, return this card from your graveyard to your hand.)", { keyword: { name: "dredge", param: 3 } })
  ),
  "Ramunap Excavator": card(ability("scripted", "You may play lands from your graveyard.", { optional: true, scripted: { handler: "play_lands_from_graveyard" } })),
  "Ruthless Technomancer": card(
    ability("triggered", "When this creature enters, you may sacrifice another creature you control. If you do, create a number of Treasure tokens equal to that creature's power.", { trigger: { event: "etb", subject: "self" }, steps: [{ kind: "sacrifice_permanent", id: "sac", who: "you", filter: { types: ["creature"], controller: "you", another: true }, optional: true }, token("Treasure", { ref: "stat", of: "sacrificed", stat: "power" }, { condition: { when: "on_resolution", if: { check: "step_done", step: "sac" } } })] }),
    ability("activated", "{2}{B}, Sacrifice X artifacts: Return target creature card with power X or less from your graveyard to the battlefield. X can't be 0.", { xPrompt: { title: "Choose X", instruction: "Choose X; X must be at least 1." }, scripted: { handler: "x_cant_be_zero", params: { min: 1, forbidden: 0 } }, costs: [{ mana: "{2}{B}" }, { sacrifice: { types: ["artifact"], controller: "you" }, count: { ref: "X" } }], targets: [target({ types: ["creature"], zone: "graveyard", owner: "you", power: { op: "<=", value: { ref: "X" } } }, "Choose a creature card")], steps: [{ kind: "reanimate", target: "t1" }] })
  ),
  "Torment of Hailfire": ignored(card(ability("spell_effect", "Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card.", { scripted: { handler: "torment_of_hailfire", params: { life: "three", repeat: "X", alternatives: ["sacrifice_nonland", "discard"] } } })), [
    { lexeme: "quantity", reason: "The scripted handler repeats its multiplayer choice loop item.x times." },
    { lexeme: "unless", reason: "The scripted handler offers sacrifice, discard, or life loss to each opponent." },
    { lexeme: "each", reason: "The scripted handler iterates opponents in turn order for every X iteration." }
  ]),
  "Savvy Hunter": card(
    ability("triggered", "Whenever this creature attacks or blocks, create a Food token. (It's an artifact with \"{2}, {T}, Sacrifice this token: You gain 3 life.\")", { trigger: { event: "attack", subject: "self", alsoOn: [{ event: "block", subject: "self" }] }, steps: [token("Food")] }),
    ability("activated", "Sacrifice two Foods: Draw a card.", { costs: [{ sacrifice: { subtypes: ["Food"], controller: "you" }, count: 2 }], steps: [{ kind: "draw_cards", who: "you", amount: 1 }] })
  ),
  "Reassembling Skeleton": card(ability("activated", "{1}{B}: Return this card from your graveyard to the battlefield tapped.", { zone: "graveyard", costs: [{ mana: "{1}{B}" }], steps: [{ kind: "reanimate", target: "self", tapped: true }] })),
  "Bloodghast": card(
    ability("static", "This creature can't block.", { static: { affects: "self", modify: [{ cant: "block" }] } }),
    ability("static", "This creature has haste as long as an opponent has 10 or less life.", { static: { affects: "self", modify: [{ grant: "haste" }], while: { check: "life", who: "opponent", cmp: { op: "<=", value: 10 } } } }),
    ability("triggered", "Landfall — Whenever a land you control enters, you may return this card from your graveyard to the battlefield.", { zone: "graveyard", trigger: { event: "etb", subject: { types: ["land"], controller: "you" } }, optional: true, steps: [{ kind: "reanimate", target: "self" }] })
  ),
  "Professional Face-Breaker": card(
    kw("Menace"),
    ability("triggered", "Whenever one or more creatures you control deal combat damage to a player, create a Treasure token.", { trigger: { event: "deals_combat_damage_to_player", subject: { types: ["creature"], controller: "you" }, batch: true }, steps: [token("Treasure")] }),
    ability("activated", "Sacrifice a Treasure: Exile the top card of your library. You may play that card this turn.", { costs: [{ sacrifice: { subtypes: ["Treasure"], controller: "you" }, count: 1 }], steps: [{ kind: "move_card_zone", moveFrom: "library", moveTo: "exile", position: "top", moveCount: 1, saveAs: "ex" }, { kind: "permission_to_play", what: "ex", optional: true, duration: "until_end_of_turn" }] })
  ),
  "Avenger of Zendikar": card(
    ability("triggered", "When this creature enters, create a 0/1 green Plant creature token for each land you control.", { trigger: { event: "etb", subject: "self" }, steps: [token("Plant", { ref: "count", of: { types: ["land"], controller: "you" } }, { tokenPower: 0, tokenToughness: 1, tokenColors: ["green"], tokenTypeLine: "Creature — Plant" })] }),
    ability("triggered", "Landfall — Whenever a land you control enters, you may put a +1/+1 counter on each Plant creature you control.", { trigger: { event: "etb", subject: { types: ["land"], controller: "you" } }, optional: true, steps: [{ kind: "add_counters", all: true, filter: { subtypes: ["Plant"], controller: "you" }, counterKind: "+1/+1", amount: 1 }] })
  ),
  "Witch's Oven": card(ability("activated", "{T}, Sacrifice a creature: Create a Food token. If the sacrificed creature's toughness was 4 or greater, create two Food tokens instead. (They're artifacts with \"{2}, {T}, Sacrifice this token: You gain 3 life.\")", { costs: [{ tap: "self" }, { sacrifice: { types: ["creature"], controller: "you" }, count: 1 }], steps: [{ kind: "if_else", if: { check: "stat", of: "sacrificed", stat: "toughness", cmp: { op: ">=", value: 4 } }, then: [token("Food", 2)], else: [token("Food", 1)] }] }))
};

// Lands whose complete behavior is a small composition of common mana / enters-tapped rules.
const land = (name: string, abilities: any[]) => { custom[name] = card(...abilities); };
const tapped = (text = "This land enters tapped.") => ability("replacement", text, { replacement: { event: "would_enter", result: { mode: "modify", set: { tapped: true } } } });
land("Savage Lands", [tapped(), mana("{T}: Add {B}, {R}, or {G}.", ["B", "R", "G"])]);
land("Ziatora's Proving Ground", [mana("({T}: Add {B}, {R}, or {G}.)", ["B", "R", "G"]), tapped(), ability("activated", "Cycling {3} ({3}, Discard this card: Draw a card.)", { zone: "hand", costs: [{ mana: "{3}" }, { discard: "self", count: 1 }], steps: [{ kind: "draw_cards", who: "you", amount: 1 }] })]);
land("Jund Panorama", [mana("{T}: Add {C}.", ["C"]), ability("activated", "{1}, {T}, Sacrifice this land: Search your library for a basic Swamp, Mountain, or Forest card, put it onto the battlefield tapped, then shuffle.", { costs: [{ mana: "{1}" }, { tap: "self" }, { sacrifice: "self", count: 1 }], steps: [{ kind: "search_library", who: "you", filter: { supertypes: ["basic"], anyOf: [{ subtypes: ["Swamp"] }, { subtypes: ["Mountain"] }, { subtypes: ["Forest"] }] }, count: 1, to: "battlefield", tapped: true, shuffle: true }] })]);
for (const [name, colors] of [["Sulfurous Springs", ["B", "R"]], ["Karplusan Forest", ["R", "G"]]] as const) land(name, [mana("{T}: Add {C}.", ["C"]), mana(`{T}: Add {${colors[0]}} or {${colors[1]}}. This land deals 1 damage to you.`, [...colors], 1)]);
const shock = (name: string, colors: string[]) => land(name, [mana(`({T}: Add {${colors[0]}} or {${colors[1]}}.)`, colors), ability("replacement", "As this land enters, you may pay 2 life. If you don't, it enters tapped.", { replacement: { event: "would_enter", result: { mode: "also", steps: [{ kind: "life_change", id: "pay", who: "you", lifeDelta: -2, optional: true }, { kind: "tap_target", target: "self", condition: { when: "on_resolution", if: { not: { check: "step_done", step: "pay" } } } }] } } })]);
shock("Blood Crypt", ["B", "R"]); shock("Stomping Ground", ["R", "G"]);
const checkland = (name: string, a: string, b: string, colors: string[]) => land(name, [ability("replacement", `This land enters tapped unless you control a ${a} or a ${b}.`, { replacement: { event: "would_enter", result: { mode: "modify", set: { tapped: true } }, condition: { not: { check: "controls", filter: { anyOf: [{ subtypes: [a] }, { subtypes: [b] }], controller: "you" } } } } }), mana(`{T}: Add {${colors[0]}} or {${colors[1]}}.`, colors)]);
checkland("Dragonskull Summit", "Swamp", "Mountain", ["B", "R"]); checkland("Rootbound Crag", "Mountain", "Forest", ["R", "G"]);
const battleland = (name: string, colors: string[]) => land(name, [mana(`({T}: Add {${colors[0]}} or {${colors[1]}}.)`, colors), ability("replacement", "This land enters tapped unless you control two or more basic lands.", { replacement: { event: "would_enter", result: { mode: "modify", set: { tapped: true } }, condition: { not: { check: "controls", filter: { types: ["land"], supertypes: ["basic"], controller: "you" }, count: { op: ">=", value: 2 } } } } })]);
battleland("Cinder Glade", ["R", "G"]); battleland("Smoldering Marsh", ["B", "R"]);
land("Fabled Passage", [ability("activated", "{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. Then if you control four or more lands, untap that land.", { costs: [{ tap: "self" }, { sacrifice: "self", count: 1 }], steps: [{ kind: "search_library", id: "land", who: "you", filter: { types: ["land"], supertypes: ["basic"] }, count: 1, to: "battlefield", tapped: true, shuffle: true }, { kind: "untap_target", target: "created", condition: { when: "on_resolution", if: { check: "controls", filter: { types: ["land"], controller: "you" }, count: { op: ">=", value: 4 } } } }] })]);

// Copy existing canonical drafts for shared cards, then write the new ones and a complete index.
fs.mkdirSync(OUT, { recursive: true });
const sources = new Map<string, string>();
for (const dir of fs.readdirSync(ROOT)) {
  const ix = path.join(ROOT, dir, "_index.json");
  if (!fs.existsSync(ix) || dir === path.basename(OUT)) continue;
  for (const entry of JSON.parse(fs.readFileSync(ix, "utf8")).cards as Array<{ name: string; slug: string }>) if (!sources.has(entry.name)) sources.set(entry.name, path.join(ROOT, dir, `${entry.slug}.json`));
}
const lines = fs.readFileSync(path.join("decks", "custom", `${DECK}.txt`), "utf8").split(/\r?\n/);
const names = [...new Set(lines.map((line) => line.match(/^(?:Commander:\s*|\d+\s+)(.+)$/)?.[1]).filter((x): x is string => !!x))];
for (const name of names) {
  const out = path.join(OUT, `${slug(name)}.json`);
  if (custom[name]) fs.writeFileSync(out, JSON.stringify(review(custom[name]), null, 2) + "\n");
  else if (sources.has(name)) fs.copyFileSync(sources.get(name)!, out);
  else if (!["Forest", "Swamp", "Mountain"].includes(name)) console.warn(`missing new draft: ${name}`);
}
fs.writeFileSync(path.join(OUT, "_index.json"), JSON.stringify({ deck: DECK, cards: names.map((name) => ({ slug: slug(name), name })) }, null, 2) + "\n");
console.log(`wrote ${OUT}: ${names.length} cards (${Object.keys(custom).length} new drafts)`);
const unsupported = names.flatMap((name) => {
  const kernel = JSON.parse(fs.readFileSync(path.join(OUT, `${slug(name)}.json`), "utf8"));
  const result = cardUnsupported({ name, types: [], kernel });
  return result.ok ? [] : [{ name, needs: result.all }];
});
console.log(`engine unsupported: ${unsupported.length}`);
for (const item of unsupported) console.log(`  ${item.name}: ${item.needs.join(", ")}`);
