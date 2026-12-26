import { onTestFinished, vi } from 'vitest';

/** Model a touch phone without hover, a fine pointer or a tablet breakpoint. */
export function usePhoneViewport() {
  const matchMedia = window.matchMedia.bind(window);
  const media = vi.spyOn(window, 'matchMedia').mockImplementation(() => matchMedia('not all'));
  onTestFinished(() => { media.mockRestore(); });
}
