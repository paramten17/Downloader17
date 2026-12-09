export const MAX_FILE_SIZE = 50 * 1024 * 1024;

export async function validatePdf(file: File): Promise<void> {
  if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
    throw new Error('Choose a PDF file. Other document formats are planned for a later release.');
  }
  if (file.size === 0) throw new Error('This file is empty. Choose a PDF with at least one page.');
  if (file.size > MAX_FILE_SIZE) throw new Error('This PDF exceeds the current 50 MB limit. Choose a smaller file.');
  const header = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
  if (!header.includes('%PDF-')) throw new Error('This file does not contain a valid PDF header. Try another PDF.');
}
