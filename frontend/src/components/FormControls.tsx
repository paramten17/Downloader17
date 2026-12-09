import type { FormField, FormValue } from '../lib/editor-model.ts';

export function fieldValue(field: FormField, values: Record<string, FormValue>): FormValue {
  return Object.hasOwn(values, field.name) ? values[field.name] : field.value;
}

export function FieldControl({ field, value, onChange, disabled = false }: {
  field: FormField; value: FormValue; onChange: (value: FormValue) => void; disabled?: boolean;
}) {
  const common = { 'aria-label': field.name, disabled: disabled || field.readOnly || field.kind === 'unsupported', title: field.reason };
  if (field.kind === 'checkbox') return <input {...common} type="checkbox" checked={Boolean(value)} onChange={event => onChange(event.target.checked)} />;
  if (field.kind === 'radio' || field.kind === 'dropdown') return <select {...common} value={String(value)} onChange={event => onChange(event.target.value)}><option value="">Choose an option</option>{field.options.map(option => <option key={option} value={option}>{option}</option>)}</select>;
  if (field.kind === 'text' && field.multiline) return <textarea {...common} maxLength={field.maxLength} value={String(value)} onChange={event => onChange(event.target.value)} rows={3} />;
  return <input {...common} type={field.password ? 'password' : 'text'} autoComplete="off" maxLength={field.maxLength} value={String(value)} onChange={event => onChange(event.target.value)} />;
}
