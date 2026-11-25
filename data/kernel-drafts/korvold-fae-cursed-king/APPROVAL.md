# Kernel draft approval: Korvold, Fae-Cursed King

90 unique cards: 49 simple (A), 41 complex (B). Validator: 90/90 pass. Cards with implementation "needed": 85. All drafts are `review.status: "draft"`; nothing was written to the DB.

Reading guide: each card below shows the oracle text and what the structured JSON says back in plain English. Approve if they match.

## (A) Simple cards: spot-check one line each

- **Korvold, Fae-Cursed King** (Legendary Creature — Dragon Noble): Keyword flying | Whenever Korvold, Fae-Cursed King enters or attacks: Sacrifice an another permanent you control | Whenever a permanent you control is sacrificed: Put a +1/+1 counter on Korvold, Fae-Cursed King, then draw a card [needs: trigger:multi_event, field:sacrifice_permanent.filter, trigger:sacrifice, trigger:subject, step:add_counters, field:add_counters.on]
- **Sol Ring** (Artifact): {T}: add {C}{C} [implemented]
- **Arcane Signet** (Artifact): {T}: add one mana of any color in your commander's color identity [needs: mana:variable]
- **Talisman of Resilience** (Artifact): {T}: add {C} | {T}: add {B} and {G} [needs: field:damage_target.source]
- **Talisman of Indulgence** (Artifact): {T}: add {C} | {T}: add {B} and {R} [needs: field:damage_target.source]
- **Talisman of Impulse** (Artifact): {T}: add {C} | {T}: add {R} and {G} [needs: field:damage_target.source]
- **Birds of Paradise** (Creature — Bird): Keyword flying | {T}: add one mana of any color [needs: mana:variable]
- **Gilded Goose** (Creature — Bird): Keyword flying | Whenever Gilded Goose enters: Create a ?/? colorless Food artifact token | {1}{G}, {T}: Create a ?/? colorless Food artifact token | {T}, sacrifice a Food you control: add one mana of any color [needs: mana:variable, cost:sacrifice]
- **Three Visits** (Sorcery): Search your library for a Forest, put it onto the battlefield, then shuffle [needs: step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.to]
- **Nature's Lore** (Sorcery): Search your library for a Forest, put it onto the battlefield, then shuffle [needs: step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.to]
- **Farseek** (Sorcery): Search your library for a Plains, Island, Swamp, or Mountain, put it onto the battlefield, then shuffle [needs: step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.tapped, field:search_library.to]
- **Demonic Tutor** (Sorcery): Search your library for a permanent, put it onto your hand, then shuffle [needs: step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.to]
- **Worldly Tutor** (Instant): Search your library for a creature, put it onto the library, then shuffle [needs: step:search_library, field:search_library.count, field:search_library.filter, field:search_library.position, field:search_library.reveal, field:search_library.shuffle, field:search_library.to]
- **Skullclamp** (Artifact — Equipment): The equipped creature gets +1/-1 | Whenever the equipped creature dies: Draw 2 cards | {1}: [targets: target creature you control] Attach Skullclamp to target creature you control [needs: static, trigger:subject, step:attach, field:attach.to, field:attach.what]
- **Beast Within** (Instant): [targets: target permanent] Destroy target permanent, then create a 3/3 green Beast creature token [needs: field:create_tokens.who]
- **Assassin's Trophy** (Instant): [targets: target permanent an opponent controls] Destroy target permanent an opponent controls, then you may its controller searches their library for a basic land, put it onto the battlefield, then shuffle [needs: step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.to, field:search_library.who]
- **Infernal Grasp** (Instant): [targets: target creature] Destroy target creature, then lose 2 life [implemented]
- **Feed the Swarm** (Sorcery): [targets: target creature an opponent controls or enchantment an opponent controls] Destroy target creature an opponent controls or enchantment an opponent controls, then gain t1's mana value life [needs: quantity:stat, field:life_change.amount, field:life_change.lose]
- **Ashnod's Altar** (Artifact): sacrifice a creature you control: add {C}{C} [needs: cost:sacrifice]
- **Phyrexian Altar** (Artifact): sacrifice a creature you control: add one mana of any color [needs: mana:variable, cost:sacrifice]
- **Viscera Seer** (Creature — Vampire Wizard): sacrifice a creature you control: Scry 1 [needs: cost:sacrifice, step:scry]
- **Goblin Bombardment** (Enchantment): sacrifice a creature you control: [targets: target] Goblin Bombardment deals 1 damage to target [needs: cost:sacrifice, field:damage_target.source]
- **Mayhem Devil** (Creature — Devil): Whenever a player sacrifices a permanent: [targets: target] Mayhem Devil deals 1 damage to target [needs: trigger:sacrifice, trigger:subject, field:damage_target.source]
- **Pitiless Plunderer** (Creature — Human Pirate): Whenever an another creature you control dies: Create a ?/? Treasure token [needs: trigger:subject]
- **Blood Artist** (Creature — Vampire): Whenever Blood Artist dies or an another creature dies: [targets: target player] Target player gains 1 life, then gain 1 life [needs: trigger:multi_event, trigger:subject, field:life_change.amount, field:life_change.lose, field:life_change.who]
- **Mahadi, Emporium Master** (Legendary Creature — Devil): At the beginning of your end step: Create the number of creatures that dies this turn ?/? Treasure tokens [needs: quantity:count_this_turn]
- **Ziatora, the Incinerator** (Legendary Creature — Demon Dragon): Keyword flying | At the beginning of your end step: [targets: target] You may sacrifice an another creature you control, then Ziatora, the Incinerator deals the sacrificed permanent's power damage to target, then create three ?/? Treasure tokens [needs: ref:sacrificed, field:sacrifice_permanent.filter, quantity:stat, field:damage_target.reflexive, field:damage_target.source, predicate:step_done]
- **Bitterblossom** (Kindred Enchantment — Faerie): At the beginning of your upkeep: Lose 1 life, then create a 1/1 black Faerie Rogue creature token and "Flying" [needs: field:create_tokens.tokenAbilities]
- **Tireless Provisioner** (Creature — Elf Scout): Whenever a land you control enters: Choose one of Food or Treasure, then create a ?/? colorless Food artifact token, then create a ?/? colorless Treasure artifact token [needs: trigger:subject, step:choose, field:choose.choice, field:choose.options, field:choose.remember, predicate:chosen_is]
- **Moldervine Reclamation** (Enchantment): Whenever a creature you control dies: Gain 1 life, then draw a card [needs: trigger:subject, field:life_change.amount]
- **Grave Pact** (Enchantment): Whenever a creature you control dies: Each opponent sacrifices a creature [needs: trigger:subject, field:sacrifice_permanent.filter, field:sacrifice_permanent.who]
- **Mazirek, Kraul Death Priest** (Legendary Creature — Insect Shaman): Keyword flying | Whenever a player sacrifices an another permanent: Put a +1/+1 counter on it [needs: trigger:sacrifice, trigger:subject, step:add_counters, field:add_counters.all, field:add_counters.filter]
- **Savvy Hunter** (Creature — Human Warrior): Whenever Savvy Hunter attacks or blocks: Create a ?/? Food token | sacrifice 2 Foods you control: Draw a card [needs: trigger:multi_event, trigger:block, cost:sacrifice]
- **Reassembling Skeleton** (Creature — Skeleton Warrior): {1}{B}: Return Reassembling Skeleton from the graveyard to the battlefield (from graveyard) [needs: zone:graveyard, field:reanimate.tapped]
- **Ogre Slumlord** (Creature — Ogre Rogue): Whenever a nontoken another creature dies: Create a 1/1 black Rat creature token | Rats you control have deathtouch [needs: trigger:subject, static]
- **Professional Face-Breaker** (Creature — Human Warrior): Keyword menace | Whenever one or more creatures you control deal combat damage to a player: Create a ?/? Treasure token | sacrifice a Treasure you control: Exile a card, then you may cast or play ex until end of turn [needs: trigger:batch, trigger:subject, cost:sacrifice, field:move_card_zone.position, field:move_card_zone.saveAs, step:permission_to_play, field:permission_to_play.what]
- **Avenger of Zendikar** (Creature — Elemental): Whenever Avenger of Zendikar enters: Create the number of lands you control 0/1 green Plant creature tokens | Whenever a land you control enters: Put a +1/+1 counter on it [needs: quantity:count, trigger:subject, step:add_counters, field:add_counters.all, field:add_counters.filter]
- **Command Tower** (Land): {T}: add one mana of any color in your commander's color identity [needs: mana:variable]
- **Savage Lands** (Land): If Savage Lands would enter, it enters tapped | {T}: add {B} and {R} and {G} [needs: replacement:would_enter]
- **Jund Panorama** (Land): {T}: add {C} | {1}, {T}, sacrifice Jund Panorama: Search your library for a Swamp, Mountain, or Forest, put it onto the battlefield, then shuffle [needs: cost:sacrifice, step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.tapped, field:search_library.to]
- **Llanowar Wastes** (Land): {T}: add {C} | {T}: add {B} and {G} [needs: field:damage_target.source]
- **Sulfurous Springs** (Land): {T}: add {C} | {T}: add {B} and {R} [needs: field:damage_target.source]
- **Karplusan Forest** (Land): {T}: add {C} | {T}: add {R} and {G} [needs: field:damage_target.source]
- **Evolving Wilds** (Land): {T}, sacrifice Evolving Wilds: Search your library for a basic land, put it onto the battlefield, then shuffle [needs: cost:sacrifice, step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.tapped, field:search_library.to]
- **Terramorphic Expanse** (Land): {T}, sacrifice Terramorphic Expanse: Search your library for a basic land, put it onto the battlefield, then shuffle [needs: cost:sacrifice, step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.tapped, field:search_library.to]
- **Bojuka Bog** (Land): If Bojuka Bog would enter, it enters tapped | Whenever Bojuka Bog enters: [targets: target player] Exile a card | {T}: add {B} [needs: replacement:would_enter, field:move_card_zone.what]
- **Forest** (Basic Land — Forest): {T}: add {G} [implemented]
- **Swamp** (Basic Land — Swamp): {T}: add {B} [implemented]
- **Mountain** (Basic Land — Mountain): {T}: add {R} [implemented]

