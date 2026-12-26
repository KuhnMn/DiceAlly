import { Component, Injectable, inject, input, signal, ChangeDetectionStrategy } from '@angular/core';
import { UiIconComponent } from '../ui-icon.component';

export type SectionPage = 'basic' | 'proficiencies' | 'sources';
type Selection = { all: boolean; exceptions: Set<string> };
const selection = (all = false, keys: string[] = []): Selection => ({ all, exceptions: new Set(keys) });

export function compactList(values: readonly string[], limit = 2) {
  const count = values.length - limit;
  if (!values.length) return 'None';
  return values.slice(0, limit).join(', ') + (count > 0 ? ' +' + count : '');
}

/** Scoped to one Creator session. No presentation state goes into the character. */
export type SourceTab = 'Settings' | 'Resources' | 'Slots';
@Injectable({ providedIn: 'root' })
export class CreatorSections {
  private readonly keys = new WeakMap<object, string>();
  sourceKey(source: { editorId?: string | null }) {
    const key = this.keys.get(source) ?? (source.editorId || crypto.randomUUID());
    this.keys.set(source, key);
    return key;
  }
  readonly sourceTabs = new Map<string, SourceTab>();
  private readonly pages = signal<Record<SectionPage, Selection>>({
    basic: selection(), proficiencies: selection(), sources: selection(),
  });

  reset() {
    this.sourceTabs.clear();
    this.pages.set({ basic: selection(), proficiencies: selection(), sources: selection() });
  }

  isOpen(page: SectionPage, key: string) {
    const state = this.pages()[page];
    return state.all !== state.exceptions.has(key);
  }

  show(page: SectionPage, ...keys: string[]) {
    this.pages.update(pages => ({ ...pages, [page]: selection(false, keys) }));
  }

  setAll(page: SectionPage, all: boolean) {
    this.pages.update(pages => ({ ...pages, [page]: selection(all) }));
  }

  toggle(page: SectionPage, key: string) {
    const current = this.pages()[page];
    if (!this.isOpen(page, key) && window.matchMedia?.('(max-width: 767px)').matches) {
      this.show(page, key);
      return;
    }
    const exceptions = new Set(current.exceptions);
    if (!exceptions.delete(key)) exceptions.add(key);
    this.pages.update(pages => ({ ...pages, [page]: { ...current, exceptions } }));
  }
}

@Component({
  selector: 'section[appCreatorSection]',
  imports: [UiIconComponent],
  host: { class: 'editor-card', '[attr.data-section]': 'appCreatorSection()', '[class.expanded]': 'open()' },
  template: `
    <h2>
      <button type="button" [attr.aria-expanded]="open()" [attr.aria-controls]="id"
        (click)="sections.toggle(area(), appCreatorSection())">
        <app-ui-icon class="symbol" [name]="icon()" />
        <span class="caption">
          <span class="section-title">{{ heading() }}</span>
          @if (scores(); as totals) {
            <span class="value scores">
              @for (total of totals; track $index) { <span>{{ total }}</span> }
            </span>
          } @else if (summary()) { <span class="value">{{ summary() }}</span> }
        </span>
        <app-ui-icon name="chevron" [class.rotate-90]="open()" />
      </button>
    </h2>
    <div [id]="id" [hidden]="!open()" class="section-content"><ng-content /></div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host(.editor-card[area]) {
      display: block; min-width: 0; border: 1px solid var(--md-sys-color-outline-variant);
      background: var(--md-sys-color-surface-container-low); border-radius: .75rem; padding: 0;
    }
    :host([area="basic"]), :host([area="proficiencies"]) { margin-bottom: .5rem; }
    :host(.editor-card.expanded) { border-color: var(--md-sys-color-primary); }
    h2 { margin: 0; }
    button {
      display: flex; width: 100%; gap: .75rem; align-items: center; min-height: 3rem;
      padding: .55rem .75rem; border-radius: .75rem; text-align: left;
      color: var(--md-sys-color-on-surface); cursor: pointer;
    }
    button:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px; }
    button:hover { background: var(--md-sys-color-surface-container); }
    app-ui-icon { flex-shrink: 0; }
    .symbol { font-size: 1.125rem; color: var(--md-sys-color-primary); }
    .caption { flex: 1; min-width: 0; display: grid; gap: .125rem; container-type: inline-size; }
    .section-title { line-height: 1.35; font-size: .9375rem; font-weight: 600; overflow-wrap: anywhere; }
    .value { font-size: .8125rem; line-height: 1.35; font-weight: 400; color: var(--md-sys-color-on-surface-variant); overflow-wrap: anywhere; }
    .scores { display: grid; grid-template-columns: repeat(3, 1fr); gap: .125rem .375rem;
      max-width: 16rem; font-variant-numeric: tabular-nums; }
    @container (min-width: 25rem) {
      .scores { grid-template-columns: repeat(6, 1fr); max-width: 28rem; }
    }
    .section-content { padding: .875rem; border-top: 1px solid var(--md-sys-color-outline-variant); }
    @media (max-width: 600px) { .section-content { padding: .625rem; } }
  `],
})
export class CreatorSectionComponent {
  readonly sections = inject(CreatorSections);
  readonly area = input<SectionPage>('basic');
  readonly appCreatorSection = input.required<string>();
  readonly heading = input.required<string>();
  readonly scores = input<readonly string[]>();
  readonly summary = input<string | number>('');
  readonly icon = input.required<string>();
  readonly id = 'section-' + crypto.randomUUID();
  open() { return this.sections.isOpen(this.area(), this.appCreatorSection()); }
}
