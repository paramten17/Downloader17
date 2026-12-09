import { useRef, useState } from 'react';
import { clamp, fitAnnotation, newAnnotation, radioWidgetValue, betweenPageViews, inverseTransform } from '../lib/editor-model.ts';
import type { Annotation, AnnotationKind, FormField, FormValue, PageGeometry, Point } from '../lib/editor-model.ts';
import { FieldControl, fieldValue } from './FormControls';

export type Widget = { name: string; x: number; y: number; width: number; height: number; option?: string; fontSize?: number };
type Tool = AnnotationKind | 'select' | 'forms';

function AnnotationContent({ item, scale }: { item: Annotation; scale: number }) {
  if (item.kind === 'signature') return <img src={item.image} alt="" draggable={false} />;
  if (item.kind === 'check') return <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M12 52 42 80 92 16" fill="none" stroke={item.color} strokeWidth={2 * scale} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  if (item.kind === 'draw') return <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points={item.points?.map(point => `${point.x * 100},${point.y * 100}`).join(' ')} fill="none" stroke={item.color} strokeWidth={2 * scale} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  if (item.kind === 'highlight') return <span className="highlight-fill" style={{ background: item.color }} />;
  return <span className={`annotation-text ${item.kind === 'note' ? 'annotation-note' : ''}`} style={{ fontSize: item.fontSize * scale, color: item.kind === 'note' ? '#1f2b24' : item.color, background: item.kind === 'note' ? item.color : undefined, padding: (item.kind === 'note' ? 7 : 1) * scale }}>{item.text}</span>;
}

