import { AboutComponent, type AboutSection } from './legal/about.component';
import { DialogScrollLockService } from './editor/dialog-scroll-lock.service';
import { ContentImportService } from './content/content-import.service';
import { ContentImportStatusComponent } from './content/content-import-status.component';
import { NavigationLoadingService } from './loading/navigation-loading.service';
import { AppDialogComponent } from './app-dialog.component';
import { AppDialogService } from './services/app-dialog.service';
import { ChangeDetectionStrategy, Component, effect, inject, signal, viewChild } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { NavigationEnd } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgOptimizedImage } from '@angular/common';
import { ThemeService } from './services/theme.service';
import { AccountService } from './auth/account.service';
import { SyncStatusComponent } from './characters/sync/sync-status.component';
import { CharacterSyncService } from './characters/sync/character-sync.service';
import { CharacterStore } from './stores/character.store';
import { UnsavedChangesGuard } from './guards/unsaved-changes.guard';
import { version as appVersion } from '../../package.json';

@Component({
  selector: 'app-root',
  imports: [AboutComponent, ContentImportStatusComponent, RouterOutlet, NgOptimizedImage, AppDialogComponent, SyncStatusComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0 w-full', '(window:beforeunload)': 'warnBeforeUnload($event)' }
})
export class App {
  readonly version = appVersion;
  readonly contentImports = inject(ContentImportService);
  readonly navigation = inject(NavigationLoadingService);
  readonly account = inject(AccountService);
  readonly sync = inject(CharacterSyncService);
  private readonly router = inject(Router);
  private readonly characterStore = inject(CharacterStore);
  private readonly unsavedChanges = inject(UnsavedChangesGuard);
  readonly signingOut = signal(false);
  readonly aboutPage = signal(false);
  readonly info = signal<AboutSection | null>(null);
  private readonly scrollLock = inject(DialogScrollLockService);

  openInfo(dialog: HTMLDialogElement, section: AboutSection) {
    this.info.set(section);
    dialog.showModal();
    dialog.scrollTop = 0;
    this.scrollLock.lock();
  }

  closeInfo() {
    this.info.set(null);
    this.scrollLock.unlock();
  }

  readonly libraryOpen = signal(false);
  private readonly syncStatus = viewChild(SyncStatusComponent);
  readonly creatorOpen = signal(false);
  readonly sheetOpen = signal(false);
  private hadAccess = false;
  constructor() {
    // Load and apply the saved theme on startup.
    inject(ThemeService);
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (!(event instanceof NavigationEnd)) return;
      const path = event.urlAfterRedirects.split('?')[0];
      this.aboutPage.set(path === '/about');
      const libraryPath = path.split('#')[0];
      this.libraryOpen.set(['/', '/content', '/compendium', '/tutorial'].includes(libraryPath) || libraryPath.startsWith('/compendium/'));
      this.creatorOpen.set(/^\/(?:characters\/new|characters\/[^/]+\/edit|shared-characters\/[^/]+\/[^/]+\/edit|tutorial\/creator)\/?$/.test(libraryPath));
      this.syncStatus()?.detailsOpen.set(false);
      this.sheetOpen.set(/^\/(?:sheet|tutorial\/sheet|characters\/(?!new(?:\/|$))[^/]+|shared-characters\/[^/]+\/[^/]+)\/?$/.test(path));
      if (this.characterStore.practiceCharacter() && path !== '/tutorial/sheet') {
        this.characterStore.clearNativeContext();
        this.characterStore.setCharacter(null);
      }
      if (this.characterStore.sharedCharacter() && !path.startsWith('/shared-characters/')) {
        this.characterStore.clearNativeContext();
        this.characterStore.setCharacter(null);
      }
    });
    effect(() => {
      const accessible = this.account.accessible();
      if (this.hadAccess && !accessible) void this.router.navigateByUrl('/login');
      this.hadAccess = accessible;
    });
  }
  reloadPage() { window.location.reload(); }
  async signOut() {
    if (this.signingOut()) return;
    const warning = this.sync.busy() || this.sync.pending() || this.sync.settings.busy() || this.sync.settings.pending()
      ? 'Sync is running or changes are waiting to upload. Signing out stops further syncing; pending changes remain on this device for this account. They may not yet be available on other devices. Sign out anyway?'
      : 'Sign out of this device? Local character copies will remain stored for this account.';
    if (!await this.dialogs.confirm(warning, 'Sign Out', 'Sign Out')) return;
    this.signingOut.set(true);
    try {
      // Same-URL navigation is skipped and returns false. That must not cancel sign-out on /login.
      const onLoginPage = this.router.parseUrl(this.router.url).root.children['primary']?.segments.map(segment => segment.path).join('/') === 'login';
      if (!onLoginPage && !await this.router.navigateByUrl('/login')) return;
      await this.account.signOut();
      this.characterStore.clearNativeContext();
      this.characterStore.setCharacter(null);
      this.unsavedChanges.resetGuard();
    } catch {
      await this.dialogs.alert('Sign-out failed. Your session may still be active. Please try again.');
    } finally { this.signingOut.set(false); }
  }
  warnBeforeUnload(event: BeforeUnloadEvent) {
    if (this.account.accessible() && (this.sync.busy() || this.sync.pending() || this.sync.settings.busy() || this.sync.settings.pending())) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
  readonly dialogs = inject(AppDialogService);
  
  protected readonly title = signal('Dice Ally');
}
