import type { PageReference } from './page-model.ts';

export type Point = { x: number; y: number };
export type PageGeometry = { width: number; height: number; transform: number[] };
export type AnnotationKind = 'text' | 'date' | 'check' | 'signature' | 'highlight' | 'draw' | 'note';
export type Annotation = {
  id: string; page: number; kind: AnnotationKind; x: number; y: number; width: number; height: number;
  geometry: PageGeometry; text: string; color: string; fontSize: number; image?: string; points?: Point[];
};
export type FormValue = string | boolean;
export type FormField = {
  name: string; kind: 'text' | 'checkbox' | 'radio' | 'dropdown' | 'unsupported'; value: FormValue;
  options: string[]; readOnly: boolean; multiline?: boolean; maxLength?: number; password?: boolean; reason?: string;
  radioOptions?: { onValue: string; value: string }[];
};
export type EditorSnapshot = { annotations: Annotation[]; values: Record<string, FormValue>; pages?: PageReference[] };
export type EditorHistory = { past: EditorSnapshot[]; present: EditorSnapshot; future: EditorSnapshot[] };
export const emptySnapshot = (): EditorSnapshot => ({ annotations: [], values: {} });
export const emptyHistory = (): EditorHistory => ({ past: [], present: emptySnapshot(), future: [] });
export type EditorAction = { type: 'commit'; update: (state: EditorSnapshot) => EditorSnapshot } | { type: 'undo' } | { type: 'redo' } | { type: 'rollback'; pages: PageReference[] };

export function editorReducer(history: EditorHistory, action: EditorAction): EditorHistory {
  if (action.type === 'rollback') {
    const previous = history.past.at(-1);
    return previous && history.present.pages === action.pages ? { past: history.past.slice(0, -1), present: previous, future: [] } : history;
  }
  if (action.type === 'undo') {
    const previous = history.past.at(-1);
    return previous ? { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] } : history;
  }
  if (action.type === 'redo') {
    const next = history.future[0];
    return next ? { past: [...history.past, history.present].slice(-50), present: next, future: history.future.slice(1) } : history;
  }
  const next = action.update(history.present);
  return next === history.present ? history : { past: [...history.past, history.present].slice(-50), present: next, future: [] };
}

export const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
export function radioWidgetValue(field: FormField, onValue: string | undefined): string | undefined {
  return field.radioOptions?.find(option => option.onValue === onValue)?.value ?? (onValue && field.options.includes(onValue) ? onValue : undefined);
}
export function fitAnnotation(annotation: Annotation, patch: Partial<Annotation>): Annotation {
  const next = { ...annotation, ...patch };
  next.width = clamp(next.width, .015, 1);
  next.height = clamp(next.height, .01, 1);
  next.x = clamp(next.x, 0, 1 - next.width);
  next.y = clamp(next.y, 0, 1 - next.height);
  return next;
}

export function newAnnotation(kind: AnnotationKind, page: number, geometry: PageGeometry, point: Point, image?: string): Annotation {
  const sizes: Record<AnnotationKind, [number, number]> = { text: [.32, .055], date: [.24, .045], check: [.045, .04], signature: [.3, .12], highlight: [.35, .035], draw: [.1, .1], note: [.32, .14] };
  const [width, height] = sizes[kind];
  const today = new Date();
  const date = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
  return fitAnnotation({ id: crypto.randomUUID(), page, geometry, kind, x: point.x, y: point.y, width, height,
    text: kind === 'date' ? date : kind === 'note' ? 'Your note' : kind === 'text' ? 'Your text' : '',
    color: kind === 'highlight' ? '#ffce45' : kind === 'note' ? '#fff0b3' : '#243632', fontSize: 14, image,
  }, {});
}

export function inverseTransform(matrix: number[]): number[] {
  if (matrix.length !== 6 || matrix.some(value => !Number.isFinite(value))) throw new Error('Invalid PDF page geometry.');
  const [a, b, c, d, e, f] = matrix;
  const determinant = a * d - b * c;
  if (Math.abs(determinant) < 1e-8) throw new Error('This page has an unsupported coordinate transform.');
  return [d / determinant, -b / determinant, -c / determinant, a / determinant, (c * f - d * e) / determinant, (b * e - a * f) / determinant];
}

export function betweenPageViews(from: PageGeometry, to: PageGeometry): number[] {
  const [a, b, c, d, e, f] = to.transform, [g, h, i, j, k, l] = inverseTransform(from.transform);
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
}
