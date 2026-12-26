import { inject, Injector } from '@angular/core';
import { Router } from '@angular/router';
import { AccountService } from './account.service';
import { loadWithRetry } from '../loading/lazy-load';

export const requireApprovedAccount = async () => {
  const account = inject(AccountService);
  const router = inject(Router);
  const injector = inject(Injector);
  await account.ready;
  if (!account.accessible()) return router.createUrlTree(['/login']);
  const { CharacterSyncService } = await loadWithRetry(
    () => import('../characters/sync/character-sync.service'), 'CharacterSyncService');
  if (!account.accessible()) return router.createUrlTree(['/login']);
  await injector.get(CharacterSyncService).ensureInitialSync();
  return account.accessible() || router.createUrlTree(['/login']);
};
