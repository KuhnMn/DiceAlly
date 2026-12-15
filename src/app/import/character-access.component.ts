import { Component, OnInit, inject, input, signal } from '@angular/core';
import { CharacterSharingService } from '../characters/character-sharing.service';
import { formatShareCode } from '../characters/character-share-codes';
import { AccessRole, SHARE_ROLE_LABEL, ShareRole } from '../characters/sync/firebase-character-shares';
import { AppDialogService } from '../services/app-dialog.service';

@Component({
  selector: 'app-character-access',
  template: `
    <div class="space-y-4">
      <div>
        <label class="block text-sm font-semibold">New Share Code
          <select class="mt-1 min-h-10 w-full rounded-lg border border-outline bg-surface px-2"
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
        <button type="button" class="min-h-10 rounded-lg bg-primary px-4 font-semibold text-on-primary"
          (click)="create()" [disabled]="busy()">Create One-Time Code</button>
      </div>
      @if (error()) { <p role="alert" class="text-sm text-error">{{ error() }}</p> }
      @if (message()) { <p role="status" class="text-sm text-on-surface-variant">{{ message() }}</p> }
      <section>
        <h3 class="font-semibold">Open Codes</h3>
        <p class="mb-2 text-xs text-on-surface-variant">Each code can be accepted by one account and expires within 24 hours.</p>
        @for (invite of invitations(); track invite.code) {
          <div class="space-y-2 border-t border-outline-variant py-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <code class="break-all font-semibold">{{ formatCode(invite.code) }}</code>
              <button type="button" class="min-h-10 rounded-lg bg-secondary-container px-3 text-on-secondary-container"
                (click)="copy(invite.code)">Copy Code</button>
            </div>
            <div class="flex flex-wrap gap-2">
              <select aria-label="Code permission" class="min-h-10 rounded-lg border border-outline bg-surface px-2"
                [value]="invite.role" [disabled]="busy()" (change)="changeCode(invite.code, $any($event.target).value)">
                @for (option of roles; track option) { <option [value]="option">{{ labels[option] }}</option> }
              </select>
              <button type="button" class="min-h-10 rounded-lg border border-outline-variant px-3"
                [disabled]="busy()" (click)="revokeCode(invite.code)">Revoke Code</button>
            </div>
          </div>
        } @empty { <p class="text-sm text-on-surface-variant">No open codes.</p> }
      </section>
      <section>
        <h3 class="font-semibold">People With Access</h3>
        @for (grant of grants(); track grant.uid) {
          <div class="space-y-2 border-t border-outline-variant py-2">
            <p class="break-all text-sm">{{ grant.recipientName }}</p>
            <div class="flex flex-wrap gap-2">
              <select [attr.aria-label]="'Access for ' + grant.recipientName" class="min-h-10 rounded-lg border border-outline bg-surface px-2"
                [value]="grant.role" [disabled]="busy()" (change)="changeAccess(grant.uid, $any($event.target).value)">
                <option value="view">{{ labels.view }}</option>
                <option value="edit">{{ labels.edit }}</option>
              </select>
              <button type="button" class="min-h-10 rounded-lg border border-outline-variant px-3"
                [disabled]="busy()" (click)="revokeAccess(grant.uid)">Remove Access</button>
            </div>
          </div>
        } @empty { <p class="text-sm text-on-surface-variant">No active grants.</p> }
      </section>
    </div>
  `,
})
export class CharacterAccessComponent implements OnInit {
  readonly characterId = input.required<string>();
  private readonly sharing = inject(CharacterSharingService);
  private readonly dialogs = inject(AppDialogService);
  readonly role = signal<ShareRole>('copy');
  readonly roles: ShareRole[] = ['copy', 'view', 'edit'];
  readonly labels = SHARE_ROLE_LABEL;
  readonly formatCode = formatShareCode;
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly invitations = signal<Awaited<ReturnType<CharacterSharingService['invitations']>>>([]);
  readonly grants = signal<{ uid: string; role: AccessRole; recipientName: string }[]>([]);

  ngOnInit() { void this.run(); }
  create() { return this.run(() => this.sharing.create(this.characterId(), this.role())); }
  changeCode(code: string, role: ShareRole) { return this.run(() => this.sharing.changeInvitation(code, role)); }
  revokeCode(code: string) { return this.run(() => this.sharing.revoke(code, this.characterId())); }
  changeAccess(uid: string, role: AccessRole) { return this.run(() => this.sharing.changeGrant(this.characterId(), uid, role)); }
  revokeAccess(uid: string) { return this.run(() => this.sharing.revokeGrant(this.characterId(), uid)); }

  private async run(action?: () => Promise<unknown>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try {
      await action?.();
    } catch (error) {
      this.error.set(String(error));
    }
    try {
      const [invitations, grants] = await Promise.all([
        this.sharing.invitations(this.characterId()), this.sharing.grants(this.characterId()),
      ]);
      this.invitations.set(invitations.filter(entry => !entry.claimedBy && entry.expiresAt > Date.now()));
      this.grants.set(Object.entries(grants).map(([uid, grant]) => ({ uid, ...grant })));
    } catch (error) {
      this.error.set(String(error));
    } finally { this.busy.set(false); }
  }

  async copy(code: string) {
    const formatted = formatShareCode(code);
    try {
      await navigator.clipboard.writeText(formatted);
      this.message.set('Share code copied.');
    } catch { await this.dialogs.showCopy('Copy Share Code', formatted); }
  }
}
