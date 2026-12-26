import { NgTemplateOutlet } from '@angular/common';
import { rankSearchResults, suggestedFirst } from '../search-ranking';
import { UiIconComponent } from '../ui-icon.component';
import { Component, TemplateRef, ElementRef, ViewChild, inject, input, output, ChangeDetectionStrategy } from '@angular/core';
import { ScrollDispatcher } from '@angular/cdk/scrolling';
import { CdkConnectedOverlay, ConnectedPosition, FlexibleConnectedPositionStrategy, OverlayModule } from '@angular/cdk/overlay';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { FormsModule } from '@angular/forms';

export interface SelectOption { value: string; label: string; disabled?: boolean; suggested?: boolean; badge?: string; }

/** A single selection with its search inside the dropdown window. */
@Component({
  selector: 'app-searchable-select',
  imports: [NgTemplateOutlet, UiIconComponent, FormsModule, OverlayModule, CdkTrapFocus],
  styleUrl: './editor.css',
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="flex min-w-0 items-center">
      <div class="min-w-0 flex-1" cdkOverlayOrigin #origin="cdkOverlayOrigin" (keydown)="keydown($event)">
        <button #trigger type="button" class="editor-input flex items-center justify-between gap-2 text-left" [class.compact-select]="compact()"
          aria-haspopup="dialog" [attr.aria-expanded]="open" [attr.aria-controls]="popupId" [attr.aria-label]="label()"
          [disabled]="disabled()" (click)="toggle($event)">
          @let selectedOption = currentOption;
          <span class="min-w-0 flex-1 truncate">{{ selectedOption?.label ?? placeholder() }}</span>
          @if (selectedOption?.badge) { <span class="shrink-0 rounded bg-on-surface/10 px-1.5 py-0.5 text-xs font-medium">{{ selectedOption?.badge }}</span> }
          <span class="shrink-0 text-xs" aria-hidden="true"><app-ui-icon name="chevron-down" /></span>
        </button>
      </div>
      @if (showSelectedAction() && optionAction() && value()) {
        <ng-container [ngTemplateOutlet]="optionAction()" [ngTemplateOutletContext]="{ $implicit: value() }" />
      }
    </div>
    <ng-template cdkConnectedOverlay #overlay="cdkConnectedOverlay" [cdkConnectedOverlayOrigin]="origin" [cdkConnectedOverlayOpen]="open"
      [cdkConnectedOverlayPositions]="positions" [cdkConnectedOverlayWidth]="popupWidth"
      [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="12"
      (attach)="trackOrigin(overlay)" (positionChange)="checkOrigin($event.scrollableViewProperties.isOriginOutsideView)"
      (overlayOutsideClick)="outside($event)" (detach)="open = false">
        <div #popup [id]="popupId" role="dialog" tabindex="-1" cdkTrapFocus [attr.aria-label]="label() + ' options'" (keydown)="keydown($event)"
          class="flex max-h-[calc(100dvh-1.5rem)] w-full flex-col rounded-lg border-2 border-outline-variant bg-surface p-2 text-on-surface shadow-xl">
          <input type="search" class="editor-input mb-2 shrink-0" [(ngModel)]="search" [ngModelOptions]="{standalone: true}"
            [attr.aria-label]="'Search ' + label()" placeholder="Search…" />
          <div [attr.role]="optionAction() ? 'group' : 'listbox'" [attr.aria-label]="label()" class="min-h-0 max-h-72 overflow-y-auto overscroll-contain space-y-0.5">
            @for (option of filtered; track option.value) {
              <div class="flex min-w-0 items-center">
                <button type="button" [attr.role]="optionAction() ? null : 'option'" [attr.data-value]="option.value"
                  [attr.aria-selected]="optionAction() ? null : value() === option.value"
                  [attr.aria-pressed]="optionAction() ? value() === option.value : null"
                  [disabled]="option.disabled" [class.bg-secondary-container]="value() === option.value"
                  class="block min-w-0 flex-1 rounded px-2 py-1.5 text-left text-sm whitespace-normal break-words hover:bg-secondary-container focus:bg-secondary-container"
                  (click)="choose(option.value)">{{ option.label }}
                    @if (option.badge) { <span class="ml-1 inline-block rounded bg-on-surface/10 px-1.5 py-0.5 text-xs font-medium">{{ option.badge }}</span> }
                </button>
                @if (optionAction()) {
                  <ng-container [ngTemplateOutlet]="optionAction()" [ngTemplateOutletContext]="{ $implicit: option.value }" />
                }
              </div>
            } @empty { <p class="p-2 text-xs text-on-surface-variant">No matching options.</p> }
          </div>
        </div>
    </ng-template>
  `,
})
export class SearchableSelectComponent {
  readonly showSelectedAction = input(true);
  readonly optionAction = input<TemplateRef<{ $implicit: string }> | null>(null);
  readonly options = input.required<SelectOption[]>();
  readonly value = input('');
  readonly label = input('Selection');
  readonly placeholder = input('Select an option');
  readonly disabled = input(false);
  readonly compact = input(false);
  readonly selected = output<string>();
  readonly popupId = `select-${crypto.randomUUID()}`;
  readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
  ];
  popupWidth = 280;
  private touchOpen = false;
  private initialHeight = 0;
  private panel?: HTMLElement;
  @ViewChild('popup') set popup(element: ElementRef<HTMLElement> | undefined) {
    this.panel = element?.nativeElement;
    // Keep focus inside the overlay without summoning a soft keyboard on tap.
    const target = this.touchOpen ? this.panel : this.panel?.querySelector('input');
    target?.focus({ preventScroll: true });
  }
  @ViewChild('trigger') private trigger?: ElementRef<HTMLButtonElement>;
  open = false;
  search = '';
  get currentOption() { return this.options().find(option => option.value === this.value()); }
  get filtered() {
    const query = this.search.trim().toLowerCase();
    const matches = this.options().filter(option => option.label.toLowerCase().includes(query));
    if (!query) return matches;
    const ranked = rankSearchResults(matches, query, option => option.label);
    return ranked.some(option => option.suggested) ? ranked.sort(suggestedFirst) : ranked;
  }
  private readonly scrolls = inject(ScrollDispatcher);

  // The popup lives outside the dialog. Let CDK detect when the field leaves its scroll area.
  trackOrigin(overlay: CdkConnectedOverlay) {
    const strategy = overlay.overlayRef.getConfig().positionStrategy;
    if (this.trigger && strategy instanceof FlexibleConnectedPositionStrategy) {
      strategy.withScrollableContainers(this.scrolls.getAncestorScrollContainers(this.trigger));
    }
  }

  private viewportHeight() { return window.visualViewport?.height ?? window.innerHeight; }

  checkOrigin(outside: boolean) {
    if (!outside) return;
    // A keyboard resize can temporarily put the trigger behind the dialog footer.
    if (this.touchOpen && this.panel?.querySelector('input:focus') && this.viewportHeight() < this.initialHeight) return;
    this.open = false;
  }

  toggle(event?: MouseEvent) {
    this.open = !this.open;
    if (this.open) {
      const pointer = (event as PointerEvent | undefined)?.pointerType;
      this.touchOpen = pointer === 'touch' || pointer === 'pen'
        || (!pointer && !!event?.detail && !!window.matchMedia?.('(pointer: coarse)').matches);
      this.initialHeight = this.viewportHeight();
      this.search = '';
      this.popupWidth = Math.min(Math.max(this.trigger?.nativeElement.getBoundingClientRect().width ?? 0, 280), window.innerWidth - 24);
    }
  }
  outside(event: MouseEvent) {
    // A detail dialog above the list must leave its search and scroll position intact.
    if (this.optionAction() && event.target instanceof Element && event.target.closest('dialog')) return;
    this.open = false;
  }
  choose(value: string) { this.selected.emit(value); this.close(); }
  close() { this.open = false; this.trigger?.nativeElement.focus(); }
  keydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && this.open) { event.preventDefault(); event.stopPropagation(); this.close(); return; }
    if (!this.open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); this.toggle(); return; }
    if (!this.open) return;
    const buttons = Array.from(this.panel?.querySelectorAll<HTMLButtonElement>('button[data-value]:not(:disabled)') ?? []);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const index = buttons.indexOf(event.target as HTMLButtonElement);
      const next = event.key === 'ArrowDown' ? Math.min(index + 1, buttons.length - 1) : Math.max(index - 1, 0);
      buttons[next]?.focus();
    } else if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') {
      event.preventDefault(); buttons[0]?.click();
    }
  }
}
