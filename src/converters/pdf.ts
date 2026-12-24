import { PDFDocument, StandardFonts } from 'pdf-lib';

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 50;

const REPLACEMENTS: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201c': '"',
  '\u201d': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2026': '...',
  '\u2022': '*',
  '\u2192': '->',
  '\u00a0': ' ',
};

function pdfSafe(text: string): string {
  let out = '';
  for (const char of text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ')) {
    const mapped = REPLACEMENTS[char] ?? char;
    for (const piece of mapped) {
      const code = piece.codePointAt(0) ?? 0;
      if (piece === '\n') out += '\n';
      else if (code >= 32 && code <= 255) out += piece;
      else out += '?';
    }
  }
  return out;
}

type Font = Awaited<ReturnType<PDFDocument['embedFont']>>;

function wrapLine(line: string, font: Font, size: number, maxWidth: number): string[] {
  if (!line) return [''];
  const words = line.split(' ');
  const out: string[] = [];
  let current = '';
  const width = (value: string) => font.widthOfTextAtSize(value, size);
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (width(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) out.push(current);
    if (width(word) <= maxWidth) {
      current = word;
      continue;
    }
    let piece = '';
    for (const char of word) {
      if (width(piece + char) > maxWidth && piece) {
        out.push(piece);
        piece = char;
      } else {
        piece += char;
      }
    }
    current = piece;
  }
  if (current) out.push(current);
  return out;
}

export async function textToPdf(text: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontSize = 11;
  const lineHeight = fontSize * 1.45;
  const maxWidth = PAGE_WIDTH - MARGIN * 2;
  const lines = pdfSafe(text)
    .split('\n')
    .flatMap((line) => wrapLine(line, font, fontSize, maxWidth));
  const linesPerPage = Math.floor((PAGE_HEIGHT - MARGIN * 2) / lineHeight);

  for (let start = 0; start < lines.length; start += linesPerPage) {
    const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    let y = PAGE_HEIGHT - MARGIN;
    for (const line of lines.slice(start, start + linesPerPage)) {
      if (line) page.drawText(line, { x: MARGIN, y, size: fontSize, font });
      y -= lineHeight;
    }
  }
  if (!doc.getPageCount()) doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  return doc.save();
}

export async function imageBytesToPdf(bytes: Uint8Array, kind: 'png' | 'jpg'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const image = kind === 'jpg' ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
  const maxWidth = PAGE_WIDTH - MARGIN * 2;
  const maxHeight = PAGE_HEIGHT - MARGIN * 2;
  const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  const page = doc.addPage([width + MARGIN * 2 > PAGE_WIDTH ? PAGE_WIDTH : width + MARGIN * 2, height + MARGIN * 2 > PAGE_HEIGHT ? PAGE_HEIGHT : height + MARGIN * 2]);
  page.drawImage(image, {
    x: (page.getWidth() - width) / 2,
    y: (page.getHeight() - height) / 2,
    width,
    height,
  });
  return doc.save();
}
