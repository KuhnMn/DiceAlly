import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CharacterLibraryService } from '../characters/character-library.service';
import { emptyBasicCharacter, validateBasicInfo } from '../editor/basic-info';
import { applyAbilityBonuses } from '../models/ability-score-bonuses';
import type { ExportedCharacter } from '../models/character.model';
import { tutorialSteps } from './tutorial-content';

const storageKey = 'diceally.tutorial.v3';
const previousTutorials = [
  { key: 'diceally.tutorial.v2', steps: ['scores', 'wizard', 'configure-feature', 'use-feature', 'cast-slot', 'inspect-resource', 'link-resource', 'cast-resource', 'rest'] },
  { key: 'diceally.tutorial.v1', steps: ['scores', 'scores', 'wizard', 'configure-feature', 'cast-slot', 'inspect-resource', 'rest'] },
];

@Injectable({ providedIn: 'root' })
export class TutorialService {
  private readonly router = inject(Router);
  private readonly library = inject(CharacterLibraryService);
  private readonly state = signal(this.restore());
  readonly step = computed(() => this.state().step);
  readonly draft = computed(() => this.state().sheet);

  goTo(step: number) {
    if (Number.isInteger(step) && step >= 0 && step < tutorialSteps.length) this.update({ ...this.state(), step });
  }

  async navigate(step: number | null) {
    if (step === null) return this.router.navigateByUrl('/tutorial');
    const destination = tutorialSteps[step];
    if (!destination) return false;
    const previous = this.step();
    this.goTo(step);
    try {
      if (this.router.url.split(/[?#]/)[0] === destination.route) return true;
      if (await this.router.navigateByUrl(destination.route)) return true;
    } catch (error) {
      this.goTo(previous);
      throw error;
    }
    this.goTo(previous);
    return false;
  }

  practiceSheet() {
    if (!this.draft()) this.save(exampleCharacter());
    return structuredClone(this.draft()!);
  }

  save(sheet: ExportedCharacter) { this.update({ ...this.state(), sheet: structuredClone(sheet) }); }

  keepCopy() {
    const sheet = this.draft();
    if (!sheet) throw new Error('Start the practice character first.');
    validateBasicInfo(sheet);
    return this.library.duplicate(sheet, sheet.character?.name?.trim() || 'Tutorial Character');
  }

  private update(state: { step: number; sheet: ExportedCharacter | null }) {
    this.state.set(state);
    try { sessionStorage.setItem(storageKey, JSON.stringify(state)); } catch { /* Continue in memory. */ }
  }

  private restore(): { step: number; sheet: ExportedCharacter | null } {
    try {
      const saved = sessionStorage.getItem(storageKey);
      const previous = saved ? undefined : previousTutorials.find(version => sessionStorage.getItem(version.key));
      const state = JSON.parse(saved ?? (previous ? sessionStorage.getItem(previous.key) : null) ?? 'null');
      if (previous && Number.isInteger(state?.step)) {
        state.step = Math.max(0, tutorialSteps.findIndex(step => step.id === previous.steps[state.step]));
        if (state.sheet?.character?.characterUuid && !state.sheet.features?.some((feature: { editorId?: string }) => feature.editorId === 'tutorial-trail-training')) {
          (state.sheet.features ??= []).push(practiceFeat());
        }
      }
      if (Number.isInteger(state?.step) && state.step >= 0 && state.step < tutorialSteps.length) {
        return { step: state.step, sheet: state.sheet?.character?.characterUuid ? state.sheet : null };
      }
    } catch { /* Start a fresh session. */ }
    return { step: 0, sheet: null };
  }
}

function exampleCharacter(): ExportedCharacter {
  const sheet = emptyBasicCharacter();
  Object.assign(sheet.character!, {
    name: 'Rowan', level: 1, maxHp: 10, currentHp: 10,
    featureSources: [{ editorId: 'tutorial-signal', name: 'Signal Training', isGeneralFeatureSource: true, isSpellcastingSource: true, userAdded: true }],
    spellSlots: { 'Signal Training': [{ level: 1, total: 2, used: 0, regainCondition: 'LONG_REST' }] },
  });
  Object.assign(sheet.abilityBonuses!.base, { constitution: 14, intelligence: 15 });
  applyAbilityBonuses(sheet);
  sheet.features = [{
    editorId: 'tutorial-rally', name: 'Rallying Signal', featureSourceName: 'Signal Training', featureType: 'CLASS_FEATURE', userAdded: true, source: 'Tutorial',
    featureEntity: { name: 'Rallying Signal', source: 'Tutorial', className: 'Signal Training', classSource: 'Tutorial', level: 1, entries: ['Give a harmless practice signal.'] },
    uses: [{ tag: 'Signal', total: { kind: 'fixed', value: 2 }, used: 0, freeUsesRegainCondition: 'LONG_REST' }],
    notes: [{ notes: ['Practice spending a use from this feature.'], isEditable: true }],
  }, practiceFeat()];
  sheet.resources = [{
    id: 'tutorial-charges', sourceId: 'tutorial-signal', name: 'Signal Charges', mode: 'both',
    note: 'Link this pool to a feature or spell in the Creator.',
    total: { kind: 'fixed', value: 3 }, used: 0, recovery: 'LONG_REST', features: true, spells: true,
  }];
  sheet.spells = [{
    editorId: 'tutorial-flare', name: 'Signal Flare', source: 'Tutorial', castingSourceName: 'Signal Training', listType: 'PREPARED', userAdded: true,
    entity: { name: 'Signal Flare', source: 'Tutorial', level: 1, school: 'V', time: [{ number: 1, unit: 'action' }],
      range: { type: 'self' }, components: { v: true }, duration: [{ type: 'instant' }], entries: ['Create a brief harmless flash for practice.'] },
  }];
  return sheet;
}

function practiceFeat(): NonNullable<ExportedCharacter['features']>[number] {
  return {
    editorId: 'tutorial-trail-training', name: 'Trail Training', featureType: 'FEAT', featureSourceName: 'Signal Training',
    userAdded: true, source: 'Tutorial',
    featEntity: { name: 'Trail Training', source: 'Tutorial', entries: ['A practice feat for trying manual stat bonuses.'] },
  };
}
