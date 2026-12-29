import { Component, input, output, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { ExportedCharacter } from '../models/character.model';
import { UiIconComponent } from '../ui-icon.component';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { LiveHint, WizardLivePreview } from './wizard-live-preview';
import { ChildPosition, childStatus, locateChild, toggleChild, wizardDecision } from './wizard-ownership';
import { featureEdits } from './wizard-bookkeeping';
import { clearProficiency, emptyWizardValue, linkedWizardFeature, readWizardValue, toggleWizardRelease, wizardReleased } from './wizard-prefill';

let nextOrigin = 0;

@Component({
  selector: 'app-wizard-origin',
  imports: [UiIconComponent, OverlayModule],
  host: { class: 'inline-flex shrink-0 align-middle', '(click)': '$event.stopPropagation()' },
  template: `
    @let info = status();
    @if (info.visible !== false) {
      <button type="button" class="relative z-10 inline-grid size-7 place-items-center rounded-full text-base hover:bg-surface-container-highest focus-visible:outline-2"
        [class.text-primary]="info.icon === 'wand' || info.icon === 'sparkles'"
        [class.text-tertiary]="info.icon === 'edit-sparkles'" [class.text-on-surface-variant]="info.icon === 'edit'"
        cdkOverlayOrigin #anchor="cdkOverlayOrigin" #trigger
        [attr.aria-label]="label() + ' · ' + info.title" [attr.aria-expanded]="open()"
        [attr.aria-describedby]="open() ? descriptionId : null"
        (mouseenter)="show()" (mouseleave)="leave()" (focus)="show()" (blur)="leave()"
        (click)="show()" (keydown.escape)="close(); $event.stopPropagation()"
        (keydown)="tabToAction($event)">
        <app-ui-icon [name]="info.icon" />
      </button>
      <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="anchor" [cdkConnectedOverlayOpen]="open()"
        [cdkConnectedOverlayPositions]="positions" [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="8"
        (overlayOutsideClick)="close()" (detach)="close()">
        <div class="wizard-hint" (mouseenter)="show()" (mouseleave)="leave()"
          (focusin)="show()" (focusout)="leave()" (keydown.escape)="trigger.focus(); close(); $event.stopPropagation()">
          <strong>{{ label() }} · {{ info.title }}</strong>
          @for (source of live().origins ?? entry()?.origins ?? []; track source.id) {
            <p class="mt-1 text-xs text-on-surface-variant">{{ source.label }} · {{ source.kind }} @if (source.level) { · Level {{ source.level }} } @if (source.rank === 2) { · Expertise }</p>
          }
          @if (live().calculation) { <p class="mt-1 text-xs">{{ live().calculation }}</p> }
          @if (live().text) { <p class="my-1 font-semibold text-primary">{{ live().text }}</p> }
          <p [id]="descriptionId">{{ info.detail }}</p>
          @if (info.canLock) {
            <button type="button" class="mt-2 w-full rounded-md border border-outline bg-surface" (click)="trigger.focus(); lock()">Keep entire entry</button>
          }
          @if (info.action) {
            <div class="mt-2 grid gap-1.5">
              <button type="button" class="rounded-md bg-primary text-on-primary" (click)="trigger.focus(); toggle()">{{ info.action }}</button>
              @if (isProficiency()) {
                <button type="button" class="rounded-md border border-outline bg-surface" (click)="trigger.focus(); clear()">Clear proficiency</button>
              }
            </div>
          }
        </div>
      </ng-template>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    .wizard-hint button { min-height: 2rem; padding: .25rem .5rem; font-weight: 600; cursor: pointer; }
    .wizard-hint button:hover { filter: brightness(1.12); }
    .wizard-hint {
      width: min(15rem, calc(100vw - 1rem));
      padding: .5rem .75rem;
      border-radius: .625rem;
      border: 1px solid var(--md-sys-color-outline-variant);
      background: var(--md-sys-color-surface-container-high);
      color: var(--md-sys-color-on-surface);
      box-shadow: 0 4px 14px rgb(0 0 0 / .18);
      font-size: .8125rem;
      line-height: 1.4;
    }
  `],
})
export class WizardOriginComponent {
  readonly child = input<ChildPosition>();
  readonly sheet = input.required<ExportedCharacter>();
  readonly path = input.required<string[]>();
  readonly label = input.required<string>();
  readonly edited = output<void>();
  readonly open = signal(false);
  readonly descriptionId = 'wizard-origin-' + nextOrigin++;
  readonly positions: ConnectedPosition[] = [
    { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top' },
    { originX: 'center', originY: 'top', overlayX: 'center', overlayY: 'bottom' },
  ];
  private timer?: ReturnType<typeof setTimeout>;
  private readonly preview = inject(WizardLivePreview, { optional: true });
  readonly live = signal<LiveHint>({ text: '' });
  private request = 0;
  entry() {
    const key = JSON.stringify(this.path());
    return this.sheet().creatorWizard?.baseline.find(row => JSON.stringify(row.path) === key);
  }
  show() {
    clearTimeout(this.timer);
    if (this.open()) return;
    this.open.set(true);
    if (!this.preview || this.child()) return;
    const request = ++this.request;
    this.live.set({ text: 'Checking wizard…' });
    void this.preview.hint(this.sheet(), this.path()).then(hint => {
      if (request === this.request && this.open()) this.live.set(hint);
    });
  }
  close() { clearTimeout(this.timer); this.open.set(false); }
  leave() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.close(), 150);
  }
  ngOnDestroy() { clearTimeout(this.timer); }
  tabToAction(event: KeyboardEvent) {
    if (event.key !== "Tab") return;
    const action = document.getElementById(this.descriptionId)?.parentElement?.querySelector('button');
    if (!event.shiftKey && action instanceof HTMLButtonElement) {
      event.preventDefault();
      action.focus();
    } else this.close();
  }

  status(): { icon: string; title: string; detail: string; action?: string; visible?: boolean; canLock?: boolean } {
    const sheet = this.sheet(), history = sheet.creatorWizard, path = this.path();
    const matches = (other: string[]) => other.length === path.length && other.every((part, i) => part === path[i]);
    const entry = history?.baseline?.find(row => matches(row.path));
    const kept = !!history?.protectedPaths?.some(matches);
    const current = readWizardValue(sheet, path);
    if (emptyWizardValue(path, current)) return { icon: 'edit', title: '', detail: '', visible: false };
    const disabled = entry && history?.options[entry.scope] === false ? 'Enable this section in the wizard first. ' : '';
    const position = this.child();
    if (position) {
      const child = locateChild(entry, current, position);
      const status = childStatus(child.field, child.item, child.slot);
      const detail = 'If the parent is removed, this goes with it.';
      if (entry?.locked || child.locked) return {icon:'lock', title:'Parent locked', detail:'Unlock the parent to manage this separately.'};
      if (wizardReleased(sheet, path, current)) return {icon:'sparkles', title:'Parent reset pending', detail:'Cancel the parent handover to manage this separately.'};
      if (status === 'Locked') return {icon:'lock', title:'Locked', detail, action:'Unlock this value'};
      if (status === 'Ready for Wizard') return {icon:'sparkles', title:status, detail:'The next wizard run can replace this value.', action:'Cancel handover'};
      if (status === 'Matches wizard') return {icon:'wand', title:'Class Wizard', detail:'Updates automatically. ' + detail, action:'Keep this value'};
      if (status === 'Changed') return {icon:'edit-sparkles', title:'Modified', detail:'Only this value is protected. ' + detail, action:'Allow Wizard update'};
      return {icon:'edit', title:'Manual', detail:'Kept during updates. ' + detail};
    }
    const edits = entry ? featureEdits(entry,current) : [];
    const reset = edits.length ? 'Applying the wizard after handover resets notes, use limits and resource links. ' : '';
    if (wizardReleased(sheet, path, current)) {
      return { icon: 'sparkles', title: 'Ready for Wizard', detail: disabled + reset + 'Apply the wizard to use its next suggestion. Further edits stay protected.', action: 'Cancel handover' };
    }
    if (entry?.locked) return { icon: 'lock', title: 'Locked', detail: 'Keep this entry and its contents during wizard updates.', action: 'Allow Wizard Update' };
    const managed = entry && wizardDecision(entry, current, kept) === 'Matches wizard';
    if (kept || edits.length) {
      const fields = edits.map(key => ({notes:'Notes',uses:'Uses',resourceLinks:'Resource links'})[key]);
      const separate = fields.length ? fields.join(', ') + ' managed separately. ' : '';
      if (kept) {
        return { icon: 'edit-sparkles', title: 'Protected',
          detail: disabled + 'The wizard kept this value on its last run. It stays protected until you allow an update. ' + separate + reset,
          action: edits.length ? 'Reset entire entry on next apply' : 'Allow Wizard update' };
      }
      return { icon: 'edit-sparkles', title: 'Modified', canLock: !!managed,
        detail: disabled + separate + (managed
          ? 'The wizard can still remove the whole entry, including custom values. '
          : 'The entry also differs from the wizard version. ') + reset, action: 'Reset entire entry on next apply' };
    }
    if (managed && path[1] !== 'level') return { icon: 'wand', title: 'Class Wizard', detail: 'Applying the wizard can update this value.', action: 'Keep Current Value' };
    if (managed) return { icon: 'wand', title: 'Class Wizard', detail: disabled + 'Applying the wizard can update or remove this entry.' };
    if (entry) {
      return { icon: 'edit-sparkles', title: 'Modified',
        detail: disabled + 'This value differs from the last wizard version. Allow its next suggestion for this value only.',
        action: 'Allow Wizard update' };
    }

    if (path[0] === 'features' && linkedWizardFeature(history, path[1])) {
      return { icon: 'edit-sparkles', title: 'Linked to wizard',
        detail: 'The wizard uses your existing feature. You manage its contents.' };
    }
    const canLink = this.isProficiency() || ['character', 'dice', 'slots', 'species', 'speeds'].includes(path[0]);
    return { icon: 'edit', title: 'Manual', visible: true,
      detail: 'This value has no wizard link.',
      action: canLink ? 'Allow Wizard update' : undefined };
  }

  isProficiency() {
    const path = this.path();
    return path[0] === 'saves' || (path[0] === 'character' && path[1] === 'proficiencies');
  }

  clear() {
    clearProficiency(this.sheet(), this.path());
    this.close();
    this.edited.emit();
  }

  lock() {
    const entry = this.entry();
    if (entry) entry.locked = true;
    this.close();
    this.edited.emit();
  }

  toggle() {
    const entry = this.entry();
    const position = this.child();
    if (position) {
      const child = locateChild(entry, readWizardValue(this.sheet(), this.path()), position, true);
      if (child.slot) toggleChild(child.slot, child.field, child.item);
    } else if (this.status().icon === 'wand' && entry) entry.locked = true;
    else toggleWizardRelease(this.sheet(), this.path());
    this.close();
    this.edited.emit();
  }
}