export function AnnotationLayer({ geometry, width, page, annotations, tool, image, imageAspect = 3, selected, fields, values, widgets, disabled,
  onAdd, onSelect, onUpdate, onRemove, onField }: {
  geometry: PageGeometry; width: number; page: number; annotations: Annotation[]; tool: Tool; image?: string; imageAspect?: number; selected: string | null;
  fields: FormField[]; values: Record<string, FormValue>; widgets: Widget[]; disabled: boolean;
  onAdd: (item: Annotation) => void; onSelect: (id: string | null) => void; onUpdate: (id: string, patch: Partial<Annotation>) => void;
  onRemove: (id: string) => void; onField: (field: FormField, value: FormValue) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const drawingPath = useRef<SVGPolylineElement>(null);
  const drawing = useRef<{ pointer: number; points: Point[] } | null>(null);
  const gesture = useRef<{ pointer: number; item: Annotation; start: Point; action: 'move' | 'resize'; result: Annotation } | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const scale = width / geometry.width;
  const height = geometry.height * scale;
  const point = (event: { clientX: number; clientY: number }): Point => {
    const rect = layer.current!.getBoundingClientRect();
    return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) };
  };
  const itemPoint = (event: { clientX: number; clientY: number }, item: Annotation): Point => {
    const current = point(event), [a, b, c, d, e, f] = betweenPageViews(geometry, item.geometry);
    const x = current.x * geometry.width, y = current.y * geometry.height;
    return { x: (a * x + c * y + e) / item.geometry.width, y: (b * x + d * y + f) / item.geometry.height };
  };
  const itemStyle = (item: Annotation) => {
    const [a, b, c, d, e, f] = betweenPageViews(item.geometry, geometry), x = item.x * item.geometry.width, y = item.y * item.geometry.height;
    return { left: `${(a * x + c * y + e) * scale}px`, top: `${(b * x + d * y + f) * scale}px`, width: `${item.width * item.geometry.width * scale}px`, height: `${item.height * item.geometry.height * scale}px`, transform: `matrix(${a},${b},${c},${d},0,0)`, transformOrigin: '0 0' };
  };
  function place(where: Point) {
    if (disabled) return;
    if (tool === 'select' || tool === 'forms') { onSelect(null); return; }
    if (tool === 'draw' || tool === 'signature' && !image) return;
    let item = newAnnotation(tool, page, geometry, where, image);
    if (tool === 'signature') item = fitAnnotation(item, { height: item.width * geometry.width / geometry.height / imageAspect });
    onAdd(item); onSelect(item.id);
  }
  function begin(event: React.PointerEvent, item: Annotation, action: 'move' | 'resize') {
    if (disabled || event.button !== 0 || gesture.current) return;
    event.stopPropagation(); event.preventDefault();
    onSelect(item.id);
    gesture.current = { pointer: event.pointerId, item, result: item, start: itemPoint(event, item), action };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function drag(event: React.PointerEvent) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId) return;
    const now = itemPoint(event, current.item), dx = now.x - current.start.x, dy = now.y - current.start.y;
    const next = fitAnnotation(current.item, current.action === 'move' ? { x: current.item.x + dx, y: current.item.y + dy } : { width: clamp(current.item.width + dx, .015, 1 - current.item.x), height: clamp(current.item.height + dy, .01, 1 - current.item.y) });
    current.result = next;
    const node = event.currentTarget.closest<HTMLElement>('.annotation-item');
    if (node) Object.assign(node.style, itemStyle(next));
  }
  function end(event: React.PointerEvent, cancel = false) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId) return;
    gesture.current = null;
    if (cancel) {
      const node = event.currentTarget.closest<HTMLElement>('.annotation-item');
      if (node) Object.assign(node.style, itemStyle(current.item));
    } else if (current.item.x !== current.result.x || current.item.y !== current.result.y || current.item.width !== current.result.width || current.item.height !== current.result.height) onUpdate(current.item.id, current.result);
  }

  return <div ref={layer} className={`annotation-layer tool-${tool}`} style={{ width, height, pointerEvents: disabled ? 'none' : undefined }} role="region" tabIndex={0} aria-label={`Page ${page} editing surface. Select a tool and click to place it, or press Enter to place it in the center.`}
    onKeyDown={event => { if (event.target === event.currentTarget && event.key === 'Enter') { event.preventDefault(); place({ x: .25, y: .25 }); } }}
    onPointerDown={event => {
      if (event.target !== event.currentTarget || disabled || event.button !== 0) return;
      if (tool === 'draw') {
        drawing.current = { pointer: event.pointerId, points: [point(event)] }; setIsDrawing(true); event.currentTarget.setPointerCapture(event.pointerId);
      } else place(point(event));
    }} onPointerMove={event => {
      if (!drawing.current || drawing.current.pointer !== event.pointerId) return;
      const next = point(event), previous = drawing.current.points.at(-1)!;
      if (Math.hypot((next.x - previous.x) * width, (next.y - previous.y) * height) < 2 || drawing.current.points.length >= 3000) return;
      drawing.current.points.push(next);
      drawingPath.current?.setAttribute('points', drawing.current.points.map(p => `${p.x * width},${p.y * height}`).join(' '));
    }} onPointerUp={event => {
      const stroke = drawing.current;
      if (!stroke || stroke.pointer !== event.pointerId) return;
      drawing.current = null; setIsDrawing(false);
      if (stroke.points.length < 2) return;
      const left = Math.min(...stroke.points.map(p => p.x)), top = Math.min(...stroke.points.map(p => p.y));
      const w = Math.max(.002, Math.max(...stroke.points.map(p => p.x)) - left), h = Math.max(.002, Math.max(...stroke.points.map(p => p.y)) - top);
      const item = fitAnnotation(newAnnotation('draw', page, geometry, { x: left, y: top }), { width: w, height: h });
      item.points = stroke.points.map(p => ({ x: clamp((p.x - item.x) / item.width), y: clamp((p.y - item.y) / item.height) }));
      onAdd(item); onSelect(item.id);
    }} onPointerCancel={() => { drawing.current = null; setIsDrawing(false); }}>
    {widgets.filter(widget => tool === 'forms' || Object.hasOwn(values, widget.name)).map((widget, index) => {
      const field = fields.find(field => field.name === widget.name);
      if (!field || field.kind === 'unsupported') return null;
      const value = fieldValue(field, values);
      const option = radioWidgetValue(field, widget.option);
      return <div key={`${widget.name}-${index}`} className={`form-widget ${tool !== 'forms' ? 'form-widget-preview' : ''}`} style={{ left: `${widget.x * 100}%`, top: `${widget.y * 100}%`, width: `${widget.width * 100}%`, height: `${widget.height * 100}%`, fontSize: Math.max(6, widget.fontSize || 12) * scale }}>
        {field.kind === 'radio' ? <input type="radio" aria-label={`${field.name}: ${option ?? 'unsupported option'}`} checked={value === option} disabled={disabled || tool !== 'forms' || field.readOnly || !option} onChange={() => { if (option) onField(field, option); }} /> : <FieldControl field={field} value={value} disabled={disabled || tool !== 'forms'} onChange={value => onField(field, value)} />}
      </div>;
    })}
    {annotations.map((item, index) => <div key={item.id} className={`annotation-item ${selected === item.id ? 'is-selected' : ''}`} style={itemStyle(item)}>
      <button type="button" className="annotation-content" aria-label={`Select ${item.kind} annotation ${index + 1}`} aria-pressed={selected === item.id} onClick={() => onSelect(item.id)} onPointerDown={event => begin(event, item, 'move')} onPointerMove={drag} onPointerUp={event => end(event)} onPointerCancel={event => end(event, true)} onKeyDown={event => {
        if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); onRemove(item.id); }
        if (event.key === 'Escape') onSelect(null);
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault(); const step = event.shiftKey ? 10 : 1;
          const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0, dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0;
          const [a, b, c, d] = inverseTransform(betweenPageViews(item.geometry, geometry));
          onUpdate(item.id, { x: item.x + (a * dx + c * dy) / item.geometry.width, y: item.y + (b * dx + d * dy) / item.geometry.height });
        }
      }}><AnnotationContent item={item} scale={scale} /></button>
      {selected === item.id && <button className="annotation-resize" aria-label="Resize selected annotation; arrow keys adjust its size" onPointerDown={event => begin(event, item, 'resize')} onPointerMove={drag} onPointerUp={event => end(event)} onPointerCancel={event => end(event, true)} onKeyDown={event => {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) { event.preventDefault(); onUpdate(item.id, { width: clamp(item.width + (event.key === 'ArrowRight' ? .01 : event.key === 'ArrowLeft' ? -.01 : 0), .015, 1 - item.x), height: clamp(item.height + (event.key === 'ArrowDown' ? .01 : event.key === 'ArrowUp' ? -.01 : 0), .01, 1 - item.y) }); }
      }} />}
    </div>)}
    {isDrawing && <svg className="drawing-preview" width={width} height={height} aria-hidden="true"><polyline ref={drawingPath} fill="none" stroke="#243632" strokeWidth={2 * scale} strokeLinecap="round" strokeLinejoin="round" /></svg>}
  </div>;
}
