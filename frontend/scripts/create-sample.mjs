import { writeFile } from 'node:fs/promises';

// An original, dependency-free fixture. All PDF strings below are ASCII.
const pages = [
  `0.98 0.98 0.96 rg 0 0 612 792 re f
0.05 0.43 0.38 rg 48 724 28 28 re f
BT /F2 13 Tf 1 1 1 rg 54 733 Td (P.) Tj ET
BT /F2 13 Tf 0.12 0.18 0.16 rg 88 734 Td (PaperDesk) Tj ET
0.05 0.43 0.38 RG 48 694 m 564 694 l S
BT /F1 10 Tf 0.35 0.43 0.39 rg 48 655 Td (YOUR LOCAL DOCUMENT WORKSPACE) Tj ET
BT /F2 36 Tf 0.12 0.18 0.16 rg 48 598 Td (A little room) Tj 0 -44 Td (to think.) Tj ET
BT /F1 13 Tf 0.35 0.43 0.39 rg 48 486 Td (Meet your new space for everyday paperwork.) Tj 0 -22 Td (This sample has two pages. Take a look around.) Tj ET
0.89 0.93 0.89 rg 48 236 516 181 re f
BT /F2 15 Tf 0.05 0.43 0.38 rg 68 382 Td (Make yourself at home.) Tj ET
BT /F1 12 Tf 0.23 0.31 0.27 rg 68 349 Td (01   Explore the pages using the thumbnails.) Tj 0 -28 Td (02   Change the zoom to get a closer look.) Tj 0 -28 Td (03   Download the original PDF to your device.) Tj ET
BT /F1 10 Tf 0.35 0.43 0.39 rg 48 182 Td (Form filling, signatures, and page tools are coming next.) Tj ET
0.80 0.85 0.80 RG 48 89 m 564 89 l S
BT /F1 9 Tf 0.35 0.43 0.39 rg 48 65 Td (Made for the work in front of you.) Tj ET
BT /F1 9 Tf 0.35 0.43 0.39 rg 510 65 Td (01 / 02) Tj ET`,
  `0.98 0.98 0.96 rg 0 0 612 792 re f
BT /F2 13 Tf 0.05 0.43 0.38 rg 48 734 Td (PaperDesk) Tj ET
0.05 0.43 0.38 RG 48 694 m 564 694 l S
BT /F1 10 Tf 0.35 0.43 0.39 rg 48 655 Td (A SIMPLE START) Tj ET
BT /F2 31 Tf 0.12 0.18 0.16 rg 48 596 Td (Your next clear page.) Tj ET
BT /F1 13 Tf 0.35 0.43 0.39 rg 48 550 Td (A few notes for whatever comes next.) Tj ET
BT /F2 11 Tf 0.23 0.31 0.27 rg 48 482 Td (PROJECT) Tj ET
0.78 0.83 0.79 RG 48 445 m 564 445 l S
BT /F2 11 Tf 0.23 0.31 0.27 rg 48 393 Td (THINGS TO REMEMBER) Tj ET
0.78 0.83 0.79 RG 48 353 m 564 353 l S 48 309 m 564 309 l S 48 265 m 564 265 l S 48 221 m 564 221 l S
BT /F1 10 Tf 0.35 0.43 0.39 rg 48 161 Td (Preview only for now. Writing on this page is coming next.) Tj ET
0.80 0.85 0.80 RG 48 89 m 564 89 l S
BT /F1 9 Tf 0.35 0.43 0.39 rg 48 65 Td (Your files stay on your device.) Tj ET
BT /F1 9 Tf 0.35 0.43 0.39 rg 510 65 Td (02 / 02) Tj ET`,
];
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [5 0 R 7 0 R] /Count 2 >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
];
for (let index = 0; index < pages.length; index++) {
  const stream = pages[index];
  objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + index * 2} 0 R >>`);
  objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
}
let output = '%PDF-1.7\n';
const offsets = [0];
for (let index = 0; index < objects.length; index++) {
  offsets.push(Buffer.byteLength(output));
  output += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
}
const xref = Buffer.byteLength(output);
output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (const offset of offsets.slice(1)) output += `${String(offset).padStart(10, '0')} 00000 n \n`;
output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
await writeFile(new URL('../public/sample.pdf', import.meta.url), output);
console.log('Created the two-page PaperDesk sample PDF.');
