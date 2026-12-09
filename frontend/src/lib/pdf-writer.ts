import {
  PDFDocument, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFSignature, PDFString,
  PDFName, PDFDict, PDFStream, PDFArray, PDFWidgetAnnotation,
  StandardFonts, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix, LineCapStyle,
} from '../../vendor/pdf-lib/pdf-lib.mjs';
import type { PDFPage } from '../../vendor/pdf-lib/pdf-lib.mjs';
import { inverseTransform } from './editor-model.ts';
import type { Annotation, EditorSnapshot, FormField } from './editor-model.ts';

export async function inspectForm(bytes: Uint8Array): Promise<{ fields: FormField[]; warnings: string[] }> {
  const pdf = await PDFDocument.load(bytes);
  const form = pdf.getForm();
  const warnings: string[] = [];
  if (form.hasXFA()) warnings.push('XFA forms are not supported. You can still place text over the page.');
  const names = new Set<string>();
  const fields = form.getFields().map(field => {
    const name = field.getName();
    let result: FormField = { name, kind: 'unsupported', value: '', options: [], readOnly: field.isReadOnly(), reason: 'This field type is not supported for editing.' };
    if (field instanceof PDFTextField) result = { ...result, kind: 'text', value: field.getText() ?? '', multiline: field.isMultiline(), maxLength: field.getMaxLength(), password: field.isPassword(), reason: undefined };
    else if (field instanceof PDFCheckBox) result = { ...result, kind: 'checkbox', value: field.isChecked(), reason: undefined };
    else if (field instanceof PDFRadioGroup) result = { ...result, kind: 'radio', value: field.getSelected() ?? '', options: field.getOptions(), radioOptions: field.acroField.getWidgets().map((widget, index) => ({ onValue: widget.getOnValue()?.decodeText() ?? '', value: field.getOptions()[index] ?? '' })), reason: undefined };
    else if (field instanceof PDFDropdown && !field.isMultiselect()) result = { ...result, kind: 'dropdown', value: field.getSelected()[0] ?? '', options: field.getOptions(), reason: undefined };
    if (names.has(name)) { result.readOnly = true; result.reason = 'Duplicate field names cannot be edited reliably.'; }
    names.add(name);
    return result;
  });
  const counts = new Map<string, number>();
  for (const field of fields) counts.set(field.name, (counts.get(field.name) ?? 0) + 1);
  for (const field of fields) if (counts.get(field.name)! > 1) { field.readOnly = true; field.reason = 'Duplicate field names cannot be edited reliably.'; }
  if (form.getFields().some(field => field instanceof PDFSignature)) warnings.push('This document has signature fields. Exporting edits can invalidate existing digital signatures.');
  return { fields, warnings };
}

function color(hex: string) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Choose a valid annotation color.');
  return rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
}

function validateAnnotation(item: Annotation, pageCount: number) {
  if (!Number.isInteger(item.page) || item.page < 1 || item.page > pageCount) throw new Error('An annotation refers to a missing page.');
  for (const key of ['x', 'y', 'width', 'height'] as const) if (!Number.isFinite(item[key]) || item[key] < 0 || item[key] > 1) throw new Error('An annotation has invalid dimensions.');
  if (item.width === 0 || item.height === 0 || item.x + item.width > 1.00001 || item.y + item.height > 1.00001) throw new Error('An annotation falls outside its page.');
  if (![item.geometry.width, item.geometry.height].every(value => Number.isFinite(value) && value > 0)) throw new Error('Invalid page dimensions.');
  if (!Number.isFinite(item.fontSize) || item.fontSize < 6 || item.fontSize > 72) throw new Error('Choose a font size from 6 to 72.');
  inverseTransform(item.geometry.transform);
}

type Rect = { x: number; y: number; width: number; height: number };

