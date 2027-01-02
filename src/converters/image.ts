import { bytesToBase64 } from '../base64';
import { imageBytesToPdf } from './pdf';

export const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};

export const IMAGE_TARGETS = ['png', 'jpg', 'webp', 'bmp', 'ico', 'svg', 'pdf'];

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
}

async function decode(bytes: Uint8Array, mime: string): Promise<Decoded> {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  if (typeof createImageBitmap === 'function' && mime !== 'image/svg+xml') {
    try {
      const bitmap = await createImageBitmap(blob);
      return { source: bitmap, width: bitmap.width, height: bitmap.height };
    } catch {
      /* Fall through to the element loader, which handles a few more formats. */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('This image could not be decoded.'));
      image.src = url;
    });
    return { source: image, width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function encodeCanvas(canvas: HTMLCanvasElement, mime: string, quality = 0.92): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error(`This image could not be encoded as ${mime}.`))),
      mime,
      quality,
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

function drawToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  scale = 1,
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.body.createEl('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This device could not create a drawing surface.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

function release(source: CanvasImageSource): void {
  if ('close' in source && typeof source.close === 'function') source.close();
}

export function encodeBmp(image: ImageData): Uint8Array {
  const { width, height, data } = image;
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelSize = rowSize * height;
  const out = new Uint8Array(54 + pixelSize);
  const view = new DataView(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4d;
  view.setUint32(2, out.length, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(34, pixelSize, true);
  for (let y = 0; y < height; y += 1) {
    const sourceRow = (height - 1 - y) * width;
    const targetRow = 54 + y * rowSize;
    for (let x = 0; x < width; x += 1) {
      const source = (sourceRow + x) * 4;
      const target = targetRow + x * 3;
      out[target] = data[source + 2];
      out[target + 1] = data[source + 1];
      out[target + 2] = data[source];
    }
  }
  return out;
}

export function wrapIco(pngBytes: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(22 + pngBytes.length);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0, true);
  view.setUint16(2, 1, true);
  view.setUint16(4, 1, true);
  out[6] = size >= 256 ? 0 : size;
  out[7] = size >= 256 ? 0 : size;
  out[8] = 0;
  out[9] = 0;
  view.setUint16(10, 1, true);
  view.setUint16(12, 32, true);
  view.setUint32(14, pngBytes.length, true);
  view.setUint32(18, 22, true);
  out.set(pngBytes, 22);
  return out;
}

function wrapSvg(pngBytes: Uint8Array, width: number, height: number): Uint8Array {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><image width="${width}" height="${height}" xlink:href="data:image/png;base64,${bytesToBase64(pngBytes)}"/></svg>\n`;
  return new TextEncoder().encode(svg);
}

export async function convertImage(bytes: Uint8Array, from: string, to: string, quality = 0.92): Promise<Uint8Array> {
  const mime = IMAGE_MIME[from];
  if (!mime) throw new Error(`Unsupported image type: .${from}`);
  const target = IMAGE_MIME[to];
  const special = to === 'bmp' || to === 'ico' || to === 'svg' || to === 'pdf';
  if (!target && !special) throw new Error(`Unsupported image type: .${to}`);

  if (to === 'pdf' && (from === 'jpg' || from === 'jpeg')) {
    return imageBytesToPdf(bytes, 'jpg');
  }
  if (to === 'pdf' && from === 'png') {
    return imageBytesToPdf(bytes, 'png');
  }

  const { source, width, height } = await decode(bytes, mime);
  if (!width || !height) throw new Error('This image has no pixels to convert.');

  if (to === 'ico') {
    const scale = Math.min(1, 256 / Math.max(width, height));
    const drawn = drawToCanvas(source, width, height, scale);
    release(source);
    try {
      const png = await encodeCanvas(drawn.canvas, 'image/png');
      return wrapIco(png, Math.max(drawn.canvas.width, drawn.canvas.height));
    } finally {
      drawn.canvas.remove();
    }
  }

  const { canvas, context } = drawToCanvas(source, width, height);
  release(source);
  try {
    if (to === 'bmp') {
      return encodeBmp(context.getImageData(0, 0, canvas.width, canvas.height));
    }
    if (to === 'svg') {
      const png = await encodeCanvas(canvas, 'image/png');
      return wrapSvg(png, width, height);
    }
    if (to === 'pdf') {
      const png = await encodeCanvas(canvas, 'image/png');
      return imageBytesToPdf(png, 'png');
    }
    if (target === 'image/jpeg') {
      const flat = document.body.createEl('canvas');
      try {
        flat.width = width;
        flat.height = height;
        const flatContext = flat.getContext('2d');
        if (!flatContext) throw new Error('This device could not create a drawing surface.');
        flatContext.fillStyle = '#ffffff';
        flatContext.fillRect(0, 0, width, height);
        flatContext.drawImage(canvas, 0, 0);
        return await encodeCanvas(flat, 'image/jpeg', quality);
      } finally {
        flat.remove();
      }
    }
    if (!target) throw new Error(`Unsupported image type: .${to}`);
    return await encodeCanvas(canvas, target, quality);
  } finally {
    canvas.remove();
  }
}
