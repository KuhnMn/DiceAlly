import { Component, DestroyRef, effect, inject, input, signal, untracked, ChangeDetectionStrategy } from '@angular/core';
import { CharacterSharingService } from '../characters/character-sharing.service';
import { formatShareCode } from '../characters/character-share-codes';
import { AccessRole, SHARE_ROLE_LABEL, ShareRole } from '../characters/sync/firebase-character-shares';
import { UiIconComponent } from '../ui-icon.component';
import { AppDialogService } from '../services/app-dialog.service';

@Component({
  selector: 'app-character-access',
  imports: [UiIconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="space-y-4" [attr.aria-busy]="busy()">
      <section class="rounded-lg border border-outline-variant bg-surface-container p-3 sm:p-4">
        <label class="block text-sm font-semibold">New Share Code
          <select class="mt-1 min-h-10 w-full rounded-lg border border-outline-variant bg-surface px-2"
            [disabled]="busy()" [value]="role()" (change)="role.set($any($event.target).value)">
            @for (option of roles; track option) { <option [value]="option">{{ labels[option] }}</option> }
          </select>
        </label>
        <p class="my-2 text-sm text-on-surface-variant">
          @switch (role()) {
            @case ('copy') { Creates an independent copy in the recipient’s account. }
            @case ('view') { Opens the current character with temporary changes that are discarded on exit. }
            @case ('edit') { Lets the recipient edit the Creator and save changes to this character. }
          }
        </p>
        <button type="button" class="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-on-primary disabled:opacity-50"
          (click)="create()" [disabled]="busy()"><app-ui-icon name="link" /> Create One-Time Code</button>
      </section>
      @if (error()) { <p role="alert" class="rounded-lg bg-error-container p-3 text-sm text-on-error-container">{{ error() }}</p> }
      <p role="status" class="text-sm text-on-surface-variant" [class.sr-only]="!message()">{{ message() }}</p>
      @if (busy() && !loaded()) {
        <p class="flex items-center gap-2 text-sm text-on-surface-variant"><app-ui-icon name="loader" class="animate-spin" /> Loading access…</p>
      } @else {
        <section>
          <h3 class="font-semibold">Open Codes</h3>
          <p class="mb-2 text-xs text-on-surface-variant">Each code can be accepted by one account and expires within 24 hours.</p>
          <div class="space-y-2">
            @for (invite of invitations(); track invite.code) {
              <div class="space-y-2 rounded-lg border-2 border-outline-variant bg-surface-container p-3">
                <code class="block select-all text-center text-base font-semibold tracking-wider text-primary [overflow-wrap:anywhere] sm:text-xl">{{ formatCode(invite.code) }}</code>
                <div class="flex flex-wrap gap-2">
                  <select aria-label="Code permission" class="min-h-10 min-w-0 flex-1 rounded-lg border border-outline-variant bg-surface px-2 text-sm"
                    [value]="invite.role" [disabled]="busy()" (change)="changeCode(invite.code, $any($event.target).value)">
                    @for (option of roles; track option) { <option [value]="option">{{ labels[option] }}</option> }
                  </select>
                  <button type="button" class="inline-flex min-h-10 items-center gap-1 rounded-lg bg-secondary-container px-3 text-sm font-medium text-on-secondary-container hover:bg-secondary"
                    (click)="copy(invite.code)"><app-ui-icon name="copy" /> Copy Code</button>
                  <button type="button" class="min-h-10 rounded-lg bg-rose-container px-3 text-sm font-medium text-on-rose-container hover:bg-rose disabled:opacity-50"
                    [disabled]="busy()" (click)="revokeCode(invite.code)">Revoke Code</button>
                </div>
              </div>
            } @empty { <p class="text-sm text-on-surface-variant">No open codes.</p> }
          </div>
        </section>
        <section>
          <h3 class="mb-2 font-semibold">People With Access</h3>
          <div class="space-y-2">
            @for (grant of grants(); track grant.uid) {
              <div class="space-y-2 rounded-lg border border-outline-variant bg-surface-container p-3">
                <p class="text-sm font-medium [overflow-wrap:anywhere]">{{ grant.recipientName }}</p>
                <div class="flex flex-wrap gap-2">
                  <select [attr.aria-label]="'Access for ' + grant.recipientName"
                    class="min-h-10 min-w-0 flex-1 rounded-lg border border-outline-variant bg-surface px-2 text-sm"
                    [value]="grant.role" [disabled]="busy()" (change)="changeAccess(grant.uid, $any($event.target).value)">
                    <option value="view">{{ labels.view }}</option>
                    <option value="edit">{{ labels.edit }}</option>
                  </select>
                  <button type="button" class="min-h-10 rounded-lg bg-rose-container px-3 text-sm font-medium text-on-rose-container hover:bg-rose disabled:opacity-50"
                    [disabled]="busy()" (click)="revokeAccess(grant.uid)">Remove Access</button>
                </div>
              </div>
            } @empty { <p class="text-sm text-on-surface-variant">No active grants.</p> }
          </div>
        </section>
      }
    </div>
  `,
})
export class CharacterAccessComponent {
  readonly characterId = input.required<string>();
  private readonly sharing = inject(CharacterSharingService);
  private readonly dialogs = inject(AppDialogService);
  private readonly destroyRef = inject(DestroyRef);
  readonly role = signal<ShareRole>('copy');
  readonly roles: ShareRole[] = ['copy', 'view', 'edit'];
  readonly labels = SHARE_ROLE_LABEL;
  readonly formatCode = formatShareCode;
  readonly busy = signal(false);
  readonly loaded = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly invitations = signal<Awaited<ReturnType<CharacterSharingService['invitations']>>>([]);
  readonly grants = signal<{ uid: string; role: AccessRole; recipientName: string }[]>([]);

  private refreshPending = false;

  constructor() {
    effect(() => {
      this.sharing.syncCompleted();
      this.sharing.changed();
      untracked(() => {
        if (this.busy()) this.refreshPending = true;
        else void this.run();
      });
    });
  }
  create() { return this.run(() => this.sharing.create(this.characterId(), this.role())); }
  changeCode(code: string, role: ShareRole) { return this.run(() => this.sharing.changeInvitation(code, role)); }
  revokeCode(code: string) { return this.run(() => this.sharing.revoke(code, this.characterId())); }
  changeAccess(uid: string, role: AccessRole) { return this.run(() => this.sharing.changeGrant(this.characterId(), uid, role)); }
  revokeAccess(uid: string) { return this.run(() => this.sharing.revokeGrant(this.characterId(), uid)); }

  private async run(action?: () => Promise<unknown>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    if (action) this.message.set('');
    try {
      await action?.();
    } catch (error) {
      this.error.set(String(error));
    }
    this.refreshPending = false;
    try {
      const [invitations, grants] = await Promise.all([
        this.sharing.invitations(this.characterId()), this.sharing.grants(this.characterId()),
      ]);
      this.invitations.set(invitations.filter(entry => !entry.claimedBy && entry.expiresAt > Date.now()));
      this.grants.set(Object.entries(grants).map(([uid, grant]) => ({ uid, ...grant })));
    } catch (error) {
      this.error.set(String(error));
    } finally {
      this.loaded.set(true);
      this.busy.set(false);
      if (this.refreshPending && !this.destroyRef.destroyed) void this.run();
    }
  }

  async copy(code: string) {
    const formatted = formatShareCode(code);
    try {
      await navigator.clipboard.writeText(formatted);
      this.message.set('Share code copied.');
    } catch { await this.dialogs.showCopy('Copy Share Code', formatted); }
  }
}
