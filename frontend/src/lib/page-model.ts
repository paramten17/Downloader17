import type { EditorSnapshot } from './editor-model.ts';

export type PageReference = { id: string; sourceId: string; sourceName: string; index: number; rotation: number };
export const MAX_PAGE_COUNT = 2000;
export const MAX_SOURCE_BYTES = 100 * 1024 * 1024;

export function samePages(left: PageReference[], right: PageReference[]): boolean {
  return left.length === right.length && left.every((page, index) => page.id === right[index].id && page.sourceId === right[index].sourceId && page.index === right[index].index && page.rotation === right[index].rotation);
}

export function parsePageRange(input: string, count: number): number[] {
  if (!input.trim()) throw new Error('Enter page numbers, such as 1, 3-5.');
  const result: number[] = [], seen = new Set<number>();
  for (const token of input.split(',')) {
    const match = token.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) throw new Error('Use page numbers and ascending ranges, such as 1, 3-5.');
    const first = Number(match[1]), last = Number(match[2] ?? match[1]);
    if (!Number.isSafeInteger(first) || first < 1 || last > count || last < first) throw new Error(`Choose page numbers from 1 to ${count}, using ascending ranges.`);
    for (let page = first; page <= last; page++) {
      if (seen.has(page)) throw new Error(`Page ${page} is listed more than once.`);
      seen.add(page); result.push(page - 1);
    }
  }
  return result;
}

export function movePages(pages: PageReference[], selected: Set<string>, direction: -1 | 1): PageReference[] {
  const next = [...pages];
  const indices = direction === -1 ? Array.from({ length: Math.max(0, next.length - 1) }, (_, i) => i + 1) : Array.from({ length: Math.max(0, next.length - 1) }, (_, i) => next.length - 2 - i);
  for (const index of indices) if (selected.has(next[index].id) && !selected.has(next[index + direction].id)) [next[index], next[index + direction]] = [next[index + direction], next[index]];
  return next;
}

export function remapPageSnapshot(snapshot: EditorSnapshot, previous: PageReference[], next: PageReference[]): EditorSnapshot {
  const positions = new Map(next.map((page, index) => [page.id, index + 1]));
  return { ...snapshot, pages: next, annotations: snapshot.annotations.flatMap(item => {
    const id = previous[item.page - 1]?.id, page = id ? positions.get(id) : undefined;
    return page ? [{ ...item, page }] : [];
  }) };
}

export function splitPages(pages: PageReference[], size: number): PageReference[][] {
  if (!Number.isSafeInteger(size) || size < 1 || size > pages.length) throw new Error(`Choose between 1 and ${pages.length} pages per file.`);
  return Array.from({ length: Math.ceil(pages.length / size) }, (_, index) => pages.slice(index * size, (index + 1) * size));
}

export function retainedSources(snapshots: EditorSnapshot[], base: PageReference[]): string[] {
  return [...new Set([...base.map(page => page.sourceId), ...snapshots.flatMap(snapshot => snapshot.pages?.map(page => page.sourceId) ?? [])])].sort();
}
