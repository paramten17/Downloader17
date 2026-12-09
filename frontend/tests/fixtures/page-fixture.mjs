import { PDFDocument, rgb } from '../../vendor/pdf-lib/pdf-lib.mjs';
import { inspectPageSource } from '../../src/lib/page-writer.ts';

export async function pageFixture(label = 'Original', id = 'original', prefix = '') {
  const pdf = await PDFDocument.create();
  const pages = [pdf.addPage([600, 800]), pdf.addPage([500, 700]), pdf.addPage([700, 500])];
  pages[1].setCropBox(20, 30, 450, 620);
  pages.forEach((page, index) => { page.drawRectangle({ x: 10, y: 10, width: 30, height: 30, color: rgb(index === 0 ? 1 : 0, index === 1 ? 1 : 0, index === 2 ? 1 : 0) }); page.drawText(`${label} page ${index + 1}`, { x: 60, y: 50, size: 14 }); });
  const form = pdf.getForm();
  const text = form.createTextField('person.name'); text.setText(label); text.addToPage(pages[0], { x: 60, y: 600, width: 200, height: 30 }); text.addToPage(pages[2], { x: 60, y: 400, width: 200, height: 30 });
  const checkbox = form.createCheckBox('approved'); checkbox.check(); checkbox.addToPage(pages[1], { x: 60, y: 500, width: 20, height: 20 });
  const radio = form.createRadioGroup('contact'); radio.addOptionToPage('Email', pages[0], { x: 60, y: 540, width: 20, height: 20 }); radio.addOptionToPage('Post', pages[2], { x: 60, y: 340, width: 20, height: 20 }); radio.select('Post');
  const dropdown = form.createDropdown('region'); dropdown.addOptions(['North', 'South']); dropdown.select('South'); dropdown.addToPage(pages[2], { x: 60, y: 300, width: 160, height: 25 }); dropdown.enableReadOnly();
  const link = pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 100, 100, 120], P: pages[0].ref, A: { S: 'GoTo', D: [pages[2].ref, 'Fit'] } });
  pages[0].node.addAnnot(pdf.context.register(link));
  return inspectPageSource(id, `${label}.pdf`, await pdf.save(), prefix);
}

