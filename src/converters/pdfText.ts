import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerSource from '../vendor/pdf-worker.txt';

let workerUrl: string | null = null;

function ensureWorker(): void {
  if (workerUrl || typeof window === 'undefined' || typeof Blob === 'undefined') return;
  workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
}

interface TextItem {
  str?: unknown;
  transform?: unknown;
  hasEOL?: unknown;
}

function itemText(item: TextItem): string | null {
  return typeof item.str === 'string' ? item.str : null;
}

function itemY(item: TextItem): number | null {
  if (!Array.isArray(item.transform)) return null;
  const y = item.transform[5];
  return typeof y === 'number' ? y : null;
}

export async function pdfToText(bytes: Uint8Array): Promise<string> {
  ensureWorker();
  const loading = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: true });
  let document: Awaited<typeof loading.promise>;
  try {
    document = await loading.promise;
  } catch (error) {
    await loading.destroy();
    throw new Error(`That PDF could not be opened: ${(error as Error).message}`);
  }
  const pages: string[] = [];
  try {
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let line = '';
      let lastY: number | null = null;
      for (const raw of content.items as unknown[]) {
        const item = raw as TextItem;
        const text = itemText(item);
        if (text === null) continue;
        const y = itemY(item);
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) {
          if (line.trim()) lines.push(line.trim());
          line = '';
        }
        line += text;
        if (item.hasEOL === true) {
          if (line.trim()) lines.push(line.trim());
          line = '';
        }
        if (y !== null) lastY = y;
      }
      if (line.trim()) lines.push(line.trim());
      pages.push(lines.join('\n'));
    }
  } finally {
    await loading.destroy();
  }
  return pages.join('\n\n') + '\n';
}
