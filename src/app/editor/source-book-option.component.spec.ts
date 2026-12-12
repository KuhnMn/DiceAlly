import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { SourceBookOptionComponent } from './source-book-option.component';
import { SourceBookNamesService } from './source-book-names.service';
import { CompendiumSourceFilterComponent } from '../compendium/compendium-source-filter.component';
import { HomebrewFile, ImportRevision } from '../content/content.model';

function importedRevision(): Pick<ImportRevision, 'homebrewFiles'> {
  const file = (id: string, full: string, profile: HomebrewFile['profile']): HomebrewFile => ({
    id, name: `${id}.json`, profile, digest: '', importedAt: '', sources: [id],
    document: { _meta: { sources: [{ json: id, full, dateReleased: '2021-06-02' }] } },
  });
  return { homebrewFiles: [file('MYBREW', 'My Homebrew Collection', 'brew'), file('XUATEST', 'Unearthed Arcana: Test Options', 'ua')] };
}

describe('Source book titles', () => {
  it('shows the full title and source ID together and emits checkbox changes', () => {
    const fixture = TestBed.createComponent(SourceBookOptionComponent);
    fixture.componentRef.setInput('book', 'XPHB');
    fixture.componentRef.setInput('selected', true);
    const selection = vi.fn();
    fixture.componentInstance.selectedChange.subscribe(selection);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const checkbox = root.querySelector('input')!;
    expect(root.querySelector('label')?.textContent).toContain("Player's Handbook (2024)");
    expect(root.querySelector('small')?.textContent).toContain('XPHB · 2024');
    expect(checkbox.checked).toBe(true);
    expect(selection).not.toHaveBeenCalled();
    checkbox.click();
    expect(selection).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('uses imported titles for both profiles, clears removed metadata and preserves unknown source IDs', () => {
    const names = TestBed.inject(SourceBookNamesService);
    names.setRevision(importedRevision());
    expect(names.fullName('mybrew')).toBe('My Homebrew Collection');
    expect(names.fullName('XUATEST')).toBe('Unearthed Arcana: Test Options');
    expect(names.category('mybrew')).toBe('homebrew');
    expect(names.category('XUATEST')).toBe('prerelease');
    expect(names.releaseDate('XUATEST')).toBe('2021-06-02');
    expect(names.fullName('XMM')).toBe('Monster Manual (2025)');
    expect(names.fullName('TftYP')).toBe('Tales from the Yawning Portal');
    expect(names.fullName('WoW')).toBe('D&D: World of Warcraft');
    expect(names.category('WoW')).toBe('setting');
    expect(names.releaseDate('WoW')).toBe('2026-11-17');
    const fixture = TestBed.createComponent(SourceBookOptionComponent);
    fixture.componentRef.setInput('book', 'UNKNOWN'); fixture.detectChanges();
    expect(fixture.nativeElement.textContent.trim()).toBe('UNKNOWN');
    expect(fixture.nativeElement.querySelector('button')).toBeNull();
    names.setRevision(undefined);
    expect(names.fullName('MYBREW')).toBe('');
    expect(names.fullName('XPHB')).toBe("Player's Handbook (2024)");
  });

  it('searches full titles in the compendium while emitting source IDs for selection', async () => {
    const names = TestBed.inject(SourceBookNamesService);
    vi.spyOn(names, 'refresh').mockResolvedValue(undefined);
    names.setRevision(importedRevision());
    const fixture = TestBed.createComponent(CompendiumSourceFilterComponent);
    fixture.componentRef.setInput('books', ['XPHB', 'PHB', 'LMoP', 'MYBREW', 'XUATEST', 'UNKNOWN']);
    fixture.componentRef.setInput('selected', []);
    fixture.componentRef.setInput('defaults', []);
    const changed = vi.fn(); fixture.componentInstance.selectedChange.subscribe(changed);
    fixture.detectChanges(); await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const trigger = root.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!;
    const dialog = root.querySelector('dialog')!;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    trigger.click(); fixture.detectChanges();
    expect(dialog.open).toBe(true);
    expect([...dialog.querySelectorAll('section')].map(section => section.getAttribute('aria-label')))
      .toEqual(['Core Rulebooks', 'Adventures', 'Prerelease', 'Homebrew', 'Uncategorized']);
    const category = dialog.querySelectorAll('select')[0];
    category.value = 'core'; category.dispatchEvent(new Event('change'));
    const sort = dialog.querySelectorAll('select')[1];
    sort.value = 'newest'; sort.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect([...dialog.querySelectorAll('small')].map(entry => entry.textContent?.trim())).toEqual(['XPHB · 2024', 'PHB · 2014']);
    category.value = ''; category.dispatchEvent(new Event('change'));
    fixture.componentInstance.query.set('Unearthed Arcana'); fixture.detectChanges();
    expect(fixture.componentInstance.visibleBooks()).toEqual(['XUATEST']);
    const option = fixture.nativeElement.querySelector('app-source-book-option') as HTMLElement;
    expect(option.textContent).toContain('Unearthed Arcana: Test Options');
    expect(changed).not.toHaveBeenCalled();
    option.querySelector('input')!.click();
    expect(changed).toHaveBeenCalledExactlyOnceWith(['XUATEST']);
    fixture.componentInstance.query.set('handbook 2024'); fixture.detectChanges();
    expect(fixture.componentInstance.visibleBooks()).toEqual(['XPHB']);
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });
  it('prefers publication metadata saved with the active import', () => {
    const names = TestBed.inject(SourceBookNamesService);
    names.setRevision({ publicationMetadata: { phb: { title: 'Imported Player Handbook', category: 'supplement', date: '2026-03-24' } } });
    expect(names.fullName('PHB')).toBe('Imported Player Handbook');
    expect(names.category('PHB')).toBe('supplement');
    expect(names.releaseDate('PHB')).toBe('2026-03-24');
  });
});
