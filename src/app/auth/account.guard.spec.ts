import { deferred } from '../deferred.testing';
import { TestBed } from '@angular/core/testing';
import { routes } from '../app.routes';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AccountService } from './account.service';
import { requireApprovedAccount } from './account.guard';
import { CharacterSyncService } from '../characters/sync/character-sync.service';

describe('Approved account guard', () => {
  function setup(approved: boolean, sync = async () => {}) {
    const accessible = vi.fn(() => approved);
    const ensureInitialSync = vi.fn(sync);
    TestBed.configureTestingModule({ providers: [
      provideRouter([]),
      { provide: CharacterSyncService, useValue: { ensureInitialSync } },
      { provide: AccountService, useValue: { ready: Promise.resolve(), accessible } },
    ] });
    return { accessible, ensureInitialSync, navigate: () => TestBed.runInInjectionContext(requireApprovedAccount) };
  }

  function expectLogin(result: boolean | UrlTree) {
    if (typeof result === 'boolean') throw new Error('Expected a redirect');
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/login');
  }

  it('redirects an unapproved deep link before loading character routes or starting sync', async () => {
    const { ensureInitialSync } = setup(false);
    const router = TestBed.inject(Router);
    const loadChildren = vi.fn(async () => []);
    router.resetConfig(routes.map(route => route.loadChildren ? { ...route, loadChildren } : route));
    await router.navigateByUrl('/characters/hero/edit');
    expect(router.url).toBe('/login');
    expect(loadChildren).not.toHaveBeenCalled();
    expect(ensureInitialSync).not.toHaveBeenCalled();
  });

  it.each([true, false])('waits for sync and rechecks access (still approved: %s)', async approved => {
    const started = deferred<void>();
    const finish = deferred<void>();
    const { navigate, accessible } = setup(true, () => {
      started.resolve();
      return finish.promise;
    });
    let completed = false;
    const navigation = navigate().finally(() => { completed = true; });
    await started.promise;
    expect(completed).toBe(false);
    accessible.mockReturnValue(approved);
    finish.resolve();
    const result = await navigation;
    if (approved) expect(result).toBe(true);
    else expectLogin(result);
  });
});
