const storageKey = 'diceally.tutorial.opened';
let openedThisSession = false;

export function hasOpenedTutorial(): boolean {
  try {
    return openedThisSession || localStorage.getItem(storageKey) === 'true';
  } catch {
    return openedThisSession;
  }
}

export function markTutorialOpened(): void {
  openedThisSession = true;
  try {
    localStorage.setItem(storageKey, 'true');
  } catch { /* Continue in memory if browser storage is unavailable. */ }
}