function attachOverlay(pdf: PDFDocument, source: PDFPage, appearance: { ref: import('../../vendor/pdf-lib/pdf-lib.mjs').PDFRef }, hitRects: Rect[]) {
  const crop = source.getCropBox();
  const widgetRects: Rect[] = [];
  for (const ref of source.node.Annots()?.asArray() ?? []) {
    const dict = pdf.context.lookup(ref);
    if (!(dict instanceof PDFDict) || dict.get(PDFName.of('Subtype')) !== PDFName.of('Widget')) continue;
    const widget = PDFWidgetAnnotation.fromDict(dict), rect = widget.getRectangle();
    if (!hitRects.some(hit => hit.x < rect.x + rect.width && hit.x + hit.width > rect.x && hit.y < rect.y + rect.height && hit.y + hit.height > rect.y)) continue;
    const appearances = widget.getAppearances();
    if (!appearances?.normal) throw new Error('An item overlaps a form field without a usable appearance. Move that item away from the field, or fill it using Form fields.');
    widgetRects.push(rect);

    const wrap = (stream: PDFStream) => {
      const bbox = stream.dict.lookup(PDFName.of('BBox'), PDFArray).asArray().map(value => Number(value.toString()));
      const matrixObject = stream.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray);
      const matrix = matrixObject ? matrixObject.asArray().map(value => Number(value.toString())) : [1, 0, 0, 1, 0, 0];
      const corners = [[bbox[0], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[1]], [bbox[2], bbox[3]]].map(([x, y]) => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]]);
      const left = Math.min(...corners.map(p => p[0])), bottom = Math.min(...corners.map(p => p[1]));
      const sx = rect.width / (Math.max(...corners.map(p => p[0])) - left), sy = rect.height / (Math.max(...corners.map(p => p[1])) - bottom);
      if (![left, bottom, sx, sy, rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) || sx <= 0 || sy <= 0) throw new Error('A form appearance has invalid dimensions. Move the overlapping item away from this field.');
      const contents = `q\n${sx} 0 0 ${sy} ${rect.x - sx * left} ${rect.y - sy * bottom} cm\n/Original Do\nQ\nq\n1 0 0 1 ${crop.x} ${crop.y} cm\n/PaperDesk Do\nQ\n`;
      return pdf.context.register(pdf.context.flateStream(contents, { Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height], Resources: { XObject: { Original: pdf.context.register(stream), PaperDesk: appearance.ref } } }));
    };
    const compose = (normal: PDFStream | PDFDict) => {
      if (normal instanceof PDFStream) return wrap(normal);
      const states = pdf.context.obj({});
      for (const [name, reference] of normal.entries()) {
        const stream = pdf.context.lookup(reference);
        if (!(stream instanceof PDFStream)) throw new Error('A form appearance is unsupported. Move overlapping additions away from the field.');
        states.set(name, wrap(stream));
      }
      return states;
    };
    widget.setNormalAppearance(compose(appearances.normal));
    if (appearances.rollover) widget.setRolloverAppearance(compose(appearances.rollover));
    if (appearances.down) widget.setDownAppearance(compose(appearances.down));
  }
  // Some viewers paint widgets after other annotations. Compose the overlapping
  // portion into each widget's appearance, and clip those areas out of the main
  // stamp, so transparent highlights are not painted twice.
  let contents = 'q\n';
  for (const rect of widgetRects) contents += `${crop.x} ${crop.y} ${crop.width} ${crop.height} re\n${rect.x} ${rect.y} ${rect.width} ${rect.height} re\nW*\nn\n`;
  contents += `1 0 0 1 ${crop.x} ${crop.y} cm\n/PaperDesk Do\nQ\n`;
  const main = pdf.context.register(pdf.context.flateStream(contents, { Type: 'XObject', Subtype: 'Form', FormType: 1, BBox: [crop.x, crop.y, crop.x + crop.width, crop.y + crop.height], Matrix: [1, 0, 0, 1, -crop.x, -crop.y], Resources: { XObject: { PaperDesk: appearance.ref } } }));
  const annotation = pdf.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [crop.x, crop.y, crop.x + crop.width, crop.y + crop.height], AP: { N: main }, F: 4, P: source.ref, Contents: PDFString.of('PaperDesk additions') });
  source.node.addAnnot(pdf.context.register(annotation));
}

