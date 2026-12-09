import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { MAX_FILE_SIZE, validatePdf } from '../src/lib/files.ts';

test('accepts the real two-page sample, including an empty MIME type', async () => {
  const data = await readFile(new URL('../public/sample.pdf', import.meta.url));
  await validatePdf(new File([data], 'sample.PDF'));
});

test('rejects unsupported formats before reading their contents', async () => {
  const file = new File(['private content'], 'notes.docx');
  file.slice = () => { throw new Error('Contents should not be read'); };
  await assert.rejects(validatePdf(file), /Choose a PDF file/);
});

test('rejects a renamed non-PDF even when its MIME type claims to be PDF', async () => {
  await assert.rejects(validatePdf(new File(['not a PDF'], 'renamed.pdf', { type: 'application/pdf' })), /valid PDF header/);
});

test('rejects empty PDFs with an actionable message', async () => {
  await assert.rejects(validatePdf(new File([], 'empty.pdf')), /file is empty/);
});

test('rejects oversized PDFs before allocating a full-file buffer', async () => {
  const file = new File(['%PDF-1.7'], 'large.pdf');
  Object.defineProperty(file, 'size', { value: MAX_FILE_SIZE + 1 });
  file.slice = () => { throw new Error('Contents should not be read'); };
  await assert.rejects(validatePdf(file), /50 MB limit/);
});

test('allows a PDF header after a short leading prefix', async () => {
  await validatePdf(new File(['\n%PDF-1.7\n'], 'document.pdf'));
});
