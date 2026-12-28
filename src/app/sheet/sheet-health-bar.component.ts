import { Component, input, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-sheet-health-bar',
  host: { class: 'flex h-1.5 overflow-hidden rounded-full bg-surface' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="h-full shrink-0 bg-rose transition-[width] duration-300" [style.width.%]="health()"></span>
    <span class="h-full shrink-0 bg-green transition-[width] duration-300" [style.width.%]="temporaryHealth()"></span>
  `,
})
export class SheetHealthBarComponent {
  readonly health = input.required<number>();
  readonly temporaryHealth = input.required<number>();
}
