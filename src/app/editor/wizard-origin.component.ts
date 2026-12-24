import { Component, input, output } from '@angular/core';
import { ExportedCharacter } from '../models/character.model';
import { UiIconComponent } from '../ui-icon.component';
import { CatalogDialogComponent } from './catalog-dialog.component';
import { wizardStatus } from './wizard-bookkeeping';
import { readWizardValue, toggleWizardRelease, wizardReleased } from './wizard-prefill';

@Component({
  selector: 'app-wizard-origin',
  imports: [UiIconComponent, CatalogDialogComponent],
  host: { class: 'inline-flex shrink-0 align-middle', '(click)': '$event.stopPropagation()' },
  template: `
    @let info = status();
    @if (info.visible !== false) {
      <button type="button" class="relative z-10 inline-grid size-7 place-items-center rounded-full text-base hover:bg-surface-container-highest focus-visible:outline-2"
        [class.text-primary]="info.icon === 'wand' || info.icon === 'sparkles'"
        [class.text-tertiary]="info.icon === 'lock'" [class.text-on-surface-variant]="info.icon === 'edit'"
        [title]="info.title + ' · ' + info.detail" [attr.aria-label]="label() + ' · ' + info.title"
        aria-haspopup="dialog" [attr.aria-expanded]="open" (click)="open = true">
        <app-ui-icon [name]="info.icon" />
      </button>
    }
    @if (open) {
      <app-catalog-dialog [title]="label()" [subtitle]="info.title" [compact]="true" (closed)="open = false">
        <div class="space-y-3 text-sm leading-relaxed">
          <p>{{ info.detail }}</p>
          @if (info.action) {
            <p>Your current value stays in place until you review and apply the Class Wizard with this section enabled. Only this entry is affected.</p>
            <button type="button" class="action-button" (click)="toggle()">{{ info.action }}</button>
          }
        </div>
      </app-catalog-dialog>
    }
  `,
})
export class WizardOriginComponent {
  readonly sheet = input.required<ExportedCharacter>();
  readonly path = input.required<string[]>();
  readonly label = input.required<string>();
  readonly edited = output<void>();
  open = false;

  status(): { icon: string; title: string; detail: string; action?: string; visible?: boolean } {
    const sheet = this.sheet(), history = sheet.creatorWizard, path = this.path();
    const matches = (other: string[]) => other.length === path.length && other.every((part, i) => part === path[i]);
    const entry = history?.baseline?.find(row => matches(row.path));
    const kept = !!history?.protectedPaths?.some(matches);
    const current = readWizardValue(sheet, path);
    const disabled = entry && history?.options[entry.scope] === false ? 'This section is off in the wizard. Enable it to receive updates. ' : '';
    if (wizardReleased(sheet, path, current)) {
      return { icon: 'sparkles', title: 'Ready for Wizard', detail: disabled + 'The next matching wizard suggestion can replace this value only while it stays unchanged.', action: 'Cancel handover' };
    }
    const managed = entry && wizardStatus(entry, current, kept) === 'Matches wizard';
    if (path[0] === 'resources') {
      return { icon: managed ? 'wand' : 'edit', title: managed ? 'Class Wizard' : 'Manual resource',
        detail: 'Selecting this resource in the wizard replaces its definition, even after manual edits. Spent uses are kept.' };
    }
    if (managed) return { icon: 'wand', title: 'Class Wizard', detail: disabled + 'Matches the last wizard proposal. Applying the wizard can update or remove this entry when its section is enabled.' };
    if (entry || kept) {
      return { icon: 'lock', title: current === undefined ? 'Removed' : kept ? 'Protected' : 'Modified',
        detail: disabled + (current === undefined ? 'The wizard keeps this entry removed. Allow it to return if the wizard proposes it again.'
          : 'The wizard normally keeps this value unless you override edits. Allow a matching suggestion to replace it without overriding the whole section.'),
        action: 'Allow Wizard update' };
    }
    const empty = current == null || current === 'NONE' || current === false;
    const canLink = ['character', 'dice', 'slots', 'species', 'speeds'].includes(path[0]);
    return { icon: 'edit', title: 'Manual', visible: !empty,
      detail: 'No wizard link is recorded. You can edit this value directly.',
      action: canLink ? 'Allow Wizard update' : undefined };
  }

  toggle() {
    toggleWizardRelease(this.sheet(), this.path());
    this.open = false;
    this.edited.emit();
  }
}
