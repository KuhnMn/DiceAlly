import { TestBed } from '@angular/core/testing';
import { SearchableSelectComponent } from './searchable-select.component';

describe('Shared searchable dropdown', () => {
  it('keeps recommendations first among matching results without hiding other matches', () => {
    const fixture = TestBed.createComponent(SearchableSelectComponent);
    fixture.componentRef.setInput('options', [
      { value: 'mark', label: 'Mark of Storm', suggested: true },
      { value: 'other', label: 'Storm' },
      { value: 'origin', label: 'Alert', suggested: true },
    ]);
    fixture.componentInstance.search = 'storm';
    expect(fixture.componentInstance.filtered.map(option => option.value)).toEqual(['mark', 'other']);
  });

  it('lets touch users open the list before searching and keeps the focused search during keyboard resize', async () => {
    const fixture = TestBed.createComponent(SearchableSelectComponent);
    fixture.componentRef.setInput('options', [{ value: 'fighter', label: 'Fighter' }]);
    await fixture.whenStable();
    const select = fixture.componentInstance;
    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    trigger.dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'touch', detail: 1 }));
    await fixture.whenStable();
    const panel = document.getElementById(select.popupId)!;
    expect(document.activeElement).toBe(panel);
    const input = panel.querySelector('input')!;
    input.focus();
    const height = window.innerHeight;
    try {
      window.innerHeight = height / 2;
      select.checkOrigin(true);
      expect(select.open).toBe(true);
      expect(document.activeElement).toBe(input);
    } finally {
      window.innerHeight = height;
    }
    select.checkOrigin(true);
    expect(select.open).toBe(false);
    fixture.destroy();
  });

  it('searches inside the popup, skips disabled options and restores trigger focus after selection', async () => {
    const fixture = TestBed.createComponent(SearchableSelectComponent);
    fixture.componentRef.setInput('options', [
      { value: 'disabled', label: 'Wizard (Unavailable)', disabled: true },
      { value: 'wizard', label: 'Wizard (PHB)', badge: 'G' },
      { value: 'cleric', label: 'Cleric (PHB)' },
    ]);
    const selections: string[] = [];
    fixture.componentInstance.selected.subscribe(value => selections.push(value));
    await fixture.whenStable();
    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(fixture.nativeElement.querySelector('input')).toBeNull();
    trigger.click(); await fixture.whenStable();
    const popup = document.getElementById(fixture.componentInstance.popupId)!;
    expect(fixture.nativeElement.contains(popup)).toBe(false);
    const search = popup.querySelector('input') as HTMLInputElement;
    expect(document.activeElement).toBe(search);
    search.value = 'Wizard'; search.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    expect(popup.querySelectorAll('[role="option"]').length).toBe(2);
    expect(popup.querySelector('[data-value="wizard"] span')?.textContent).toBe('G');
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await fixture.whenStable();
    expect(selections).toEqual(['wizard']);
    expect(document.getElementById(fixture.componentInstance.popupId)).toBeNull();
    expect(document.activeElement).toBe(trigger);
    fixture.destroy();
  });

  it('closes on Escape without propagating Escape to the containing wizard', async () => {
    const fixture = TestBed.createComponent(SearchableSelectComponent);
    fixture.componentRef.setInput('options', [{ value: 'tool', label: 'Tool' }]);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('button').click(); await fixture.whenStable();
    let propagated = false;
    const listener = () => { propagated = true; };
    fixture.nativeElement.addEventListener('keydown', listener);
    document.getElementById(fixture.componentInstance.popupId)!.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(fixture.componentInstance.open).toBe(false);
    expect(propagated).toBe(false);
    fixture.nativeElement.removeEventListener('keydown', listener);
    fixture.destroy();
  });

  it('closes the detached popup when clicking outside and navigates its options with arrow keys', async () => {
    const fixture = TestBed.createComponent(SearchableSelectComponent);
    fixture.componentRef.setInput('options', [{ value: 'wizard', label: 'Wizard' }, { value: 'rogue', label: 'Rogue' }]);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('button').click(); await fixture.whenStable();
    const popup = document.getElementById(fixture.componentInstance.popupId)!;
    popup.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(popup.querySelector('[role="option"]'));
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    document.body.click(); await fixture.whenStable();
    expect(fixture.componentInstance.open).toBe(false);
    fixture.destroy();
  });
});
