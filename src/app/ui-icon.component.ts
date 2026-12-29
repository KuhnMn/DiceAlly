import { Component, input, ChangeDetectionStrategy } from '@angular/core';

const ICON_PATHS: Record<string, string | undefined> = {
  walk: 'M15 3a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM7 21l3-6M16 21l-2-5-3-3 1-6M7 12l2-4 3-1 4 5h4',
  search: 'm21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  'eye-off': 'm3 3 18 18M10.6 5.1 12 5c6.5 0 10 7 10 7a19 19 0 0 1-3 3.8M6.2 6.2A23 23 0 0 0 2 12s3.5 7 10 7a13 13 0 0 0 5.8-1.8M9.9 9.9a3 3 0 0 0 4.2 4.2',
  filter: 'M4 6h16M7 12h10M10 18h4',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  'list-plus': 'M8 6h13M8 12h7M8 18h5M3 6h.01M3 12h.01M3 18h.01M19 15v6M16 18h6',
  head: 'M8 21v-4a7 7 0 1 1 11-6l2 3h-3v3h-4v4',
  backpack: 'M8 5V3h8v2M7 5h10a3 3 0 0 1 3 3v12H4V8a3 3 0 0 1 3-3ZM8 14h8v6M8 10h8',
  flame: 'M12 2c1 5 7 7 7 13a7 7 0 0 1-14 0c0-3 1-5 4-8 0 4 2 5 3 5 2-3 1-7 0-10Z',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2ZM7 3v6h10V3M7 21v-8h10v8',
  'stat-bonus': 'M2 6h5M4.5 3.5v5M9 4l2-1.5V10M4 21L20 3M11 18h5M13.5 15.5v5M18 16a2.3 2.3 0 1 1 4 1.5L18 22h4.5',
  'edit-sparkles': 'M14 6l4 4L8 20l-5 1 1-5L14 6ZM11 9l4 4M19 1v6M16 4h6M5 4v5M2.5 6.5h5M19 15v5M16.5 17.5h5',
  edit: 'm16 3 5 5-12 12-6 1 1-6ZM14 5l5 5',
  close: 'm6 6 12 12M6 18 18 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  left: 'm12 5-7 7 7 7M5 12h14',
  right: 'm12 5 7 7-7 7M5 12h14',
  up: 'm5 12 7-7 7 7M12 5v14',
  down: 'm5 12 7 7 7-7M12 5v14',
  chevron: 'm9 5 7 7-7 7',
  'chevron-down': 'm5 9 7 7 7-7',
  'open-dialog': 'M14 3h7v7M21 3l-9 9M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
  link: 'M10 13a5 5 0 0 0 7 .5l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-4 4a5 5 0 0 0 7 7l2-2',
  copy: 'M9 9h12v12H9ZM15 5V3H3v12h2',
  box: 'm12 3 9 5v10l-9 5-9-5V8ZM3 8l9 5 9-5M12 13v10M7.5 5.5l9 5',
  stack: 'm12 3 10 5-10 5L2 8ZM2 12l10 5 10-5M2 16l10 5 10-5',
  'layout-list': 'M3 3h18v7H3ZM3 14h18v7H3Z',
  'layout-columns': 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  'layout-three-columns': 'M2 3h5v18H2ZM10 3h5v18h-5ZM18 3h5v18h-5Z',
  file: 'M14 2H4v20h16V8ZM14 2v6h6M8 13h8M8 17h8',
  loader: 'M21 12a9 9 0 1 1-6-8.5',
  rest: 'M4 10V6h12v4M3 17v3M21 17v3M3 17v-7h18v7ZM3 14h18',
  campfire: 'm5 21 14-4M5 17l14 4M12 3c1 4 5 5 5 9a5 5 0 0 1-10 0c0-2 1-4 3-6 0 3 1 4 2 4 1-2 1-4 0-7Z',
  hand: 'M8 13V6a2 2 0 0 1 4 0v6-8a2 2 0 0 1 4 0v8-6a2 2 0 0 1 4 0v9c0 5-3 7-7 7-3 0-5-1-7-4l-3-4a2 2 0 0 1 3-3l2 2',
  moon: 'M21 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10Z',
  sun: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  waves: 'M2 9c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2M2 15c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2M2 21c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2',
  leaf: 'M20 4C8 4 4 8 4 14a6 6 0 0 0 6 6c6 0 10-4 10-16ZM4 20c3-4 6-7 11-10',
  crown: 'M3 7l4 4 5-7 5 7 4-4-2 12H5L3 7ZM5 21h14',
  sparkles: 'm12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5ZM20 2v4M18 4h4',
  info: 'M12 8h.01M12 11v6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  image: 'M3 3h18v18H3ZM3 17l6-6 4 4 3-3 5 5M16 7h.01',
  heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z',
  lock: 'M5 10h14v11H5ZM8 10V6a4 4 0 0 1 8 0v4M12 14v3',
  shield: 'M12 2c2 2 5 3 8 3v6c0 5-3 8-8 11-5-3-8-6-8-11V5c3 0 6-1 8-3Z',
  check: 'm5 12 4 4L19 6',
  'circle-check': 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6',
  'clipboard-check': 'M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 2h6v6H9ZM8 15l3 3 5-6',
  copyright: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM15 8.5a5 5 0 1 0 0 7',
  reset: 'M3 10a9 9 0 1 1 1 7M3 3v7h7',
  tally: 'M5 4v16M10 4v16M15 4v16M20 4v16M2 17l20-10',
  swords: 'M3 3l5 1 13 13-4 4L4 8ZM3 21l4-4M2 16l6 6M21 3l-5 1-5 5M15 13l5-5 1-5M17 17l4 4M16 22l6-6',
  candle: 'M9 10h6v11H9ZM12 2c-4 4-1 7 0 7s4-3 0-7ZM6 21h12',
  wand: 'm3 17 12-12 4 4L7 21ZM12 8l4 4M5 3v4M3 5h4M21 2v4M19 4h4M21 17v4M19 19h4',
  bookmark: 'M6 3h12v18l-6-4-6 4V3Z',
  book: 'M12 5C9 3 5 3 2 4v16c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1ZM12 5v16',
  'linked-spells': 'M12 2l1.5 4.5L18 8l-4.5 1.5L12 14l-1.5-4.5L6 8l4.5-1.5ZM7 12c-1.5-.7-3-1-5-1v8c4 0 7 1 10 3 3-2 6-3 10-3v-8c-2 0-3.5.3-5 1M12 17v5',
};

