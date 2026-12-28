import { Component, ElementRef, OnDestroy, OnInit, afterNextRender, inject, input, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { DawnPreview, validDawn } from './services/dawn-recovery';
import { A11yModule } from '@angular/cdk/a11y';
import { AppDialogRequest, AppDialogService } from './services/app-dialog.service';
import { DialogScrollLockService } from './editor/dialog-scroll-lock.service';

@Component({
  selector: 'app-dialog',
  imports: [A11yModule],
  styleUrl: './editor/editor.css',
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <dialog #modal class="fixed inset-0 m-0 h-full max-h-none w-full max-w-none border-0 bg-transparent p-4 text-on-surface open:grid place-items-center backdrop:bg-black/55" (click)="dismiss()" (cancel)="escape($event)">
      <section role="alertdialog" aria-modal="true" aria-labelledby="app-dialog-title" aria-describedby="app-dialog-message"
        cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (click)="$event.stopPropagation()"
        class="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-lg border-2 border-outline-variant bg-surface-container p-4 shadow-xl">
        <h2 id="app-dialog-title" class="text-base font-bold text-primary">{{ request().title }}</h2>
        <p id="app-dialog-message" class="text-sm mt-2 whitespace-pre-line break-words">{{ request().message }}</p>
        @if (request().copyValue; as value) {
          <textarea readonly aria-label="Value to copy" class="editor-input mt-3" rows="3" [value]="value" (focus)="select($event)"></textarea>
        }
        @if (request().dawn; as dawn) {
          @if (dawn.rows.length) {
            <label class="mt-3 flex min-h-11 items-center gap-2 border-t border-outline-variant font-semibold">
              <input type="checkbox" class="size-5 accent-primary" #passDawn [checked]="dawn.enabled" (change)="dawn.enabled = passDawn.checked" /> Pass Dawn
            </label>
            @if (dawn.enabled) {
              @if (needsDawnInput(dawn)) {
                <p class="text-sm text-on-surface-variant">Enter your roll or 0 for none. You only regain spent uses.</p>
              }
              @for (row of dawn.rows; track $index) {
                @if (row.formula) {
                  <label class="mt-2 flex items-center justify-between gap-3 rounded bg-surface-container-high p-2 text-sm">
                    <span class="min-w-0 break-words">{{ row.label }}
                      <span class="block text-xs text-on-surface-variant">{{ row.formula }} · Up to {{ row.maximum }}</span>
                      @if (row.amount !== null && row.amount > row.maximum) {
                        <span class="block text-xs text-primary" aria-live="polite">You’ll regain {{ row.maximum }}.</span>
                      }
                    </span>
                    <input type="number" min="0" step="1" required class="editor-input max-w-20" #roll
                      [value]="row.amount ?? ''" (input)="row.amount = roll.value === '' ? null : roll.valueAsNumber" />
                  </label>
                } @else {
                  <div class="mt-2 flex items-center justify-between gap-3 rounded bg-surface-container-high p-2 text-sm">
                    <span class="min-w-0 break-words">{{ row.label }}</span>
                    <span class="shrink-0 text-xs text-on-surface-variant">Auto +{{ row.maximum }}</span>
                  </div>
                }
              }
            }
          }
        }
        <footer class="flex flex-wrap justify-end gap-2 mt-4">
          @if (request().cancellable || request().secondaryLabel) {
            <button type="button" class="secondary-button" [attr.cdkFocusInitial]="request().secondaryLabel ? null : ''" (click)="dialogs.finish(false)">{{ request().secondaryLabel || 'Cancel' }}</button>
          }
          <button type="button" class="action-button disabled:opacity-40" [disabled]="!validDawn(request().dawn)" [attr.autofocus]="request().secondaryLabel ? '' : null" [attr.cdkFocusInitial]="request().secondaryLabel ? '' : null" (click)="dialogs.finish(true)">{{ request().confirmLabel }}</button>
        </footer>
      </section>
    </dialog>
  `,
})
export class AppDialogComponent implements OnInit, OnDestroy {
  readonly validDawn = validDawn;
  needsDawnInput(dawn: DawnPreview) { return dawn.rows.some(row => !!row.formula); }
  readonly request = input.required<AppDialogRequest>();
  readonly dialogs = inject(AppDialogService);
  private readonly scrollLock = inject(DialogScrollLockService);
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  constructor() {
    afterNextRender(() => this.modal().nativeElement.showModal());
  }
  ngOnInit() { this.scrollLock.lock(); }
  ngOnDestroy() { this.modal().nativeElement.close(); this.scrollLock.unlock(); }
  select(event: Event) { (event.target as HTMLTextAreaElement).select(); }
  dismiss() { this.dialogs.finish(!this.request().cancellable); }
  escape(event: Event) {
    event.preventDefault(); event.stopPropagation(); this.dismiss();
  }
}
