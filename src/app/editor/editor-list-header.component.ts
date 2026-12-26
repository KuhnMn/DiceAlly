import { Component, input, output, ChangeDetectionStrategy } from '@angular/core';
import { UiIconComponent } from '../ui-icon.component';

@Component({
  selector: 'app-editor-list-header',
  imports: [UiIconComponent],
  host: { class: 'contents' },
  styleUrl: './editor.css',
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="list-heading">
      <div class="flex items-center gap-1">
        <h2>{{ title() }} <span class="list-count">{{ count() }}</span></h2>
        <ng-content />
      </div>
      <button type="button" class="action-button" aria-haspopup="dialog"
        (click)="add.emit()"><app-ui-icon name="plus" /> Add {{ title() }}</button>
    </div>
  `,
})
export class EditorListHeaderComponent {
  readonly title = input.required<string>();
  readonly count = input.required<number>();
  readonly add = output<void>();
}
