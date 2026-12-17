/**
 * Pembuat PDF sederhana: satu halaman A4 berisi satu gambar JPEG.
 * Tanpa dependency tambahan, cukup menyusun struktur PDF langsung.
 */

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;

/** Baca lebar/tinggi dari header JPEG (marker SOF0-SOF3, SOF5-SOF7, SOF9-SOF11, SOF13-SOF15). */
export function jpegSize(buffer) {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new Error('Bukan berkas JPEG yang valid.');
  }

  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset++;
      continue;
    }

    const marker = buffer[offset + 1];
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }

    const length = buffer.readUInt16BE(offset + 2);
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      };
    }

    offset += 2 + length;
  }

  throw new Error('Ukuran gambar JPEG tidak terbaca.');
}

/**
 * Bangun PDF A4 berisi gambar JPEG.
 * @param {Buffer} jpeg
 * @returns {Buffer}
 */
export function imageToPdf(jpeg) {
  const { width, height } = jpegSize(jpeg);
  const scale = Math.min(PAGE_WIDTH / width, PAGE_HEIGHT / height);
  const drawWidth = width * scale;
  const drawHeight = height * scale;
  const x = (PAGE_WIDTH - drawWidth) / 2;
  const y = (PAGE_HEIGHT - drawHeight) / 2;

  const content = `q\n${drawWidth.toFixed(2)} 0 0 ${drawHeight.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm\n/Im0 Do\nQ`;

  const chunks = [];
  const offsets = [];
  let position = 0;

  const push = (data) => {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'latin1');
    chunks.push(buf);
    position += buf.length;
  };

  const addObject = (parts) => {
    offsets.push(position);
    for (const part of parts) push(part);
  };

  push('%PDF-1.4\n');

  addObject(['1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n']);

  addObject(['2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n']);

  addObject([
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
      `${PAGE_WIDTH.toFixed(2)} ${PAGE_HEIGHT.toFixed(2)}]` +
      ' /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
  ]);

  addObject([
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    jpeg,
    '\nendstream\nendobj\n',
  ]);

  addObject([`5 0 obj\n<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream\nendobj\n`]);

  const xrefOffset = position;
  const totalObjects = 6;
  let xref = `xref\n0 ${totalObjects}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    xref += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  push(xref);

  return Buffer.concat(chunks);
}