## (B) Complex cards

### Bolas's Citadel

Type: Legendary Artifact

Oracle text:

> You may look at the top card of your library any time.
> You may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.
> {T}, Sacrifice ten nonland permanents: Each opponent loses 10 life.

Re-rendered plain English:

```
Bolas's Citadel [draft]
  [a1] scripted [needed: needs scripted:look_at_top_card_any_time]
    Oracle: You may look at the top card of your library any time.
    Scripted (engine-specific rule, not described by the fields above): look_at_top_card_any_time
    (optional: Do you want to use this ability?)
  [a2] scripted [needed: needs scripted:play_from_top_paying_life]
    Oracle: You may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.
    Scripted (engine-specific rule, not described by the fields above): play_from_top_paying_life
    (optional: Do you want to use this ability?)
  [a3] activated [needed: needs cost:sacrifice, field:life_change.who]
    Oracle: {T}, Sacrifice ten nonland permanents: Each opponent loses 10 life.
    Cost: {T}, sacrifice 10 nonland permanents you control
    Effect: Each opponent loses 10 life.
```

Player prompts:

- Bolas's Citadel: optional: Do you want to use this ability?
- Bolas's Citadel: choose what to sacrifice: Choose 10 nonland permanents you control to sacrifice.

Implementation: needed (scripted:look_at_top_card_any_time, scripted:play_from_top_paying_life, cost:sacrifice, field:life_change.who)

### Deadly Dispute

Type: Instant

Oracle text:

