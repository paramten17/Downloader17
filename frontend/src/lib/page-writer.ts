import {
  PDFDocument, PDFDict, PDFArray, PDFName, PDFString, PDFHexString, PDFRef, PDFObjectCopier, PDFPage, degrees,
} from '../../vendor/pdf-lib/pdf-lib.mjs';
import type { PDFObject } from '../../vendor/pdf-lib/pdf-lib.mjs';
import { MAX_PAGE_COUNT, MAX_SOURCE_BYTES } from './page-model.ts';
import type { PageReference } from './page-model.ts';

export type PageSource = { id: string; name: string; bytes: Uint8Array; prefix: string; pages: PageReference[] };
const fieldAttributes = ['FT', 'Ff', 'V', 'DV', 'Opt', 'MaxLen', 'Q', 'DA', 'TU', 'TM', 'DS', 'RV'];
const name = (value: string) => PDFName.of(value);

export async function inspectPageSource(id: string, fileName: string, bytes: Uint8Array, prefix: string, strict = true): Promise<PageSource> {
  const pdf = await PDFDocument.load(bytes);
  if (!pdf.getPageCount()) throw new Error('This PDF has no pages.');
  if (strict && pdf.getForm().hasXFA()) throw new Error('XFA forms cannot be safely reorganized. Use a standard PDF or AcroForm copy.');
  const fields = pdf.getForm().getFields(), names = fields.map(field => field.getName());
  if (strict && new Set(names).size !== names.length) throw new Error('This PDF has duplicate field names. Page tools cannot preserve its forms reliably.');
  const pages = pdf.getPages().map((page, index) => ({ id: `${id}:${index}`, sourceId: id, sourceName: fileName, index, rotation: ((page.getRotation().angle % 360) + 360) % 360 }));
  return { id, name: fileName, bytes, prefix, pages };
}

function stripActions(dict: PDFDict) {
  dict.delete(name('Dest')); dict.delete(name('AA')); dict.delete(name('StructParent'));
  const action = dict.lookupMaybe(name('A'), PDFDict);
  if (action?.get(name('S')) === name('URI') && action.has(name('URI'))) {
    dict.set(name('A'), dict.context.obj({ S: 'URI', URI: action.get(name('URI'))! }));
  } else dict.delete(name('A'));
}

type FieldRecord = { fieldName: string; data: PDFDict; widgets: { ref: PDFRef; index: number; onValue?: PDFName }[]; target?: PDFRef };

