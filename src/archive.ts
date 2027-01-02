import JSZip from 'jszip';

export interface ArchiveEntry {
  path: string;
  size: number;
  isDirectory: boolean;
}

async function openZip(bytes: Uint8Array): Promise<JSZip> {
  try {
    return await JSZip.loadAsync(bytes);
  } catch {
    throw new Error('That ZIP file could not be read.');
  }
}

interface ZipFileInternals {
  _data?: { uncompressedSize?: number };
}

export async function listZipEntries(bytes: Uint8Array): Promise<ArchiveEntry[]> {
  const zip = await openZip(bytes);
  const entries: ArchiveEntry[] = [];
  zip.forEach((path, file) => {
    const internals = file as unknown as ZipFileInternals;
    entries.push({
      path,
      size: typeof internals._data?.uncompressedSize === 'number' ? internals._data.uncompressedSize : 0,
      isDirectory: file.dir,
    });
  });
  return entries.sort((left, right) => left.path.localeCompare(right.path, undefined, { sensitivity: 'base' }));
}

export async function readZipEntry(bytes: Uint8Array, path: string): Promise<Uint8Array> {
  const zip = await openZip(bytes);
  const file = zip.file(path);
  if (!file) throw new Error(`${path} is not in this archive.`);
  return file.async('uint8array');
}

export async function zipListing(bytes: Uint8Array, format: 'txt' | 'json'): Promise<string> {
  const entries = await listZipEntries(bytes);
  if (format === 'json') {
    return JSON.stringify(entries.filter((entry) => !entry.isDirectory), null, 2) + '\n';
  }
  const lines = entries.map((entry) =>
    entry.isDirectory
      ? `${entry.path}`
      : `${entry.path}  (${entry.size.toLocaleString('en-US')} bytes)`,
  );
  const fileCount = entries.filter((entry) => !entry.isDirectory).length;
  return `${lines.join('\n')}\n\n${fileCount} file${fileCount === 1 ? '' : 's'}\n`;
}
