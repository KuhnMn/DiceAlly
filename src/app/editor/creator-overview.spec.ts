import { TestBed } from '@angular/core/testing';
import { CharacterHelpersService } from '../sheet/character-helpers.service';
import { emptyBasicCharacter } from './basic-info';
import { creatorPages, creatorReview, wizardComparison } from './creator-overview';
import { CreatorOverviewComponent } from './creator-overview.component';
import { EDITOR_PAGES } from './editor-pages';
import { mergeWizardPrefill, WizardState } from './wizard-prefill';

describe('Character overview', () => {
  it('counts unique spells per casting source and keeps optional empty pages neutral', () => {
    const sheet = emptyBasicCharacter();
    sheet.spells = [
      { name: 'Light', castingSourceName: 'Cleric', listType: 'KNOWN' },
      { name: 'Light', castingSourceName: 'Cleric', listType: 'PREPARED' },
      { name: 'Light', castingSourceName: 'Wizard', listType: 'SPELLBOOK' }
    ];
    const rows = creatorPages(sheet, TestBed.inject(CharacterHelpersService)).flatMap(group => group.rows);
    expect(rows.map(row => row.page)).toEqual(EDITOR_PAGES);
    expect(rows.find(row => row.page === 'Spells')?.total).toBe(2);
    expect(rows.find(row => row.page === 'Bastions')?.total).toBe(0);
    const review = creatorReview(sheet);
    expect(review[0].items.find(item => item.id === 'casting')?.detail).toContain('2 spells');
    expect(review.flatMap(group => group.items).some(item => item.page === 'Bastions')).toBe(false);
    expect(review[1].items.map(item => item.id)).toContain('equipment');
  });

  it('distinguishes matches, changes and preserved values without modifying the draft', () => {
    const state: WizardState = { revisionId: 'test', classes: [], answers: {}, options: {}, baseline: [], protectedPaths: [] };
    const manual = emptyBasicCharacter();
    manual.character!.maxHp = 24;
    expect(wizardComparison(manual)).toEqual([]);
    const inputs = [{ path: ['character', 'maxHp'], label: 'Maximum HP', scope: 'hp', value: 30 },
      { path: ['dice', 'd8'], label: 'Hit dice', scope: 'dice', value: { dieType: 'd8', total: 4, used: 0 } }];
    const sheet = mergeWizardPrefill(manual, state, inputs).sheet;
    const before = structuredClone(sheet);
    expect(wizardComparison(sheet).map(entry => entry.status)).toEqual(['Kept existing', 'Matches wizard']);
    expect(sheet).toEqual(before);
    sheet.character!.hitDice = [{ dieType: 'd8', total: 4, used: 2 }];
    expect(wizardComparison(sheet)[1].status).toBe('Matches wizard');
    sheet.character!.hitDice[0].total = 6;
    expect(wizardComparison(sheet)[1].status).toBe('Changed');
    sheet.character!.hitDice = [];
    expect(wizardComparison(sheet)[1].status).toBe('Removed');
  });

  it('keeps manual AC separate from its automatic preview and temporary override', async () => {
    const sheet = emptyBasicCharacter();
    Object.assign(sheet.character!, { armorClass: 16, armorClassOverride: 18 });
    const fixture = TestBed.createComponent(CreatorOverviewComponent);
    fixture.componentRef.setInput('sheet', sheet);
    fixture.componentRef.setInput('current', 0);
    fixture.componentRef.setInput('initial', 'Values');
    await fixture.whenStable();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Armor Class · 16');
    expect(text).toContain('Calculated preview · 10');
    expect(text).toContain('Sheet override · 18');
    expect(text).toContain('No tracked wizard entries');
  });
});