export async function buildPagePdf(sources: Map<string, PageSource>, pages: PageReference[]): Promise<Uint8Array> {
  if (!pages.length) throw new Error('Keep at least one page in the PDF.');
  if (pages.length > MAX_PAGE_COUNT) throw new Error(`Page tools currently support up to ${MAX_PAGE_COUNT} pages per output.`);
  if (new Set(pages.map(page => page.id)).size !== pages.length) throw new Error('A page is listed more than once.');
  if ([...sources.values()].reduce((sum, source) => sum + source.bytes.length, 0) > MAX_SOURCE_BYTES) throw new Error('The current session exceeds the 100 MB source-file limit.');
  const output = await PDFDocument.create(), form = output.getForm();
  const nodes = new Map<string, { ref: PDFRef; dict: PDFDict; terminal: boolean }>();
  const copiedPages = new Map<string, PDFPage>();
  const fontResources = output.context.obj({});
  form.acroForm.dict.set(name('DR'), output.context.obj({ Font: fontResources }));

  function attachField(path: string[], data: PDFDict): PDFRef {
    let parent: { ref: PDFRef; dict: PDFDict } | undefined;
    for (let index = 0; index < path.length; index++) {
      const key = JSON.stringify(path.slice(0, index + 1)), terminal = index === path.length - 1;
      let node = nodes.get(key);
      if (node && (node.terminal || terminal)) throw new Error('Form names conflict in this page operation.');
      if (!node) {
        const dict = terminal ? data : output.context.obj({ Kids: [] });
        dict.set(name('T'), PDFHexString.fromText(path[index]));
        if (parent) dict.set(name('Parent'), parent.ref);
        const ref = output.context.register(dict); node = { dict, ref, terminal }; nodes.set(key, node);
        if (parent) parent.dict.lookup(name('Kids'), PDFArray).push(ref); else form.acroForm.addField(ref);
      }
      parent = node;
    }
    return parent!.ref;
  }

  let sourceNumber = 0;
  for (const sourceId of new Set(pages.map(page => page.sourceId))) {
    const source = sources.get(sourceId);
    if (!source) throw new Error('An imported PDF is no longer available. Reopen it and try again.');
    const pdf = await PDFDocument.load(source.bytes), sourcePages = pdf.getPages(), sourceForm = pdf.getForm();
    if (sourceForm.hasXFA()) throw new Error('XFA forms are not supported by page tools.');
    const copier = PDFObjectCopier.for(pdf.context, output.context);
    const fontMap = new Map<string, string>();
    const fonts = sourceForm.acroForm.dict.lookupMaybe(name('DR'), PDFDict)?.lookupMaybe(name('Font'), PDFDict);
    for (const [key, value] of fonts?.entries() ?? []) {
      const target = name(`PD${sourceNumber}_${key.decodeText()}`); fontResources.set(target, copier.copy(value)); fontMap.set(key.toString(), target.toString());
    }
    sourceNumber++;
    const rewriteDA = (value: PDFObject | undefined): PDFObject | undefined => {
      if (!(value instanceof PDFString) && !(value instanceof PDFHexString)) return value;
      let text = value.decodeText();
      for (const [from, to] of fontMap) text = text.replace(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\s\\[\\]<>/()%]|$)', 'g'), to);
      return PDFString.of(text);
    };
    const records = new Map<PDFDict, { record: FieldRecord; index: number; onValue?: PDFName }>();
    const fieldRecords: FieldRecord[] = [];
    for (const field of sourceForm.getFields()) {
      const data = pdf.context.obj({});
      for (const key of fieldAttributes) {
        let value = field.acroField.getInheritableAttribute(name(key));
        if (key === 'DA') value = rewriteDA(value ?? sourceForm.acroForm.dict.get(name('DA')));
        if (value) data.set(name(key), value);
      }
      const record: FieldRecord = { fieldName: field.getName(), data, widgets: [] }; fieldRecords.push(record);
      field.acroField.getWidgets().forEach((widget, index) => records.set(widget.dict, { record, index, onValue: widget.getOnValue() }));
    }
    // Detach page/widget back-references before copying. Otherwise importing one
    // page can pull in sibling widgets and pages outside the requested selection.
    const selected = pages.filter(page => page.sourceId === sourceId);
    for (const reference of selected) {
      if (!Number.isInteger(reference.index) || reference.index < 0 || reference.index >= sourcePages.length || reference.id !== source.pages[reference.index].id || ![0, 90, 180, 270].includes(reference.rotation)) throw new Error('A page selection or rotation is invalid.');
      for (const annotationRef of sourcePages[reference.index].node.Annots()?.asArray() ?? []) {
        const dict = pdf.context.lookup(annotationRef);
        if (!(dict instanceof PDFDict)) continue;
        if (dict.get(name('Subtype')) === name('Widget') && !records.has(dict)) throw new Error('This PDF contains an orphaned form widget. Its fields must be repaired before using page tools.');
        dict.delete(name('P')); stripActions(dict);
        if (dict.get(name('Subtype')) === name('Widget')) {
          const ownDA = rewriteDA(dict.get(name('DA')));
          dict.delete(name('Parent'));
          for (const key of [...fieldAttributes, 'T', 'Kids']) dict.delete(name(key));
          if (ownDA) dict.set(name('DA'), ownDA);
        }
      }
    }
    for (const reference of selected) {
      const sourcePage = sourcePages[reference.index];
      const node = copier.copy(sourcePage.node); node.delete(name('AA')); node.delete(name('StructParents'));
      const pageRef = output.context.register(node), targetPage = PDFPage.of(node, pageRef, output);
      targetPage.setRotation(degrees(reference.rotation)); copiedPages.set(reference.id, targetPage);
      const originalAnnotations = sourcePage.node.Annots()?.asArray() ?? [], targetAnnotations = node.Annots();
      for (let index = 0; index < originalAnnotations.length; index++) {
        const original = pdf.context.lookup(originalAnnotations[index]);
        if (!(original instanceof PDFDict)) continue;
        const field = records.get(original);
        const target = targetAnnotations && output.context.lookup(targetAnnotations.get(index));
        if (!(target instanceof PDFDict)) continue;
        target.set(name('P'), pageRef);
        if (field) {
          if (!field.record.target) {
            const data = copier.copy(field.record.data); data.set(name('Kids'), output.context.obj([]));
            field.record.target = attachField([...(source.prefix ? [source.prefix] : []), ...field.record.fieldName.split('.')], data);
          }
          const ref = output.context.getObjectRef(target) ?? output.context.register(target);
          targetAnnotations!.set(index, ref); target.set(name('Parent'), field.record.target);
          field.record.widgets.push({ ref, index: field.index, onValue: field.onValue });
        }
      }
    }
    for (const record of fieldRecords) {
      if (!record.target) continue;
      const data = output.context.lookup(record.target, PDFDict), widgets = record.widgets.sort((a, b) => a.index - b.index);
      data.set(name('Kids'), output.context.obj(widgets.map(widget => widget.ref)));
      if (data.lookupMaybe(name('FT'), PDFName) === name('Btn')) {
        const options = record.data.lookupMaybe(name('Opt'), PDFArray);
        if (options) data.set(name('Opt'), output.context.obj(widgets.map(widget => copier.copy(options.get(widget.index)))));
        const allowed = new Set(widgets.map(widget => widget.onValue?.toString()));
        for (const key of ['V', 'DV']) if (data.get(name(key)) instanceof PDFName && !allowed.has(data.get(name(key))!.toString())) data.set(name(key), name('Off'));
      }
    }
  }
  for (const page of pages) output.addPage(copiedPages.get(page.id)!);
  form.acroForm.dict.set(name('NeedAppearances'), output.context.obj(false));
  return output.save({ updateFieldAppearances: false });
}
