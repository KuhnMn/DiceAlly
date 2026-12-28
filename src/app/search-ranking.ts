const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

/** Name relevance only: preserve existing filters and use their ordering for ties. */
export function searchComparator(search: string): (left: string, right: string) => number {
  const query = normalize(search);
  if (!query) return () => 0;
  const terms = query.split(' ');
  const rank = (name: string) => name === query ? 0 : name.includes(query) ? 1
    : terms.every(term => name.includes(term)) ? 2 : 3;
  return (left, right) => {
    const a = normalize(left), b = normalize(right);
    return rank(a) - rank(b) || a.length - b.length;
  };
}

export function compareSearchMatches(left: string, right: string, search: string): number {
  return searchComparator(search)(left, right);
}

export function rankSearchResults<T>(entries: readonly T[], search: string, label: (entry: T) => string): T[] {
  const result = [...entries];
  if (!search.trim()) return result;
  const compare = searchComparator(search);
  return result.sort((a, b) => compare(label(a), label(b)));
}

/** Stable priority within a filtered list. Name relevance breaks ties within each group. */
export function suggestedFirst(a: { suggested?: boolean }, b: { suggested?: boolean }): number {
  return Number(!!b.suggested) - Number(!!a.suggested);
}
