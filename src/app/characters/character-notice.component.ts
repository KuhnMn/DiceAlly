import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { UiIconComponent } from '../ui-icon.component';

@Component({
  selector: 'app-character-notice',
  imports: [UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let warn = revision() && dirty() && kept() !== revision();
    <aside role="status" class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-secondary-container px-3 py-1 text-sm text-on-secondary-container">
      <div class="flex min-w-0 flex-1 items-center gap-2 py-1" [class.basis-48]="detail() || warn">
        <app-ui-icon [name]="revision() && !warn ? 'reset' : 'info'" class="shrink-0 text-lg" />
        <div class="min-w-0 break-words">
          <strong>{{ title() }}</strong>
          @if (detail()) { <p class="text-xs">{{ detail() }}</p> }
          @if (warn) { <p class="text-xs">{{ temporary() ? 'You have temporary changes.' : 'You have unsaved changes.' }}</p> }
        </div>
      </div>
      <div class="ml-auto flex flex-wrap justify-end gap-1">
        @if (warn) {
          <button type="button" class="min-h-11 rounded-lg px-2 font-semibold hover:bg-surface-container"
            (click)="kept.set(revision()); action.focus()">{{ temporary() ? 'Keep viewing' : 'Keep editing' }}</button>
        }
        <button #action type="button" class="min-h-11 rounded-lg bg-primary px-3 font-semibold text-on-primary disabled:opacity-50"
          [disabled]="busy()" (click)="act.emit()">{{ label() }}</button>
      </div>
    </aside>
  `,
})
export class CharacterNoticeComponent {
  readonly title = input('New version available');
  readonly detail = input('');
  readonly label = input('Reload');
  readonly revision = input('');
  readonly dirty = input(false);
  readonly temporary = input(false);
  readonly busy = input(false);
  readonly act = output<void>();
  readonly kept = signal('');
}
