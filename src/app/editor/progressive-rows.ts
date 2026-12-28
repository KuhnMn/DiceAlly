import { afterRenderEffect, Signal, signal } from '@angular/core';
import { EDITOR_ROW_BATCH } from './editor-pages';

/** Limit DOM construction, never the underlying search, counts or editing operations. */
export function progressiveRowLimit(moreRows: Signal<unknown>) {
  const limit = signal(EDITOR_ROW_BATCH);
  afterRenderEffect(onCleanup => {
    if (!moreRows()) return;
    const current = limit();
    const frame = requestAnimationFrame(() => limit.set(current + EDITOR_ROW_BATCH));
    onCleanup(() => cancelAnimationFrame(frame));
  });
  return limit.asReadonly();
}
