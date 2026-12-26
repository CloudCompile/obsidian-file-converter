import mammoth from 'mammoth';

function inputFor(bytes: Uint8Array): { arrayBuffer: ArrayBuffer } {
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return { arrayBuffer, buffer: bytes } as unknown as { arrayBuffer: ArrayBuffer };
}

export async function docxToHtml(bytes: Uint8Array): Promise<string> {
  try {
    const result = await mammoth.convertToHtml(inputFor(bytes));
    return result.value;
  } catch (error) {
    throw new Error(`That Word document could not be read: ${(error as Error).message}`);
  }
}

export async function docxToText(bytes: Uint8Array): Promise<string> {
  try {
    const result = await mammoth.extractRawText(inputFor(bytes));
    return result.value;
  } catch (error) {
    throw new Error(`That Word document could not be read: ${(error as Error).message}`);
  }
}
