function sourceParts(publication: string): string[] {
  return publication.split(':').map(part => part.trim()).filter(Boolean);
}

/** Project publication IDs onto individual books for options and saved selections. */
export function individualSourceBooks(publications: readonly string[]): string[] {
  return [...new Set(publications.flatMap(sourceParts))];
}

/** Composite IDs identify records, but every contributing book must be selected. */
export function matchesSourceBooks(publication: string, selection: readonly string[]): boolean {
  if (!selection.length) return true;
  if (!publication.includes(':')) return selection.includes(publication);
  const books = sourceParts(publication);
  return books.length > 0 && books.every(book => selection.includes(book));
}
