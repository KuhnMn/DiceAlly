import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AccountService } from '../../auth/account.service';
import { CharacterLibraryService } from '../character-library.service';
import { CharacterSyncService } from './character-sync.service';
import { SyncStatusComponent } from './sync-status.component';

describe('Sync status', () => {
  function setup() {
    const state = () => ({ busy: signal(false), error: signal(''), pending: signal(0) });
    const sync = { ...state(), settings: state(), sync: vi.fn(), conflicts: signal<object[]>([]),
      lastSuccessfulSync: signal<number | null>(null) };
    TestBed.configureTestingModule({ providers: [
      { provide: AccountService, useValue: { user: () => ({ email: 'demo@example.org' }) } },
      { provide: CharacterSyncService, useValue: sync },
      { provide: CharacterLibraryService, useValue: { showSyncConflicts: signal(false) } },
    ] });
    const fixture = TestBed.createComponent(SyncStatusComponent);
    fixture.componentRef.setInput('compact', true);
    fixture.detectChanges();
    return { fixture, sync, component: fixture.componentInstance, root: fixture.nativeElement as HTMLElement };
  }

  it('only reports a successful sync after completion with no outstanding work', () => {
    const { component, sync } = setup();
    expect(component.status().text).toBe('Waiting for first sync');
    sync.lastSuccessfulSync.set(Date.now());
    expect(component.status().text).toBe('Synced just now');
    sync.settings.pending.set(1);
    expect(component.status().text).toBe('1 change pending');
    sync.pending.set(2);
    expect(component.status().text).toBe('3 changes pending');
    sync.busy.set(true);
    expect(component.status().text).toBe('Syncing…');
    sync.conflicts.set([{ id: 'one' }]);
    expect(component.status().text).toBe('1 sync conflict');
  });

  it('exposes pending counts, disables offline sync and retries after a settings failure', () => {
    const { fixture, root, sync } = setup();
    const details = root.querySelector<HTMLButtonElement>('.sync-summary')!;
    const retry = root.querySelector<HTMLButtonElement>('#sync-controls button')!;
    details.click();
    sync.pending.set(2);
    window.dispatchEvent(new Event('offline'));
    fixture.detectChanges();
    expect(details.getAttribute('aria-expanded')).toBe('true');
    expect(details.textContent).toContain('Offline · 2 pending');
    expect(root.textContent).toContain('Characters 2 · Settings 0');
    expect(retry.disabled).toBe(true);
    window.dispatchEvent(new Event('online'));
    sync.settings.error.set('Settings unavailable');
    fixture.detectChanges();
    expect(details.textContent).toContain('Sync needs attention');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Settings unavailable');
    retry.click();
    expect(sync.sync).toHaveBeenCalledOnce();
  });
});
