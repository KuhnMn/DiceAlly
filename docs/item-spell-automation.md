# Item spells and limited uses in DiceAlly

## Using item spells

Import the content library and refresh descriptions for existing characters to obtain casting metadata. New items receive their trackers on acquisition. Refresh preserves existing tracker settings and spent counts. For a legacy charge tracker set to Manual Only, choose On Dawn explicitly if appropriate.

Equip the item and attune it if required. The Prepared view projects its spells with the item as their casting source. Removing or unequipping it removes those options. A separately learned spell keeps its own casting options. A single inventory entry owns one set of trackers, so use separate entries for independent copies.

Item casts spend charges or uses from the same trackers as Equipment. Use a slot only when a matching Foundry cast explicitly targets a spell slot. Select a supported cast level before spending charges. Check conditions in the item text, especially for target restrictions and effects of spending the last charge.

Item daily groups default to On Dawn, rest groups to Short Rest and limited groups to Manual Only. Both rest previews offer Pass Dawn when there are spent On Dawn counters. It starts unchecked. Enter the amount to restore for each formula, capped at the missing uses. Fixed amounts are prefilled and editable. No dice are rolled by the app.

## Coverage in the sampled sources

The counts below refer to raw JSON records before resolving copies, expanding variants or applying source filters. Categories can overlap. The upstream branches move, so these counts describe the sample only.

| Source | Item records | With attached spells | Charge costs | Daily | At will | Plain array |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Site | 2,608 | 446 | 147 | 158 | 55 | 88 |
| XDMG subset | 584 | 94 | 39 | 20 | 14 | 22 |
| TCE subset | 84 | 19 | 3 | 5 | 2 | 11 |
| Homebrew sample | 212 | 33 | 9 | 14 | 6 | 6 |
| Prerelease sample | 51 | 2 | 0 | 1 | 1 | 0 |

