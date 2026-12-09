// ZIP32 with stored entries. PDFs already contain compressed streams; storing
// them avoids a second compression pass and an extra runtime dependency.
const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes) value = table[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

export function makeZip(files: { name: string; bytes: Uint8Array }[]): Uint8Array {
  if (!files.length || files.length > 65535) throw new Error('Choose a smaller number of split files.');
  const entries = files.map(file => {
    if (!file.name || /[\\/]/.test(file.name) || file.name === '..') throw new Error('Invalid archive filename.');
    const name = new TextEncoder().encode(file.name);
    if (name.length > 65535) throw new Error('An archive filename is too long.');
    return { ...file, name, crc: crc32(file.bytes), offset: 0 };
  });
  const localSize = entries.reduce((total, file) => total + 30 + file.name.length + file.bytes.length, 0);
  const centralSize = entries.reduce((total, file) => total + 46 + file.name.length, 0);
  if (localSize + centralSize + 22 > 0xffffffff) throw new Error('This split archive is too large for the browser.');
  const output = new Uint8Array(localSize + centralSize + 22), view = new DataView(output.buffer);
  let position = 0;
  for (const file of entries) {
    file.offset = position;
    view.setUint32(position, 0x04034b50, true); view.setUint16(position + 4, 20, true); view.setUint16(position + 6, 0x0800, true);
    view.setUint16(position + 12, 33, true); view.setUint32(position + 14, file.crc, true); view.setUint32(position + 18, file.bytes.length, true); view.setUint32(position + 22, file.bytes.length, true); view.setUint16(position + 26, file.name.length, true);
    output.set(file.name, position + 30); output.set(file.bytes, position + 30 + file.name.length); position += 30 + file.name.length + file.bytes.length;
  }
  for (const file of entries) {
    view.setUint32(position, 0x02014b50, true); view.setUint16(position + 4, 20, true); view.setUint16(position + 6, 20, true); view.setUint16(position + 8, 0x0800, true); view.setUint16(position + 14, 33, true);
    view.setUint32(position + 16, file.crc, true); view.setUint32(position + 20, file.bytes.length, true); view.setUint32(position + 24, file.bytes.length, true); view.setUint16(position + 28, file.name.length, true); view.setUint32(position + 42, file.offset, true);
    output.set(file.name, position + 46); position += 46 + file.name.length;
  }
  view.setUint32(position, 0x06054b50, true); view.setUint16(position + 8, entries.length, true); view.setUint16(position + 10, entries.length, true); view.setUint32(position + 12, centralSize, true); view.setUint32(position + 16, localSize, true);
  return output;
}