> As an additional cost to cast this spell, sacrifice an artifact or creature.
> Draw two cards and create a Treasure token. (It's an artifact with "{T}, Sacrifice this token: Add one mana of any color.")

Re-rendered plain English:

```
Deadly Dispute [draft]
  Cast option c1: you may use additional (from hand, cost sacrifice an artifact or creature you control) [needed]
  [a1] cast_option [needed: needs cast_option]
    Oracle: As an additional cost to cast this spell, sacrifice an artifact or creature.
  [a2] spell_effect [implemented]
    Oracle: Draw two cards and create a Treasure token. (It's an artifact with "{T}, Sacrifice this token: Add one mana of any color.")
    Effect: Draw 2 cards. Then, create a ?/? colorless Treasure artifact token.
```

Player prompts:

- Deadly Dispute: additional cost: Choose how to pay the additional cost (sacrifice an artifact or creature you control).

Implementation: needed (cast_option, cast_option:additional, cast_option:mandatory, cost:sacrifice)

### Village Rites

Type: Instant

Oracle text:

> As an additional cost to cast this spell, sacrifice a creature.
> Draw two cards.

Re-rendered plain English:

```
Village Rites [draft]
  [a1] cast_option [needed: needs cast_option, cost:sacrifice]
    Oracle: As an additional cost to cast this spell, sacrifice a creature.
    Cost: sacrifice a creature you control
  [a2] spell_effect [implemented]
    Oracle: Draw two cards.
    Effect: Draw 2 cards.
```

Player prompts:

- Village Rites: choose what to sacrifice: Choose 1 creature you control to sacrifice.

Implementation: needed (cast_option, cost:sacrifice)

### Plumb the Forbidden

Type: Instant

Oracle text:

> As an additional cost to cast this spell, you may sacrifice one or more creatures. When you do, copy this spell for each creature sacrificed this way.
> You draw a card and lose 1 life.

Re-rendered plain English:

```
Plumb the Forbidden [draft]
  Cast option c1: you may use additional (from hand, cost sacrifice X creatures you control) [needed]
  [a1] triggered (from stack) [needed: needs zone:stack, trigger:intervening_if, predicate:paid_additional_cost, step:copy, field:copy.count, field:copy.reflexive]
    Oracle: As an additional cost to cast this spell, you may sacrifice one or more creatures. When you do, copy this spell for each creature sacrificed this way.
    Trigger: Whenever a player casts Plumb the Forbidden, if the additional cost was paid
    Effect: Copy Plumb the Forbidden.
  [a2] spell_effect [needed: needs field:life_change.amount, field:life_change.lose]
    Oracle: You draw a card and lose 1 life.
    Effect: Draw a card. Then, gain 1 life.
```

Player prompts:

- Plumb the Forbidden: additional option: Do you want to pay the additional cost (sacrifice X creatures you control)?

Implementation: needed (zone:stack, trigger:intervening_if, predicate:paid_additional_cost, step:copy, field:copy.count, field:copy.reflexive, field:life_change.amount, field:life_change.lose, cast_option:additional, cost:sacrifice)

### Trail of Crumbs

Type: Enchantment

Oracle text:

> When this enchantment enters, create a Food token. (It's an artifact with "{2}, {T}, Sacrifice this token: You gain 3 life.")
> Whenever you sacrifice a Food, you may pay {1}. If you do, look at the top two cards of your library. You may reveal a permanent card from among them and put it into your hand. Put the rest on the bottom of your library in any order.

Re-rendered plain English:

```
Trail of Crumbs [draft]
  [a1] triggered [implemented]
    Oracle: When this enchantment enters, create a Food token. (It's an artifact with "{2}, {T}, Sacrifice this token: You gain 3 life.")
    Trigger: Whenever Trail of Crumbs enters
    Effect: Create a ?/? Food token.
  [a2] triggered [needed: needs trigger:sacrifice, trigger:subject, step:look_top, field:look_top.optionalCost, step:choose, field:choose.from, field:choose.fromLooked, field:choose.max, field:choose.min, field:choose.saveAs, step:reveal, field:reveal.who, field:move_card_zone.order, field:move_card_zone.position, field:move_card_zone.what]
    Oracle: Whenever you sacrifice a Food, you may pay {1}. If you do, look at the top two cards of your library. You may reveal a permanent card from among them and put it into your hand. Put the rest on the bottom of your library in any order.
    Trigger: Whenever a Food you control is sacrificed
    Effect: Look at the top two cards of your library. Then, choose a permanent from among the looked-at cards. Then, reveal the chosen object. Then, put the chosen object into your hand. Then, put the rest of the looked-at cards on the bottom of your library.
```

Player prompts:

- Trail of Crumbs: You may choose a permanent card to reveal and put into your hand.

Implementation: needed (trigger:sacrifice, trigger:subject, step:look_top, field:look_top.optionalCost, step:choose, field:choose.from, field:choose.fromLooked, field:choose.max, field:choose.min, field:choose.saveAs, step:reveal, field:reveal.who, field:move_card_zone.order, field:move_card_zone.position, field:move_card_zone.what)

### Bitter Triumph

Type: Instant

Oracle text:

> As an additional cost to cast this spell, discard a card or pay 3 life.
> Destroy target creature or planeswalker.

Re-rendered plain English:

```
Bitter Triumph [draft]
  [a1] scripted [needed: needs scripted:additional_cost_discard_or_life]
    Oracle: As an additional cost to cast this spell, discard a card or pay 3 life.
    Scripted (engine-specific rule, not described by the fields above): additional_cost_discard_or_life
  [a2] spell_effect [implemented]
    Oracle: Destroy target creature or planeswalker.
    Target t1: target creature or planeswalker  <- prompt: "Choose target creature or planeswalker"
    Effect: Destroy target creature or planeswalker.
```

Player prompts:

- Choose target creature or planeswalker: Choose target creature or planeswalker

Implementation: needed (scripted:additional_cost_discard_or_life)

### Chaos Warp

Type: Instant

Oracle text:

> The owner of target permanent shuffles it into their library, then reveals the top card of their library. If it's a permanent card, they put it onto the battlefield.

Re-rendered plain English:

```
Chaos Warp [draft]
  [a1] spell_effect [needed: needs field:move_card_zone.shuffle, field:move_card_zone.who, step:reveal, field:reveal.saveAs, field:reveal.what, field:reveal.who, step:if_else, field:if_else.if, field:if_else.then, predicate:matches]
    Oracle: The owner of target permanent shuffles it into their library, then reveals the top card of their library. If it's a permanent card, they put it onto the battlefield.
    Target t1: target permanent  <- prompt: "Choose target permanent."
    Effect: Put target permanent into its owner's library. Then, reveal the target. Then, if that object is a permanent: put that object onto the battlefield.
```

Player prompts:

- Chaos Warp: choose a target: Choose target permanent.

Implementation: needed (field:move_card_zone.shuffle, field:move_card_zone.who, step:reveal, field:reveal.saveAs, field:reveal.what, field:reveal.who, step:if_else, field:if_else.if, field:if_else.then, predicate:matches)

### Deadly Rollick

Type: Instant

Oracle text:

> If you control a commander, you may cast this spell without paying its mana cost.
> Exile target creature.

Re-rendered plain English:

```
Deadly Rollick [draft]
  Cast option c1: you may use alternative (from hand, cost , replaces mana cost) [needed]
  [a1] cast_option [needed: needs cast_option, filter:isCommander, condition_when:on_cast]
    Oracle: If you control a commander, you may cast this spell without paying its mana cost.
    Condition (on_cast): you control a commander permanent
    (optional: Do you want to use this ability?)
  [a2] spell_effect [implemented]
    Oracle: Exile target creature.
    Target t1: target creature  <- prompt: "Choose target creature"
    Effect: Exile target creature.
```

Player prompts:

- Deadly Rollick: optional: Do you want to use this ability?
- Choose target creature: Choose target creature
- Deadly Rollick: alternative option: Do you want to cast it using its alternative cost?

Implementation: needed (cast_option, filter:isCommander, condition_when:on_cast, cast_option:alternative, cast_option:conditional)

### Kolaghan's Command

Type: Instant

Oracle text:

> Choose two —
> • Return target creature card from your graveyard to your hand.
> • Target player discards a card.
> • Destroy target artifact.
> • Kolaghan's Command deals 2 damage to any target.

Re-rendered plain English:

```
Kolaghan's Command [draft]
  [a1] spell_effect [needed: needs modes, modes:multiple, field:discard.who, field:damage_target.source]
    Oracle: Choose two — / • Return target creature card from your graveyard to your hand. / • Target player discards a card. / • Destroy target artifact. / • Kolaghan's Command deals 2 damage to any target.
    Modes: choose 2  <- prompt: "Choose two modes (each different)."
      - Put target creature card in your graveyard into your hand. (target: target creature card in your graveyard)
      - Target player discard a card. (target: target player)
      - Destroy target artifact. (target: target artifact)
      - Kolaghan's Command deals 2 damage to target. (target: target)
```

Player prompts:

- Kolaghan's Command: choose modes: Choose two modes (each different).
- Choose a creature card: Choose a creature card
- Choose target player: Choose target player
- Choose target artifact: Choose target artifact
- Choose any target: Choose any target
- Kolaghan's Command: discard: Choose a card to discard.

Implementation: needed (modes, modes:multiple, field:discard.who, field:damage_target.source)

### Toxic Deluge

Type: Sorcery

Oracle text:

> As an additional cost to cast this spell, pay X life.
> All creatures get -X/-X until end of turn.

Re-rendered plain English:

```
Toxic Deluge [draft]
  Cast option c1: you may use additional (from hand, cost pay life equal to X) [needed]
  [a1] cast_option [needed: needs cast_option]
    Oracle: As an additional cost to cast this spell, pay X life.
  [a2] spell_effect [needed: needs quantity:math, field:mass_pump.amountLockedOn, field:mass_pump.filter]
    Oracle: All creatures get -X/-X until end of turn.
    Effect: All creatures get +-1 x X/+-1 x X until end of turn.
```

Player prompts:

- Toxic Deluge: additional cost: Choose how to pay the additional cost (pay life equal to X).

Implementation: needed (cast_option, quantity:math, field:mass_pump.amountLockedOn, field:mass_pump.filter, cast_option:additional, cast_option:mandatory, cost:life)

### Pernicious Deed

Type: Enchantment

Oracle text:

> {X}, Sacrifice this enchantment: Destroy each artifact, creature, and enchantment with mana value X or less.

Re-rendered plain English:

```
Pernicious Deed [draft]
  [a1] activated [needed: needs cost:x, cost:sacrifice, field:destroy_all.filter]
    Oracle: {X}, Sacrifice this enchantment: Destroy each artifact, creature, and enchantment with mana value X or less.
    Cost: {X}, sacrifice Pernicious Deed
    Effect: Destroy each artifact, creature, or enchantment.
    X prompt: "Choose X."
```

Player prompts:

- Choose X: Choose X.

Implementation: needed (cost:x, cost:sacrifice, field:destroy_all.filter)

### Woe Strider

Type: Creature — Horror

Oracle text:

> When this creature enters, create a 0/1 white Goat creature token.
> Sacrifice another creature: Scry 1.
> Escape—{3}{B}{B}, Exile four other cards from your graveyard. (You may cast this card from your graveyard for its escape cost.)
> This creature escapes with two +1/+1 counters on it.

Re-rendered plain English:

```
Woe Strider [draft]
  Cast option c1: you may use escape (from graveyard, cost {3}{B}{B}, exile 4 other cards in your graveyard, replaces mana cost) [needed]
  [a1] triggered [implemented]
    Oracle: When this creature enters, create a 0/1 white Goat creature token.
    Trigger: Whenever Woe Strider enters
    Effect: Create a 0/1 white Goat creature token.
  [a2] activated [needed: needs cost:sacrifice, step:scry]
    Oracle: Sacrifice another creature: Scry 1.
    Cost: sacrifice an another creature you control
    Effect: Scry 1.
  [a3] replacement [needed: needs replacement:would_enter]
    Oracle: This creature escapes with two +1/+1 counters on it.
    Replacement: If Woe Strider would enter (only if it was cast with escape), modify it: {"counters":{"+1/+1":2}}
```

Player prompts:

- Woe Strider: choose what to sacrifice: Choose 1 another creature you control to sacrifice.
- Woe Strider: escape option: Do you want to cast it using its escape cost ({3}{B}{B}, exile 4 other cards in your graveyard)?

Implementation: needed (cost:sacrifice, step:scry, replacement:would_enter, cast_option:escape, cost:exileFrom)

### Zulaport Cutthroat

Type: Creature — Human Rogue Ally

Oracle text:

> Whenever this creature or another creature you control dies, each opponent loses 1 life and you gain 1 life.

Re-rendered plain English:

```
Zulaport Cutthroat [draft]
  [a1] triggered [needed: needs trigger:multi_event, trigger:subject, field:life_change.amount, field:life_change.lose, field:life_change.who]
    Oracle: Whenever this creature or another creature you control dies, each opponent loses 1 life and you gain 1 life.
    Trigger: Whenever Zulaport Cutthroat dies or an another creature you control dies
    Effect: Each opponent gains 1 life. Then, gain 1 life.
```

Player prompts:

- (none: no decisions)

Implementation: needed (trigger:multi_event, trigger:subject, field:life_change.amount, field:life_change.lose, field:life_change.who)

### Grim Hireling

Type: Creature — Tiefling Rogue

Oracle text:

> Whenever one or more creatures you control deal combat damage to a player, create two Treasure tokens.
> {B}, Sacrifice X Treasures: Target creature gets -X/-X until end of turn. Activate only as a sorcery.

Re-rendered plain English:

```
Grim Hireling [draft]
  [a1] triggered [needed: needs trigger:batch, trigger:subject]
    Oracle: Whenever one or more creatures you control deal combat damage to a player, create two Treasure tokens.
    Trigger: Whenever one or more creatures you control deal combat damage to a player
    Effect: Create two ?/? Treasure tokens.
  [a2] activated [needed: needs cost:sacrifice, quantity:math]
    Oracle: {B}, Sacrifice X Treasures: Target creature gets -X/-X until end of turn. Activate only as a sorcery.
    Cost: {B}, sacrifice X Treasures you control
    Timing: sorcery
    Target t1: target creature  <- prompt: "Choose target creature"
    Effect: Target creature gets +0 - X/+0 - X until end of turn.
    X prompt: "Choose a value for X (the amount used in the cost)."
```

Player prompts:

- Choose target creature: Choose target creature
- Grim Hireling: choose X: Choose a value for X (the amount used in the cost).
- Grim Hireling: choose what to sacrifice: Choose X Treasures you control to sacrifice.

Implementation: needed (trigger:batch, trigger:subject, cost:sacrifice, quantity:math)

### Jadar, Ghoulcaller of Nephalia

Type: Legendary Creature — Human Wizard

Oracle text:

> At the beginning of your end step, if you control no creatures with decayed, create a 2/2 black Zombie creature token with decayed. (It can't block. When it attacks, sacrifice it at end of combat.)

Re-rendered plain English:

```
Jadar, Ghoulcaller of Nephalia [draft]
  [a1] triggered [needed: needs trigger:intervening_if, predicate:not, field:create_tokens.tokenAbilities]
    Oracle: At the beginning of your end step, if you control no creatures with decayed, create a 2/2 black Zombie creature token with decayed. (It can't block. When it attacks, sacrifice it at end of combat.)
    Trigger: At the beginning of your end step, if it is not true that you control a creature with decayed
    Effect: Create a 2/2 black Zombie creature token and "Decayed".
```

Player prompts:

- (none: no decisions)

Implementation: needed (trigger:intervening_if, predicate:not, field:create_tokens.tokenAbilities)

### Ophiomancer

Type: Creature — Human Shaman

Oracle text:

> At the beginning of each upkeep, if you control no Snakes, create a 1/1 black Snake creature token with deathtouch.

Re-rendered plain English:

```
Ophiomancer [draft]
  [a1] triggered [needed: needs trigger:intervening_if, predicate:not, field:create_tokens.tokenAbilities]
    Oracle: At the beginning of each upkeep, if you control no Snakes, create a 1/1 black Snake creature token with deathtouch.
    Trigger: At the beginning of each upkeep, if it is not true that you control a Snake
    Effect: Create a 1/1 black Snake creature token and "Deathtouch".
```

Player prompts:

- (none: no decisions)

Implementation: needed (trigger:intervening_if, predicate:not, field:create_tokens.tokenAbilities)

### Chatterfang, Squirrel General

Type: Legendary Creature — Squirrel Warrior

Oracle text:

> Forestwalk (This creature can't be blocked as long as defending player controls a Forest.)
> If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.
> {B}, Sacrifice X Squirrels: Target creature gets +X/-X until end of turn.

Re-rendered plain English:

```
Chatterfang, Squirrel General [draft]
  [a1] keyword [needed: needs keyword:landwalk]
    Oracle: Forestwalk (This creature can't be blocked as long as defending player controls a Forest.)
    Keyword: landwalk Forest
  [a2] replacement [needed: needs replacement:would_create_token, quantity:event_amount]
    Oracle: If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.
    Replacement: If you would create token, also: create that many 1/1 green Squirrel creature tokens
  [a3] activated [needed: needs cost:sacrifice, quantity:X, quantity:math]
    Oracle: {B}, Sacrifice X Squirrels: Target creature gets +X/-X until end of turn.
    Cost: {B}, sacrifice X Squirrels you control
    Target t1: target creature  <- prompt: "Choose target creature."
    Effect: Target creature gets +X/+-1 x X until end of turn.
    X prompt: "Choose a value for X (the amount used in the cost)."
```

Player prompts:

- Chatterfang, Squirrel General: choose a target: Choose target creature.
- Chatterfang, Squirrel General: choose X: Choose a value for X (the amount used in the cost).
- Chatterfang, Squirrel General: choose what to sacrifice: Choose X Squirrels you control to sacrifice.

Implementation: needed (keyword:landwalk, replacement:would_create_token, quantity:event_amount, cost:sacrifice, quantity:X, quantity:math)

### Academy Manufactor

Type: Artifact Creature — Assembly-Worker

Oracle text:

> If you would create a Clue, Food, or Treasure token, instead create one of each.

Re-rendered plain English:

```
Academy Manufactor [draft]
  [a1] replacement [needed: needs replacement:would_create_token, quantity:event_amount]
    Oracle: If you would create a Clue, Food, or Treasure token, instead create one of each.
    Replacement: If a Clue, Food, or Treasure you control would create token, instead: create that many ?/? colorless Clue artifact tokens, then create that many ?/? colorless Food artifact tokens, then create that many ?/? colorless Treasure artifact tokens
```

Player prompts:

- (none: no decisions)

Implementation: needed (replacement:would_create_token, quantity:event_amount)

### Witch's Oven

Type: Artifact

Oracle text:

> {T}, Sacrifice a creature: Create a Food token. If the sacrificed creature's toughness was 4 or greater, create two Food tokens instead. (They're artifacts with "{2}, {T}, Sacrifice this token: You gain 3 life.")

Re-rendered plain English:

```
Witch's Oven [draft]
  [a1] activated [needed: needs ref:sacrificed, cost:sacrifice, step:if_else, field:if_else.else, field:if_else.if, field:if_else.then, predicate:stat]
    Oracle: {T}, Sacrifice a creature: Create a Food token. If the sacrificed creature's toughness was 4 or greater, create two Food tokens instead. (They're artifacts with "{2}, {T}, Sacrifice this token: You gain 3 life.")
    Cost: {T}, sacrifice a creature you control
    Effect: If the sacrificed permanent's toughness is 4 or greater: create two ?/? Food tokens; otherwise create a ?/? Food token.
```

Player prompts:

- Witch's Oven: choose what to sacrifice: Choose 1 creature you control to sacrifice.

Implementation: needed (ref:sacrificed, cost:sacrifice, step:if_else, field:if_else.else, field:if_else.if, field:if_else.then, predicate:stat)

### Mirkwood Bats

Type: Creature — Bat

Oracle text:

> Flying
> Whenever you create or sacrifice a token, each opponent loses 1 life.

Re-rendered plain English:

```
Mirkwood Bats [draft]
  [a1] keyword [implemented]
    Oracle: Flying
    Keyword: flying
  [a2] triggered [needed: needs trigger:token_created, trigger:subject, trigger:multi_event, trigger:sacrifice, field:life_change.who]
    Oracle: Whenever you create or sacrifice a token, each opponent loses 1 life.
    Trigger: Whenever a player creates a token permanent you control or token permanent you control is sacrificed
    Effect: Each opponent loses 1 life.
```

Player prompts:

- (none: no decisions)

Implementation: needed (trigger:token_created, trigger:subject, trigger:multi_event, trigger:sacrifice, field:life_change.who)

### Dictate of Erebos

Type: Enchantment

Oracle text:

> Flash
> Whenever a creature you control dies, each opponent sacrifices a creature of their choice.

Re-rendered plain English:

```
Dictate of Erebos [draft]
  [a1] keyword [implemented]
    Oracle: Flash
    Keyword: flash
  [a2] triggered [needed: needs trigger:subject, field:sacrifice_permanent.filter, field:sacrifice_permanent.who]
    Oracle: Whenever a creature you control dies, each opponent sacrifices a creature of their choice.
    Trigger: Whenever a creature you control dies
    Effect: Each opponent sacrifices a creature.
```

Player prompts:

- Dictate of Erebos: sacrifice: Choose a permanent to sacrifice.

Implementation: needed (trigger:subject, field:sacrifice_permanent.filter, field:sacrifice_permanent.who)

### Life from the Loam

Type: Sorcery

Oracle text:

> Return up to three target land cards from your graveyard to your hand.
> Dredge 3 (If you would draw a card, you may mill three cards instead. If you do, return this card from your graveyard to your hand.)

Re-rendered plain English:

```
Life from the Loam [draft]
  [a1] spell_effect [needed: needs targets:multi, targets:variable_count]
    Oracle: Return up to three target land cards from your graveyard to your hand.
    Target t1: up to 3 target land cards in your graveyard  <- prompt: "Choose up to three land cards"
    Effect: Put up to 3 target land cards in your graveyard into your hand.
  [a2] keyword [implemented]
    Oracle: Dredge 3 (If you would draw a card, you may mill three cards instead. If you do, return this card from your graveyard to your hand.)
    Keyword: dredge 3
```

Player prompts:

- Choose up to three land cards: Choose up to three land cards

Implementation: needed (targets:multi, targets:variable_count)

### Ramunap Excavator

Type: Creature — Snake Cleric

Oracle text:

> You may play lands from your graveyard.

Re-rendered plain English:

```
Ramunap Excavator [draft]
  [a1] scripted [needed: needs scripted:play_lands_from_graveyard]
    Oracle: You may play lands from your graveyard.
    Scripted (engine-specific rule, not described by the fields above): play_lands_from_graveyard
    (optional: Do you want to use this ability?)
```

Player prompts:

- Ramunap Excavator: optional: Do you want to use this ability?

Implementation: needed (scripted:play_lands_from_graveyard)

### Ruthless Technomancer

Type: Creature — Human Wizard

Oracle text:

> When this creature enters, you may sacrifice another creature you control. If you do, create a number of Treasure tokens equal to that creature's power.
> {2}{B}, Sacrifice X artifacts: Return target creature card with power X or less from your graveyard to the battlefield. X can't be 0.

Re-rendered plain English:

```
Ruthless Technomancer [draft]
  [a1] triggered [needed: needs ref:sacrificed, field:sacrifice_permanent.filter, quantity:stat, predicate:step_done]
    Oracle: When this creature enters, you may sacrifice another creature you control. If you do, create a number of Treasure tokens equal to that creature's power.
    Trigger: Whenever Ruthless Technomancer enters
    Effect: You may sacrifice an another creature you control. Then, IF you did (sac): create the sacrificed permanent's power ?/? Treasure tokens.
  [a2] activated [needed: needs scripted:x_cant_be_zero, cost:sacrifice]
    Oracle: {2}{B}, Sacrifice X artifacts: Return target creature card with power X or less from your graveyard to the battlefield. X can't be 0.
    Cost: {2}{B}, sacrifice X artifacts you control
    Target t1: target creature card with power less than or equal to X in your graveyard  <- prompt: "Choose a creature card"
    Effect: Return target creature card with power less than or equal to X in your graveyard from the graveyard to the battlefield.
    Scripted (engine-specific rule, not described by the fields above): x_cant_be_zero
    X prompt: "Choose X; X must be at least 1."
```

Player prompts:

- Ruthless Technomancer: optional: Do you want to sacrifice an another creature you control?
- Choose a creature card: Choose a creature card
- Choose X: Choose X; X must be at least 1.
- Ruthless Technomancer: choose what to sacrifice: Choose X artifacts you control to sacrifice.

Implementation: needed (ref:sacrificed, field:sacrifice_permanent.filter, quantity:stat, predicate:step_done, scripted:x_cant_be_zero, cost:sacrifice)

### Torment of Hailfire

Type: Sorcery

Oracle text:

> Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card.

Re-rendered plain English:

```
Torment of Hailfire [draft]
  [a1] spell_effect [needed: needs scripted:torment_of_hailfire]
    Oracle: Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card.
    Scripted (engine-specific rule, not described by the fields above): torment_of_hailfire
```

Player prompts:

- (none: no decisions)

Implementation: needed (scripted:torment_of_hailfire)

### Bloodghast

Type: Creature — Vampire Spirit

Oracle text:

> This creature can't block.
> This creature has haste as long as an opponent has 10 or less life.
> Landfall — Whenever a land you control enters, you may return this card from your graveyard to the battlefield.

Re-rendered plain English:

```
Bloodghast [draft]
  [a1] static [needed: needs static]
    Oracle: This creature can't block.
    Static: Bloodghast can't block
  [a2] static [needed: needs static]
    Oracle: This creature has haste as long as an opponent has 10 or less life.
    Static: Bloodghast has haste as long as an opponent's life total is 10 or less
  [a3] triggered (from graveyard) [needed: needs zone:graveyard, trigger:subject]
    Oracle: Landfall — Whenever a land you control enters, you may return this card from your graveyard to the battlefield.
    Trigger: Whenever a land you control enters
    Effect: Return Bloodghast from the graveyard to the battlefield.
    (optional: Do you want to return Bloodghast from the graveyard to the battlefield?)
```

Player prompts:

- Bloodghast: optional: Do you want to return Bloodghast from the graveyard to the battlefield?

Implementation: needed (static, zone:graveyard, trigger:subject)

### Unexpected Windfall

Type: Instant

Oracle text:

> As an additional cost to cast this spell, discard a card.
> Draw two cards and create two Treasure tokens. (They're artifacts with "{T}, Sacrifice this token: Add one mana of any color.")

Re-rendered plain English:

```
Unexpected Windfall [draft]
  Cast option c1: you may use additional (from hand, cost discard a card in your hand) [needed]
  [a1] cast_option [needed: needs cast_option]
    Oracle: As an additional cost to cast this spell, discard a card.
  [a2] spell_effect [implemented]
    Oracle: Draw two cards and create two Treasure tokens.
    Effect: Draw 2 cards. Then, create two ?/? colorless Treasure artifact tokens.
```

Player prompts:

- Unexpected Windfall: additional cost: Choose how to pay the additional cost (discard a card in your hand).

Implementation: needed (cast_option, cast_option:additional, cast_option:mandatory, cost:discard)

### Exotic Orchard

Type: Land

Oracle text:

> {T}: Add one mana of any color that a land an opponent controls could produce.

Re-rendered plain English:

```
Exotic Orchard [draft]
  [a1] mana [needed: needs scripted:colors_lands_opponents_control_could_produce, mana:variable]
    Oracle: {T}: Add one mana of any color that a land an opponent controls could produce.
    Cost: {T}
    Scripted (engine-specific rule, not described by the fields above): colors_lands_opponents_control_could_produce
    Mana: add one mana of any color
```

Player prompts:

- (none: no decisions)

Implementation: needed (scripted:colors_lands_opponents_control_could_produce, mana:variable)

### Overgrown Tomb

Type: Land — Swamp Forest

Oracle text:

> ({T}: Add {B} or {G}.)
> As this land enters, you may pay 2 life. If you don't, it enters tapped.

Re-rendered plain English:

```
Overgrown Tomb [draft]
  [a1] mana [implemented]
    Oracle: ({T}: Add {B} or {G}.)
    Cost: {T}
    Mana: add {B} and {G}
  [a2] replacement [needed: needs replacement:would_enter, predicate:not, predicate:step_done]
    Oracle: As this land enters, you may pay 2 life. If you don't, it enters tapped.
    Replacement: If Overgrown Tomb would enter, also: lose 2 life, then tap Overgrown Tomb
```

Player prompts:

- Overgrown Tomb: optional: Do you want to lose 2 life?

Implementation: needed (replacement:would_enter, predicate:not, predicate:step_done)

### Blood Crypt

Type: Land — Swamp Mountain

Oracle text:

> ({T}: Add {B} or {R}.)
> As this land enters, you may pay 2 life. If you don't, it enters tapped.

Re-rendered plain English:

```
Blood Crypt [draft]
  [a1] mana [implemented]
    Oracle: ({T}: Add {B} or {R}.)
    Cost: {T}
    Mana: add {B} and {R}
  [a2] replacement [needed: needs replacement:would_enter, predicate:not, predicate:step_done]
    Oracle: As this land enters, you may pay 2 life. If you don't, it enters tapped.
    Replacement: If Blood Crypt would enter, also: lose 2 life, then tap Blood Crypt
```

Player prompts:

- Blood Crypt: optional: Do you want to lose 2 life?

Implementation: needed (replacement:would_enter, predicate:not, predicate:step_done)

### Stomping Ground

Type: Land — Mountain Forest

Oracle text:

> ({T}: Add {R} or {G}.)
> As this land enters, you may pay 2 life. If you don't, it enters tapped.

Re-rendered plain English:

```
Stomping Ground [draft]
  [a1] mana [implemented]
    Oracle: ({T}: Add {R} or {G}.)
    Cost: {T}
    Mana: add {R} and {G}
  [a2] replacement [needed: needs replacement:would_enter, predicate:not, predicate:step_done]
    Oracle: As this land enters, you may pay 2 life. If you don't, it enters tapped.
    Replacement: If Stomping Ground would enter, also: lose 2 life, then tap Stomping Ground
```

Player prompts:

- Stomping Ground: optional: Do you want to lose 2 life?

Implementation: needed (replacement:would_enter, predicate:not, predicate:step_done)

### Ziatora's Proving Ground

Type: Land — Swamp Mountain Forest

Oracle text:

> ({T}: Add {B}, {R}, or {G}.)
> This land enters tapped.
> Cycling {3} ({3}, Discard this card: Draw a card.)

Re-rendered plain English:

```
Ziatora's Proving Ground [draft]
  [a1] mana [implemented]
    Oracle: ({T}: Add {B}, {R}, or {G}.)
    Cost: {T}
    Mana: add {B} and {R} and {G}
  [a2] replacement [needed: needs replacement:would_enter]
    Oracle: This land enters tapped.
    Replacement: If Ziatora's Proving Ground would enter, it enters tapped
  [a3] activated (from hand) [needed: needs zone:hand, cost:discard]
    Oracle: Cycling {3} ({3}, Discard this card: Draw a card.)
    Cost: {3}, discard Ziatora's Proving Ground
    Effect: Draw a card.
```

Player prompts:

- (none: no decisions)

Implementation: needed (replacement:would_enter, zone:hand, cost:discard)

### Woodland Cemetery

Type: Land

Oracle text:

> This land enters tapped unless you control a Swamp or a Forest.
> {T}: Add {B} or {G}.

Re-rendered plain English:

```
Woodland Cemetery [draft]
  [a1] replacement [needed: needs replacement:would_enter]
    Oracle: This land enters tapped unless you control a Swamp or a Forest.
    Replacement: If Woodland Cemetery would enter (only if it is not true that you control a Swamp or Forest), it enters tapped
  [a2] mana [implemented]
    Oracle: {T}: Add {B} or {G}.
    Cost: {T}
    Mana: add {B} and {G}
```

Player prompts:

- (none: no decisions)

Implementation: needed (replacement:would_enter)

### Dragonskull Summit

Type: Land

Oracle text:

> This land enters tapped unless you control a Swamp or a Mountain.
> {T}: Add {B} or {R}.

Re-rendered plain English:

```
Dragonskull Summit [draft]
  [a1] replacement [needed: needs replacement:would_enter]
    Oracle: This land enters tapped unless you control a Swamp or a Mountain.
    Replacement: If Dragonskull Summit would enter (only if it is not true that you control a Swamp or Mountain), it enters tapped
  [a2] mana [implemented]
    Oracle: {T}: Add {B} or {R}.
    Cost: {T}
    Mana: add {B} and {R}
```

Player prompts:

- (none: no decisions)

Implementation: needed (replacement:would_enter)

### Rootbound Crag

Type: Land

Oracle text:

> This land enters tapped unless you control a Mountain or a Forest.
> {T}: Add {R} or {G}.

Re-rendered plain English:

```
Rootbound Crag [draft]
  [a1] replacement [needed: needs replacement:would_enter]
    Oracle: This land enters tapped unless you control a Mountain or a Forest.
    Replacement: If Rootbound Crag would enter (only if it is not true that you control a Mountain or Forest), it enters tapped
  [a2] mana [implemented]
    Oracle: {T}: Add {R} or {G}.
    Cost: {T}
    Mana: add {R} and {G}
```

Player prompts:

- (none: no decisions)

Implementation: needed (replacement:would_enter)

### Cinder Glade

Type: Land — Mountain Forest

Oracle text:

> ({T}: Add {R} or {G}.)
> This land enters tapped unless you control two or more basic lands.

Re-rendered plain English:

```
Cinder Glade [draft]
  [a1] mana [implemented]
    Oracle: ({T}: Add {R} or {G}.)
    Cost: {T}
    Mana: add {R} and {G}
  [a2] replacement [needed: needs replacement:would_enter]
    Oracle: This land enters tapped unless you control two or more basic lands.
    Replacement: If Cinder Glade would enter (only if it is not true that you control two or more basic lands), it enters tapped
```

Player prompts:

- (none: no decisions)

Implementation: needed (replacement:would_enter)

### Smoldering Marsh

Type: Land — Swamp Mountain

Oracle text:

> ({T}: Add {B} or {R}.)
> This land enters tapped unless you control two or more basic lands.

Re-rendered plain English:

```
Smoldering Marsh [draft]
  [a1] mana [implemented]
    Oracle: ({T}: Add {B} or {R}.)
    Cost: {T}
    Mana: add {B} and {R}
  [a2] replacement [needed: needs replacement:would_enter]
    Oracle: This land enters tapped unless you control two or more basic lands.
    Replacement: If Smoldering Marsh would enter (only if it is not true that you control two or more basic lands), it enters tapped
```

Player prompts:

- (none: no decisions)

Implementation: needed (replacement:would_enter)

### Fabled Passage

Type: Land

Oracle text:

> {T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. Then if you control four or more lands, untap that land.

Re-rendered plain English:

```
Fabled Passage [draft]
  [a1] activated [needed: needs ref:created, cost:sacrifice, step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.tapped, field:search_library.to]
    Oracle: {T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. Then if you control four or more lands, untap that land.
    Cost: {T}, sacrifice Fabled Passage
    Effect: Search your library for a basic land, put it onto the battlefield, then shuffle. Then, IF you control four or more lands: untap the token just created.
```

Player prompts:

- Fabled Passage: search: Choose a basic land from the library.

Implementation: needed (ref:created, cost:sacrifice, step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.tapped, field:search_library.to)

### Myriad Landscape

Type: Land

Oracle text:

> This land enters tapped.
> {T}: Add {C}.
> {2}, {T}, Sacrifice this land: Search your library for up to two basic land cards that share a land type, put them onto the battlefield tapped, then shuffle.

Re-rendered plain English:

```
Myriad Landscape [draft]
  [a1] replacement [needed: needs replacement:would_enter]
    Oracle: This land enters tapped.
    Replacement: If Myriad Landscape would enter, it enters tapped
  [a2] mana [implemented]
    Oracle: {T}: Add {C}.
    Cost: {T}
    Mana: add {C}
  [a3] activated [needed: needs cost:sacrifice, step:search_library, field:search_library.count, field:search_library.filter, field:search_library.min, field:search_library.sharesLandType, field:search_library.shuffle, field:search_library.tapped, field:search_library.to, field:search_library.upTo]
    Oracle: {2}, {T}, Sacrifice this land: Search your library for up to two basic land cards that share a land type, put them onto the battlefield tapped, then shuffle.
    Cost: {2}, {T}, sacrifice Myriad Landscape
    Effect: Search your library for a basic land, put it onto the battlefield, then shuffle.
```

Player prompts:

- Myriad Landscape: search: Choose a basic land from the library.

Implementation: needed (replacement:would_enter, cost:sacrifice, step:search_library, field:search_library.count, field:search_library.filter, field:search_library.min, field:search_library.sharesLandType, field:search_library.shuffle, field:search_library.tapped, field:search_library.to, field:search_library.upTo)

### Takenuma, Abandoned Mire

Type: Legendary Land

Oracle text:

> {T}: Add {B}.
> Channel — {3}{B}, Discard this card: Mill three cards, then return a creature or planeswalker card from your graveyard to your hand. This ability costs {1} less to activate for each legendary creature you control.

Re-rendered plain English:

```
Takenuma, Abandoned Mire [draft]
  [a1] mana [implemented]
    Oracle: {T}: Add {B}.
    Cost: {T}
    Mana: add {B}
  [a2] activated (from hand) [needed: needs zone:hand, cost_reduction, cost:discard, field:move_card_zone.filter, field:move_card_zone.from, field:move_card_zone.what]
    Oracle: Channel — {3}{B}, Discard this card: Mill three cards, then return a creature or planeswalker card from your graveyard to your hand. This ability costs {1} less to activate for each legendary creature you control.
    Cost: {3}{B}, discard Takenuma, Abandoned Mire
    Effect: Mill 3 cards. Then, put a card into your hand.
    Cost reduction: this ability costs {1} less for each legendary creature you control
    Keyword: channel
```

Player prompts:

- (none: no decisions)

Implementation: needed (zone:hand, cost_reduction, cost:discard, field:move_card_zone.filter, field:move_card_zone.from, field:move_card_zone.what)

### Boseiju, Who Endures

Type: Legendary Land

Oracle text:

> {T}: Add {G}.
> Channel — {1}{G}, Discard this card: Destroy target artifact, enchantment, or nonbasic land an opponent controls. That player may search their library for a land card with a basic land type, put it onto the battlefield, then shuffle. This ability costs {1} less to activate for each legendary creature you control.

Re-rendered plain English:

```
Boseiju, Who Endures [draft]
  [a1] mana [implemented]
    Oracle: {T}: Add {G}.
    Cost: {T}
    Mana: add {G}
  [a2] activated (from hand) [needed: needs zone:hand, cost_reduction, cost:discard, step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.to, field:search_library.who]
    Oracle: Channel — {1}{G}, Discard this card: Destroy target artifact, enchantment, or nonbasic land an opponent controls. That player may search their library for a land card with a basic land type, put it onto the battlefield, then shuffle. This ability costs {1} less to activate for each legendary creature you control.
    Cost: {1}{G}, discard Boseiju, Who Endures
    Target t1: target artifact, enchantment, or nonbasic land an opponent controls  <- prompt: "Choose target artifact, enchantment, or nonbasic land an opponent controls."
    Effect: Destroy target artifact, enchantment, or nonbasic land an opponent controls. Then, you may its controller searches their library for a land with a basic land type, put it onto the battlefield, then shuffle.
    Cost reduction: this ability costs {1} less for each legendary creature you control
```

Player prompts:

- Boseiju, Who Endures: choose a target: Choose target artifact, enchantment, or nonbasic land an opponent controls.
- Boseiju, Who Endures: optional: Do you want to its controller searches their library for a land with a basic land type, put it onto the battlefield, then shuffle?

Implementation: needed (zone:hand, cost_reduction, cost:discard, step:search_library, field:search_library.count, field:search_library.filter, field:search_library.shuffle, field:search_library.to, field:search_library.who)

## Kernel to-do: missing capabilities across this deck

| capability | cards | needing it |
|---|---|---|
| `cost:sacrifice` | 22 | Gilded Goose; Bolas's Citadel; Deadly Dispute; Village Rites; Plumb the Forbidden; Pernicious Deed; Ashnod's Altar; Phyrexian Altar; Viscera Seer; Goblin Bombardment; Woe Strider; Grim Hireling; Chatterfang, Squirrel General; Witch's Oven; Ruthless Technomancer; Savvy Hunter; Professional Face-Breaker; Jund Panorama; Evolving Wilds; Terramorphic Expanse; Fabled Passage; Myriad Landscape |
| `trigger:subject` | 18 | Korvold, Fae-Cursed King; Skullclamp; Trail of Crumbs; Mayhem Devil; Pitiless Plunderer; Blood Artist; Zulaport Cutthroat; Grim Hireling; Tireless Provisioner; Mirkwood Bats; Moldervine Reclamation; Dictate of Erebos; Grave Pact; Mazirek, Kraul Death Priest; Bloodghast; Ogre Slumlord; Professional Face-Breaker; Avenger of Zendikar |
| `replacement:would_enter` | 13 | Woe Strider; Overgrown Tomb; Blood Crypt; Stomping Ground; Ziatora's Proving Ground; Savage Lands; Woodland Cemetery; Dragonskull Summit; Rootbound Crag; Cinder Glade; Smoldering Marsh; Myriad Landscape; Bojuka Bog |
| `field:search_library.count` | 12 | Three Visits; Nature's Lore; Farseek; Demonic Tutor; Worldly Tutor; Assassin's Trophy; Jund Panorama; Evolving Wilds; Terramorphic Expanse; Fabled Passage; Myriad Landscape; Boseiju, Who Endures |
| `field:search_library.filter` | 12 | Three Visits; Nature's Lore; Farseek; Demonic Tutor; Worldly Tutor; Assassin's Trophy; Jund Panorama; Evolving Wilds; Terramorphic Expanse; Fabled Passage; Myriad Landscape; Boseiju, Who Endures |
| `field:search_library.shuffle` | 12 | Three Visits; Nature's Lore; Farseek; Demonic Tutor; Worldly Tutor; Assassin's Trophy; Jund Panorama; Evolving Wilds; Terramorphic Expanse; Fabled Passage; Myriad Landscape; Boseiju, Who Endures |
| `field:search_library.to` | 12 | Three Visits; Nature's Lore; Farseek; Demonic Tutor; Worldly Tutor; Assassin's Trophy; Jund Panorama; Evolving Wilds; Terramorphic Expanse; Fabled Passage; Myriad Landscape; Boseiju, Who Endures |
| `step:search_library` | 12 | Three Visits; Nature's Lore; Farseek; Demonic Tutor; Worldly Tutor; Assassin's Trophy; Jund Panorama; Evolving Wilds; Terramorphic Expanse; Fabled Passage; Myriad Landscape; Boseiju, Who Endures |
| `field:damage_target.source` | 10 | Talisman of Resilience; Talisman of Indulgence; Talisman of Impulse; Kolaghan's Command; Goblin Bombardment; Mayhem Devil; Ziatora, the Incinerator; Llanowar Wastes; Sulfurous Springs; Karplusan Forest |
| `field:search_library.tapped` | 6 | Farseek; Jund Panorama; Evolving Wilds; Terramorphic Expanse; Fabled Passage; Myriad Landscape |
| `mana:variable` | 6 | Arcane Signet; Birds of Paradise; Gilded Goose; Phyrexian Altar; Command Tower; Exotic Orchard |
| `cast_option` | 5 | Deadly Dispute; Village Rites; Deadly Rollick; Toxic Deluge; Unexpected Windfall |
| `field:life_change.amount` | 5 | Plumb the Forbidden; Feed the Swarm; Blood Artist; Zulaport Cutthroat; Moldervine Reclamation |
| `field:sacrifice_permanent.filter` | 5 | Korvold, Fae-Cursed King; Ziatora, the Incinerator; Dictate of Erebos; Grave Pact; Ruthless Technomancer |
| `predicate:not` | 5 | Jadar, Ghoulcaller of Nephalia; Ophiomancer; Overgrown Tomb; Blood Crypt; Stomping Ground |
| `predicate:step_done` | 5 | Ziatora, the Incinerator; Ruthless Technomancer; Overgrown Tomb; Blood Crypt; Stomping Ground |
| `trigger:multi_event` | 5 | Korvold, Fae-Cursed King; Blood Artist; Zulaport Cutthroat; Mirkwood Bats; Savvy Hunter |
| `trigger:sacrifice` | 5 | Korvold, Fae-Cursed King; Trail of Crumbs; Mayhem Devil; Mirkwood Bats; Mazirek, Kraul Death Priest |
| `cast_option:additional` | 4 | Deadly Dispute; Plumb the Forbidden; Toxic Deluge; Unexpected Windfall |
| `cost:discard` | 4 | Unexpected Windfall; Ziatora's Proving Ground; Takenuma, Abandoned Mire; Boseiju, Who Endures |
| `field:life_change.lose` | 4 | Plumb the Forbidden; Feed the Swarm; Blood Artist; Zulaport Cutthroat |
| `field:life_change.who` | 4 | Bolas's Citadel; Blood Artist; Zulaport Cutthroat; Mirkwood Bats |
| `cast_option:mandatory` | 3 | Deadly Dispute; Toxic Deluge; Unexpected Windfall |
| `field:create_tokens.tokenAbilities` | 3 | Jadar, Ghoulcaller of Nephalia; Bitterblossom; Ophiomancer |
| `field:move_card_zone.what` | 3 | Trail of Crumbs; Bojuka Bog; Takenuma, Abandoned Mire |
| `quantity:math` | 3 | Toxic Deluge; Grim Hireling; Chatterfang, Squirrel General |
| `quantity:stat` | 3 | Feed the Swarm; Ziatora, the Incinerator; Ruthless Technomancer |
| `ref:sacrificed` | 3 | Ziatora, the Incinerator; Witch's Oven; Ruthless Technomancer |
| `static` | 3 | Skullclamp; Bloodghast; Ogre Slumlord |
| `step:add_counters` | 3 | Korvold, Fae-Cursed King; Mazirek, Kraul Death Priest; Avenger of Zendikar |
| `trigger:intervening_if` | 3 | Plumb the Forbidden; Jadar, Ghoulcaller of Nephalia; Ophiomancer |
| `zone:hand` | 3 | Ziatora's Proving Ground; Takenuma, Abandoned Mire; Boseiju, Who Endures |
| `cost_reduction` | 2 | Takenuma, Abandoned Mire; Boseiju, Who Endures |
| `field:add_counters.all` | 2 | Mazirek, Kraul Death Priest; Avenger of Zendikar |
| `field:add_counters.filter` | 2 | Mazirek, Kraul Death Priest; Avenger of Zendikar |
| `field:if_else.if` | 2 | Chaos Warp; Witch's Oven |
| `field:if_else.then` | 2 | Chaos Warp; Witch's Oven |
| `field:move_card_zone.position` | 2 | Trail of Crumbs; Professional Face-Breaker |
| `field:reveal.who` | 2 | Trail of Crumbs; Chaos Warp |
| `field:sacrifice_permanent.who` | 2 | Dictate of Erebos; Grave Pact |
| `field:search_library.who` | 2 | Assassin's Trophy; Boseiju, Who Endures |
| `quantity:event_amount` | 2 | Chatterfang, Squirrel General; Academy Manufactor |
| `replacement:would_create_token` | 2 | Chatterfang, Squirrel General; Academy Manufactor |
| `step:choose` | 2 | Trail of Crumbs; Tireless Provisioner |
| `step:if_else` | 2 | Chaos Warp; Witch's Oven |
| `step:reveal` | 2 | Trail of Crumbs; Chaos Warp |
| `step:scry` | 2 | Viscera Seer; Woe Strider |
| `trigger:batch` | 2 | Grim Hireling; Professional Face-Breaker |
| `zone:graveyard` | 2 | Reassembling Skeleton; Bloodghast |
| `cast_option:alternative` | 1 | Deadly Rollick |
| `cast_option:conditional` | 1 | Deadly Rollick |
| `cast_option:escape` | 1 | Woe Strider |
| `condition_when:on_cast` | 1 | Deadly Rollick |
| `cost:exileFrom` | 1 | Woe Strider |
| `cost:life` | 1 | Toxic Deluge |
| `cost:x` | 1 | Pernicious Deed |
| `field:add_counters.on` | 1 | Korvold, Fae-Cursed King |
| `field:attach.to` | 1 | Skullclamp |
| `field:attach.what` | 1 | Skullclamp |
| `field:choose.choice` | 1 | Tireless Provisioner |
| `field:choose.from` | 1 | Trail of Crumbs |
| `field:choose.fromLooked` | 1 | Trail of Crumbs |
| `field:choose.max` | 1 | Trail of Crumbs |
| `field:choose.min` | 1 | Trail of Crumbs |
| `field:choose.options` | 1 | Tireless Provisioner |
| `field:choose.remember` | 1 | Tireless Provisioner |
| `field:choose.saveAs` | 1 | Trail of Crumbs |
| `field:copy.count` | 1 | Plumb the Forbidden |
| `field:copy.reflexive` | 1 | Plumb the Forbidden |
| `field:create_tokens.who` | 1 | Beast Within |
| `field:damage_target.reflexive` | 1 | Ziatora, the Incinerator |
| `field:destroy_all.filter` | 1 | Pernicious Deed |
| `field:discard.who` | 1 | Kolaghan's Command |
| `field:if_else.else` | 1 | Witch's Oven |
| `field:look_top.optionalCost` | 1 | Trail of Crumbs |
| `field:mass_pump.amountLockedOn` | 1 | Toxic Deluge |
| `field:mass_pump.filter` | 1 | Toxic Deluge |
| `field:move_card_zone.filter` | 1 | Takenuma, Abandoned Mire |
| `field:move_card_zone.from` | 1 | Takenuma, Abandoned Mire |
| `field:move_card_zone.order` | 1 | Trail of Crumbs |
| `field:move_card_zone.saveAs` | 1 | Professional Face-Breaker |
| `field:move_card_zone.shuffle` | 1 | Chaos Warp |
| `field:move_card_zone.who` | 1 | Chaos Warp |
| `field:permission_to_play.what` | 1 | Professional Face-Breaker |
| `field:reanimate.tapped` | 1 | Reassembling Skeleton |
| `field:reveal.saveAs` | 1 | Chaos Warp |
| `field:reveal.what` | 1 | Chaos Warp |
| `field:search_library.min` | 1 | Myriad Landscape |
| `field:search_library.position` | 1 | Worldly Tutor |
| `field:search_library.reveal` | 1 | Worldly Tutor |
| `field:search_library.sharesLandType` | 1 | Myriad Landscape |
| `field:search_library.upTo` | 1 | Myriad Landscape |
| `filter:isCommander` | 1 | Deadly Rollick |
| `keyword:landwalk` | 1 | Chatterfang, Squirrel General |
| `modes` | 1 | Kolaghan's Command |
| `modes:multiple` | 1 | Kolaghan's Command |
| `predicate:chosen_is` | 1 | Tireless Provisioner |
| `predicate:matches` | 1 | Chaos Warp |
| `predicate:paid_additional_cost` | 1 | Plumb the Forbidden |
| `predicate:stat` | 1 | Witch's Oven |
| `quantity:count` | 1 | Avenger of Zendikar |
| `quantity:count_this_turn` | 1 | Mahadi, Emporium Master |
| `quantity:X` | 1 | Chatterfang, Squirrel General |
| `ref:created` | 1 | Fabled Passage |
| `scripted:additional_cost_discard_or_life` | 1 | Bitter Triumph |
| `scripted:colors_lands_opponents_control_could_produce` | 1 | Exotic Orchard |
| `scripted:look_at_top_card_any_time` | 1 | Bolas's Citadel |
| `scripted:play_from_top_paying_life` | 1 | Bolas's Citadel |
| `scripted:play_lands_from_graveyard` | 1 | Ramunap Excavator |
| `scripted:torment_of_hailfire` | 1 | Torment of Hailfire |
| `scripted:x_cant_be_zero` | 1 | Ruthless Technomancer |
| `step:attach` | 1 | Skullclamp |
| `step:copy` | 1 | Plumb the Forbidden |
| `step:look_top` | 1 | Trail of Crumbs |
| `step:permission_to_play` | 1 | Professional Face-Breaker |
| `targets:multi` | 1 | Life from the Loam |
| `targets:variable_count` | 1 | Life from the Loam |
| `trigger:block` | 1 | Savvy Hunter |
| `trigger:token_created` | 1 | Mirkwood Bats |
| `zone:stack` | 1 | Plumb the Forbidden |
