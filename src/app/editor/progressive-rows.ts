import { afterRenderEffect, ElementRef, Signal, signal } from '@angular/core';
import { EDITOR_ROW_BATCH } from './editor-pages';

/** Limit DOM construction, never the underlying search, counts or editing operations. */
export function progressiveRowLimit(moreRows: Signal<ElementRef<HTMLElement> | undefined>, mode: 'frame' | 'scroll' = 'frame') {
  const limit = signal(EDITOR_ROW_BATCH);
  afterRenderEffect(onCleanup => {
    const marker = moreRows();
    if (!marker) return;
    const current = limit();
    // In scroll mode a new observation also checks whether the next batch still fits.
    if (mode === 'scroll' && typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting) && moreRows() === marker && limit() === current) {
          limit.set(current + EDITOR_ROW_BATCH);
        }
      }, { rootMargin: '600px 0px' });
      observer.observe(marker.nativeElement);
      onCleanup(() => observer.disconnect());
      return;
    }
    const frame = requestAnimationFrame(() => limit.set(current + EDITOR_ROW_BATCH));
    onCleanup(() => cancelAnimationFrame(frame));
  });
  return limit;
}
