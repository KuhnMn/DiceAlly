import { TestBed } from '@angular/core/testing';
import { EditorListHeaderComponent } from './editor-list-header.component';

describe('Editor list header', () => {
  it('updates the visible count and keeps the catalog as the only action even with no matches', async () => {
    const fixture = TestBed.createComponent(EditorListHeaderComponent);
    fixture.componentRef.setInput('title', 'Features');
    fixture.componentRef.setInput('count', 3);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('h2')?.textContent).toContain('Features 3');
    fixture.componentRef.setInput('count', 0);
    await fixture.whenStable();
    expect(root.querySelector('h2')?.textContent).toContain('Features 0');
    expect(root.querySelectorAll('button')).toHaveLength(1);
    const add = root.querySelector('button')!;
    expect(add.getAttribute('aria-haspopup')).toBe('dialog');
    let added = 0;
    fixture.componentInstance.add.subscribe(() => added++);
    add.click();
    expect(added).toBe(1);
  });
});
