import { loadWithRetry } from './loading/lazy-load';
import type { Routes } from '@angular/router';
import { requireApprovedAccount } from './auth/account.guard';

export const routes: Routes = [
  { path: 'about', loadComponent: () => loadWithRetry(() => import('./legal/about.component'), 'AboutComponent').then(m => m.AboutComponent) },
  { path: 'impressum', redirectTo: 'about', pathMatch: 'full' },
  { path: 'datenschutz', redirectTo: '/about?section=privacy', pathMatch: 'full' },
  { path: 'login', loadComponent: () => loadWithRetry(() => import('./auth/login.component'), 'LoginComponent').then(m => m.LoginComponent) },
  {
    path: '', canMatch: [requireApprovedAccount],
    loadChildren: () => loadWithRetry(() => import('./account.routes'), 'accountRoutes').then(m => m.accountRoutes),
  },
];
