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

export async function convertImage(bytes: Uint8Array, from: string, to: string, quality = 0.92): Promise<Uint8Array> {
  const mime = IMAGE_MIME[from];
  if (!mime) throw new Error(`Unsupported image type: .${from}`);
  const target = IMAGE_MIME[to];
  if (!target) throw new Error(`Unsupported image type: .${to}`);

  const { source, width, height } = await decode(bytes, mime);
  if (!width || !height) throw new Error('This image has no pixels to convert.');

  const canvas = document.body.createEl('canvas');
  try {
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This device could not create a drawing surface.');
    if (target === 'image/jpeg') {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(source, 0, 0);
    if ('close' in source && typeof source.close === 'function') source.close();

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error(`This image could not be encoded as .${to}.`))),
        target,
        quality,
      );
    });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    canvas.remove();
  }
}
