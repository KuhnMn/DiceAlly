import { saveKey, skillKey } from '../models/character-proficiencies';
import { EditorPageModel } from './editor-page-model';
import { DEFENSE_ABILITIES } from './basic-info';

/** Editing actions and transient form state for the proficiencies page. */
export class ProficienciesEditorModel extends EditorPageModel {
  readonly savingThrows = DEFENSE_ABILITIES.map(ability => ({ ...ability, abbreviation: ability.key.slice(0, 3) }));
  readonly skills = this.helpers.skillDefinitions.map(skill => ({ ...skill, key: skillKey(skill.name) }));
  readonly proficiencyLevels = [
    { value: 'NONE', label: 'None' }, { value: 'HALF', label: 'Half' },
    { value: 'PROFICIENT', label: 'Full' }, { value: 'EXPERTISE', label: 'Expertise' },
  ] as const;
  trainedOnly = false;
  get trainedSkills() { return this.skills.filter(skill => this.skillLevel(skill.key) !== 'NONE'); }
  get visibleSkills() { return this.trainedOnly ? this.trainedSkills : this.skills; }
  get trainedCount() { return this.trainedSkills.length; }
  get saveSummary() {
    const saves = this.savingThrows.filter(ability => this.saveProficient(ability.abbreviation))
      .map(ability => ability.abbreviation.toUpperCase());
    return saves.length ? saves.join(', ') + ' · ' + saves.length + ' proficient' : 'None';
  }
  skillLevel(key: string) { return this.helpers.skillProficiencyLevel(this.character.proficiencies?.skills?.[skillKey(key)]); }
  cycleSkillLevel(key: string) {
    const position = this.proficiencyLevels.findIndex(level => level.value === this.skillLevel(key));
    this.setSkillLevel(key, this.proficiencyLevels[(position + 1) % this.proficiencyLevels.length].value);
  }
  skillBonus(key: string) { return this.character.proficiencies?.skillMiscBonuses?.[skillKey(key)] ?? 0; }
  setSkillLevel(name: string, level: string) {
    const key = skillKey(name);
    const proficiencies = this.character.proficiencies ??= {};
    if (level === 'NONE') delete proficiencies.skills?.[key];
    else (proficiencies.skills ??= {})[key] = level;
    this.changed();
  }
  setSkillBonus(key: string, bonus: number | null) {
    this.setMiscBonus('skillMiscBonuses', skillKey(key), bonus);
  }
  skillTotal(key: string, ability: string) {
    const modifier = this.helpers.modifierNumber(this.helpers.abilityScoreValue(this.character, ability));
    const proficiency = this.helpers.proficiencyBonusValue(this.character, this.skillLevel(key));
    return this.helpers.formatSigned(modifier + proficiency + this.skillBonus(key));
  }
  saveProficient(ability: string) { return this.helpers.isProficientInSavingThrow(this.character, ability); }
  toggleSaveProficiency(ability: string) {
    const proficiencies = this.character.proficiencies ??= {};
    const key = saveKey(ability);
    const saves = proficiencies.savingThrows ??= [];
    if (saves.includes(key)) proficiencies.savingThrows = saves.filter(save => save !== key);
    else saves.push(key);
    this.changed();
  }
  saveBonus(ability: string) { return this.helpers.savingThrowBonus(this.character, ability) ?? 0; }
  setSaveBonus(ability: string, bonus: number | null) {
    const key = saveKey(ability);
    delete this.character.proficiencies?.saveMiscBonuses?.[key.toLowerCase()];
    this.setMiscBonus('saveMiscBonuses', key, bonus);
  }
  private setMiscBonus(field: 'skillMiscBonuses' | 'saveMiscBonuses', key: string, bonus: number | null) {
    const proficiencies = this.character.proficiencies ??= {};
    const bonuses = proficiencies[field] ??= {};
    if (bonus === null || bonus === 0) delete bonuses[key];
    else bonuses[key] = bonus;
    this.changed();
  }
  setAutomaticSaveBonuses(enabled: boolean) {
    this.character.calculateSavingThrowBonuses = enabled;
    this.changed();
  }
  saveCalculation(ability: string) { return this.helpers.savingThrowCalculation(this.character, ability, this.sheet.inventory ?? []); }
  saveTotal(ability: string) { return this.helpers.formatSigned(this.saveCalculation(ability).value); }
}