/** Decorative outline icons inherit the control's color; the control supplies its accessible name. */
@Component({
  selector: 'app-ui-icon',
  host: { 'aria-hidden': 'true' },
  template: `<svg viewBox="0 0 24 24" [attr.fill]="filled() ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">
    @if (name() === 'head') {
      <defs><mask [id]="headMaskId" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <rect width="24" height="24" fill="white" stroke="none" />
        <path [attr.d]="headMark" fill="none" stroke="black" stroke-width="1.4" />
      </mask></defs>
      <path [attr.d]="paths['head']" [attr.mask]="filled() ? 'url(#' + headMaskId + ')' : null" />
      @if (!filled()) { <path [attr.d]="headMark" fill="none" stroke-width="1.4" /> }
    } @else {
      <path [attr.d]="paths[name()] ?? paths['info']" />
    }
  </svg>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [':host { display: inline-flex; width: 1em; height: 1em; flex-shrink: 0; vertical-align: -.15em; } svg { width: 100%; height: 100%; }'],
})
export class UiIconComponent {
  private static nextMaskId = 0;
  readonly headMaskId = 'head-mark-' + UiIconComponent.nextMaskId++;
  readonly headMark = 'M12 5.5v5M9.8 6.75l4.4 2.5M9.8 9.25l4.4-2.5';
  readonly name = input.required<string>();
  readonly filled = input(false);
  readonly paths = ICON_PATHS;
}
