import { featureSourceStats } from '../editor/feature-source-stats';
import { CharacterData, DisplayItem } from '../models/character.model';
import { SOURCE_ABILITIES, SourceCombatStats } from '../models/feature-source-abilities';
import { CharacterHelpersService } from './character-helpers.service';

export interface ItemCastingOption {
  value: string;
  label: string;
  stats: SourceCombatStats;
}

/** An explicit item ability takes precedence. Keep each candidate's attack and DC together. */
export function itemCastingOptions(
  item: DisplayItem | null | undefined, character: CharacterData | undefined, helpers: CharacterHelpersService,
): ItemCastingOption[] {
  if (!character || !item) return [];
  const attached = item.item.attachedSpells;
  const ability = Array.isArray(attached) ? undefined : attached?.ability;
  if (ability && ability !== 'inherit') {
    const choices = typeof ability === 'string' ? [ability] : ability.choose;
    return SOURCE_ABILITIES.flatMap(({ key, label }) => {
      const score = character.abilityScores?.[key];
      if (!choices.some(value => value.toUpperCase() === label) || score == null) return [];
      const attackModifier = helpers.modifierNumber(score) + helpers.proficiencyBonus(character);
      return [{ value: key, label, stats: { attackModifier, savingThrowDifficulty: 8 + attackModifier } }];
    });
  }
  return (character.featureSources ?? []).flatMap(source => {
    if (!source.isSpellcastingSource || !source.name) return [];
    return featureSourceStats(source, character, helpers, 'spellcasting').map(stat => ({
      value: JSON.stringify([source.editorId ?? source.name, stat.ability]),
      label: stat.ability === 'CUSTOM' ? source.name! : source.name + ' · ' + stat.ability,
      stats: { savingThrowDifficulty: stat.save, attackModifier: stat.attack === '—' ? undefined : Number(stat.attack) },
    }));
  });
}

export function itemSourceHint(options: ItemCastingOption[], dcs: Set<number | undefined>, helpers: CharacterHelpersService) {
  if (dcs.size > 1) return 'DC varies by spell';
  const [dc] = dcs;
  if (dc != null) return 'Save DC ' + dc;
  if (options.length > 1) return 'Choose stats in spell details';
  if (!options.length) return 'Check item rules for DC and attack';
  const [{ label, stats }] = options;
  return [label, stats.savingThrowDifficulty != null ? 'DC ' + stats.savingThrowDifficulty : '',
    stats.attackModifier != null ? 'Atk ' + helpers.formatSigned(stats.attackModifier) : ''].filter(Boolean).join(' · ');
}