export async function exportEditedPdf(original: Uint8Array, snapshot: EditorSnapshot): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(original);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const encode = (text: string) => {
    try { font.encodeText(text.replace(/\r?\n/g, '')); }
    catch { throw new Error('Some entered text is not supported by the current Latin font. Use Latin characters or add it as a signature image. Your edits are still in the workspace.'); }
  };
  const form = pdf.getForm();
  for (const [name, value] of Object.entries(snapshot.values)) {
    const matches = form.getFields().filter(field => field.getName() === name);
    if (matches.length !== 1 || matches[0].isReadOnly()) throw new Error('A changed form field is missing, ambiguous, or read-only.');
    const field = matches[0];
    if (field instanceof PDFTextField && typeof value === 'string') {
      encode(value); field.setText(value); field.updateAppearances(font);
    } else if (field instanceof PDFCheckBox && typeof value === 'boolean') {
      value ? field.check() : field.uncheck(); field.updateAppearances();
    } else if (field instanceof PDFRadioGroup && typeof value === 'string') {
      if (value) field.select(value); else field.clear(); field.updateAppearances();
    } else if (field instanceof PDFDropdown && typeof value === 'string' && !field.isMultiselect()) {
      encode(value); if (value) field.select(value); else field.clear(); field.updateAppearances(font);
    } else throw new Error('This form field cannot be edited with the selected value.');
  }

  const sourcePageCount = pdf.getPageCount();
  const overlays = new Map<number, { source: PDFPage; overlay: PDFPage; hitRects: Rect[] }>();
  for (const item of snapshot.annotations) {
    validateAnnotation(item, sourcePageCount);
    let entry = overlays.get(item.page);
    if (!entry) {
      const source = pdf.getPage(item.page - 1);
      const overlay = pdf.addPage([source.getWidth(), source.getHeight()]);
      const media = source.getMediaBox(), crop = source.getCropBox();
      overlay.setMediaBox(media.x, media.y, media.width, media.height);
      overlay.setCropBox(crop.x, crop.y, crop.width, crop.height);
      entry = { source, overlay, hitRects: [] }; overlays.set(item.page, entry);
    }
    const page = entry.overlay;
    const { width: viewWidth, height: viewHeight } = item.geometry;
    const x = item.x * viewWidth, y = item.y * viewHeight, width = item.width * viewWidth, height = item.height * viewHeight;
    const [a, b, c, d, e, f] = inverseTransform(item.geometry.transform);
    const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([px, py]) => [a * px + c * py + e, b * px + d * py + f]);
    const left = Math.min(...corners.map(p => p[0])), bottom = Math.min(...corners.map(p => p[1]));
    entry.hitRects.push({ x: left, y: bottom, width: Math.max(...corners.map(p => p[0])) - left, height: Math.max(...corners.map(p => p[1])) - bottom });
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(a, b, c, d, e, f));
    if (item.kind === 'highlight' || item.kind === 'note') page.drawRectangle({ x, y, width, height, color: color(item.color), opacity: item.kind === 'highlight' ? .3 : 1 });
    if (item.kind === 'check') {
      for (const [start, end] of [[{ x: x + width * .12, y: y + height * .52 }, { x: x + width * .42, y: y + height * .8 }], [{ x: x + width * .42, y: y + height * .8 }, { x: x + width * .92, y: y + height * .16 }]]) page.drawLine({ start, end, thickness: 2, color: color(item.color), lineCap: LineCapStyle.Round });
    }
    if (item.kind === 'draw') {
      const points = item.points ?? [];
      if (points.length > 3000 || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1)) throw new Error('A drawing has invalid points.');
      for (let index = 1; index < points.length; index++) page.drawLine({ start: { x: x + points[index - 1].x * width, y: y + points[index - 1].y * height }, end: { x: x + points[index].x * width, y: y + points[index].y * height }, thickness: 2, color: color(item.color), lineCap: LineCapStyle.Round });
    }
    if (item.kind === 'signature') {
      if (!item.image || !/^data:image\/(png|jpeg);base64,/.test(item.image) || item.image.length > 4_000_000) throw new Error('Use a PNG or JPEG signature image smaller than 2 MB.');
      const image = item.image.startsWith('data:image/png') ? await pdf.embedPng(item.image) : await pdf.embedJpg(item.image);
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, -1, x, y + height));
      page.drawImage(image, { x: 0, y: 0, width, height });
      page.pushOperators(popGraphicsState());
    }
    if (['text', 'date', 'note'].includes(item.kind)) {
      encode(item.text);
      const padding = item.kind === 'note' ? 7 : 1;
      const lineHeight = item.fontSize * 1.2;
      const lines: string[] = [];
      for (const paragraph of item.text.replace(/\r\n?/g, '\n').split('\n')) {
        let line = '';
        for (const character of paragraph) {
          if (font.widthOfTextAtSize(line + character, item.fontSize) > width - padding * 2 && line) { lines.push(line); line = ''; }
          line += character;
        }
        lines.push(line);
      }
      if (lines.length * lineHeight > height - padding * 2 + .01) throw new Error('Some text does not fit its box. Increase the box height or reduce the font size before exporting.');
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, -1, x, y + height));
      page.drawText(lines.join('\n'), { x: padding, y: height - padding - item.fontSize, font, size: item.fontSize, lineHeight, color: item.kind === 'note' ? rgb(.12, .17, .14) : color(item.color) });
      page.pushOperators(popGraphicsState());
    }
    page.pushOperators(popGraphicsState());
  }
  // Standard printable stamp appearances keep additions above existing widgets,
  // while preserving the original interactive field tree and appearance streams.
  for (const { source, overlay, hitRects } of overlays.values()) {
    const crop = source.getCropBox();
    const appearance = await pdf.embedPage(overlay, { left: crop.x, bottom: crop.y, right: crop.x + crop.width, top: crop.y + crop.height });
    await appearance.embed();
    attachOverlay(pdf, source, appearance, hitRects);
  }
  while (pdf.getPageCount() > sourcePageCount) pdf.removePage(sourcePageCount);
  // Preserve interactive form values and untouched appearances. Do not flatten
  // the form or regenerate unrelated fields, which may use other fonts.
  return pdf.save({ updateFieldAppearances: false });
}
