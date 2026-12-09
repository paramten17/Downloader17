import type { Annotation, FormField, FormValue } from '../lib/editor-model.ts';
import { FieldControl, fieldValue } from './FormControls';

export function EditorPanel({ fields, values, selected, onField, onUpdate, onRemove, disabled }: {
  fields: FormField[]; values: Record<string, FormValue>; selected: Annotation | undefined;
  onField: (field: FormField, value: FormValue) => void; onUpdate: (id: string, patch: Partial<Annotation>) => void; onRemove: (id: string) => void; disabled: boolean;
}) {
  return <aside className="editor-panel" aria-label="Editing options">
    {selected ? <><h2>Selected {selected.kind}</h2><p className="editor-help">Drag to move, use the corner to resize, or use the controls below. Arrow keys move the selected item. After a page rotation, size and position sliders follow the item's original orientation.</p>
      {['text', 'date', 'note'].includes(selected.kind) && <label>Text<textarea rows={4} maxLength={5000} value={selected.text} disabled={disabled} onChange={event => onUpdate(selected.id, { text: event.target.value })} /></label>}
      {['text', 'date', 'note'].includes(selected.kind) && <label>Font size<select disabled={disabled} value={selected.fontSize} onChange={event => onUpdate(selected.id, { fontSize: Number(event.target.value) })}>{[6, 8, 10, 12, 14, 16, 18, 20, 24, 32, 48, 72].map(value => <option key={value} value={value}>{value} pt</option>)}</select></label>}
      {selected.kind !== 'signature' && <label>{selected.kind === 'note' ? 'Note background' : 'Color'}<input type="color" disabled={disabled} value={selected.color} onChange={event => onUpdate(selected.id, { color: event.target.value })} /></label>}
      {(['x', 'y', 'width', 'height'] as const).map(key => <label key={key}>{({ x: 'Horizontal position', y: 'Vertical position', width: 'Width', height: 'Height' })[key]} <span>{Math.round(selected[key] * 100)}%</span><input type="range" aria-label={`${key} percent`} min={key === 'width' ? 1.5 : key === 'height' ? 1 : 0} max={(key === 'width' ? 1 - selected.x : key === 'height' ? 1 - selected.y : key === 'x' ? 1 - selected.width : 1 - selected.height) * 100} step="0.5" value={selected[key] * 100} disabled={disabled} onChange={event => onUpdate(selected.id, { [key]: Number(event.target.value) / 100 })} /></label>)}
      <button className="button remove-annotation" disabled={disabled} onClick={() => onRemove(selected.id)}>Remove item</button>
    </> : <><h2>Form fields</h2><p className="editor-help">Use these controls or choose Form fields to fill directly on the page. Filled values are included in the edited download.</p>
      {fields.length === 0 && <p className="editor-empty">This PDF has no supported form fields. Use Text or Checkmark to fill an ordinary or scanned page.</p>}
      {fields.map((field, index) => <label className="form-panel-field" key={`${field.name}-${index}`}><span>{field.name}{field.readOnly ? ' (read-only)' : ''}</span><FieldControl field={field} value={fieldValue(field, values)} disabled={disabled} onChange={value => onField(field, value)} />{field.reason && <small>{field.reason}</small>}</label>)}
    </>}
    <p className="editor-help font-note">Text export currently supports Latin characters. Signature images can contain other scripts. Original document text is preserved.</p>
  </aside>;
}