- The site sample includes `items.json`, `magicvariants.json`, `foundry-items.json`, `spells/foundry.json`, `races.json`, `feats.json` and the corresponding race and feat Foundry files. Another 12 variants have direct `inherits.attachedSpells`, seven with costs. Check both the variant and its inherited fields after materialization.
- [Homebrew index](https://raw.githubusercontent.com/TheGiddyLimit/homebrew/master/_generated/index-props.json) lists 380 files with items. The sample covers all five files indexed under `foundryItem`, a deliberately Foundry-heavy subset. They contain 19 side records with four cast activities. Thunderbat supplies a save DC of 13 and one activity use per cast. Frog Prince Statuette has an unterminated spell reference. Preserve unresolved references for review.
- [Prerelease index](https://raw.githubusercontent.com/TheGiddyLimit/unearthed-arcana/master/_generated/index-props.json) yielded 13 distinct files across item, magicvariant, foundryItem and foundrySpell. No indexed foundryItem file, one foundrySpell record without activities. Docent uses `will` and Masquerade Tattoo uses `daily.1e`. Check the rules text for who actually casts.

## Source contracts

The four attached-spell definitions in `schemas/5etools/{site,brew,ua}/items-shared.json` agree across profiles. Treat the usage group as part of each grant.

| Field | Suggested handling |
| --- | --- |
| Item `charges`, `recharge`, `rechargeAmount` | Capacity, event and amount. Keep partial, rolled or unknown recovery manual until supported. |
| `attachedSpells.charges.N` | Spend N from the item's shared tracker. Zero is valid, e.g. Light on Staff of the Magi. Represent it as a free option because resource links require positive costs. |
| `daily.N`, `rest.N`, `limited.N` | One pool shared by the group. Suffix `e` gives each spell its own pool. Keep reset timing separate. Limited gives no automatic reset. |
| `resource.N`, `resourceName` | Bind to a specific pool before spending. A name alone can be ambiguous. |
| `will`, `ritual` | Preserve distinct modes and conditions. |
| Array or `other` | Reference only. No reliable cost, casting permission or recovery. |
| `attachedSpells.ability` | Preserve fixed, chosen or inherited ability. Resolve in the context of the grant. |

Site side files use `item[]` and `spell[]`. Brew and UA `homebrew.json` refer to the same shapes via `foundryItem`, `foundrySpell`, `foundryBaseitem` and `foundryMagicvariant`. Brew also supports inline `foundryActivities` and `foundrySystem` on ordinary items and spells. In site and UA items these fields occur on `subEntityItem`, so avoid assuming universal inline support.

## Foundry enrichment

The site's 453 item side records contain 338 cast activities on 126 items. XDMG has 269 casts on 88 items. Joining by exact item name and source gives 87 of the 94 XDMG items with attached spells, including 17 plain arrays. The additional Dark Shard Amulet involves a cantrip choice and a check.

For each of 136 XDMG spell references under `attachedSpells.charges`, match the case-insensitive literal `@spell[name|source]` within that item. For 124, at least one matching `itemUses.value` equals the listed cost. Nine match an activity without an item cost and three lack a direct match. Keep the primary cost when enrichment is absent. Flag conflicting alternatives instead of silently merging them.

- `util-foundry.json` requires only `type` on the cast shape. The system object is open. Validate optional fields individually. Some system keys are literal dotted names such as `uses.max` and `uses.recovery`.
- Of 269 XDMG casts, 268 have `spell.uuid`, 242 have `spell.level`, 84 have `spell.challenge` and eight have `consumption.scaling`. Preserve activation and explicit overrides. A challenge object alone does not establish a fixed save DC.
- Distinguish `consumption.targets[].type` values. XDMG has 154 itemUses, 65 activityUses and two spellSlots targets. Check the target identifier, amount and scaling. Missing consumption gives no evidence that a cast is free. Defer ambiguous or compound costs. Never execute arbitrary imported expressions.
- Wand of Fireballs has seven charges, one base charge, base level 3, save DC 15 and a ceiling of three charges subject to remaining balance. Wand of Magic Missiles has the same limit and starts at level 1. Its dawn recovery is 1d6 + 1 and the last charge triggers a separate risk.
- Cape of the Mountebank provides Dimension Door via `daily.1`. Its cast activity omits the limit. The text specifies dawn. Instrument of the Bards, Anstruth Harp has seven independent daily uses via `daily.1e`.
- Cauldron of Rebirth models a seven-day cooldown as seven activity uses spent together with one restored per day. Raise Dead describes the effect of a conditional procedure. Keep this manual even though Foundry supplies a cast activity.

## Implementation notes

1. The importer reads structured usage and source paths from `src/app/content/attached-spells.ts` and stores separate casting options in the offline spell snapshot. Site side data comes from the same commit. Supplement side records are matched within their file.
2. The viewer projects equipment trackers into `SpellEntryFull.uses`. Item casts recheck the active inventory instance and balance after concentration confirmation. Named resources without a binding, ambiguous costs and unsupported scaling formulas need manual review.
3. For non-item spells inspect `additionalSpells` on the granting record. Fey-Touched (XPHB) grants independent daily uses for Misty Step and the chosen spell. Deep Gnome (MPMM) unlocks separate spells at levels 3 and 5. The rules layer in `rules/resource-action-rules.ts` already groups innate uses and maps daily/rest to long/short rest. Avoid applying that mapping blindly to items. The 168 site Foundry spell records have 268 activities and none with direct activity uses. Fourteen itemUses targets can represent effect consumption, e.g. arrows for Cordon of Arrows. They do not establish free casts.
4. Test two copies of one item, shared versus per-spell uses, a spell also known from a class, zero cost, insufficient charges, optional scaling, refresh after spending, missing Foundry links and dawn versus long rest. A confirmed single-resource cast should spend exactly once and a cancelled cast should preserve the balance.
