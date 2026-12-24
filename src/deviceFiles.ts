/**
 * Device file access through Capacitor's Filesystem plugin.
 *
 * Obsidian's mobile vault adapter can only write inside the vault, and Android
 * gives a WebView no chooser of its own. The app ships Capacitor's Filesystem
 * plugin, which lists shared storage (with Android's "All files access") and
 * writes into public folders like Documents. Everything here is optional: on
 * the desktop there is no Capacitor bridge and the view stays vault-only.
 */

import { base64ToBytes, bytesToBase64 } from './base64';

export interface DeviceEntry {
  name: string;
  kind: 'file' | 'directory';
  size: number;
  /** Path relative to shared storage, e.g. `DCIM/Camera/photo.jpg`. */
  path: string;
}

export interface DeviceExport {
  directory: string;
  path: string;
  uri?: string;
}

interface DeviceFileInfo {
  name: string;
  type: string;
  size?: number;
}

export interface FilesystemApi {
  readdir(options: { path: string; directory: string }): Promise<{ files: DeviceFileInfo[] }>;
  readFile(options: { path: string; directory: string }): Promise<{ data: string }>;
  writeFile(options: {
    path: string;
    data: string;
    directory: string;
    recursive?: boolean;
  }): Promise<{ uri?: string }>;
  stat?(options: { path: string; directory: string }): Promise<{ size: number }>;
  checkPermissions?(): Promise<{ publicStorage?: string }>;
  requestPermissions?(): Promise<{ publicStorage?: string }>;
}

interface CapacitorLike {
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
}

function capacitor(): CapacitorLike | null {
  try {
    return (window as unknown as { Capacitor?: CapacitorLike }).Capacitor ?? null;
  } catch {
    return null;
  }
}

export function devicePlatform(): string | null {
  const platform = capacitor()?.getPlatform?.();
  return platform === 'android' || platform === 'ios' ? platform : null;
}

export function deviceFilesystem(): FilesystemApi | null {
  const platform = capacitor();
  if (!platform || platform.getPlatform?.() !== 'android') return null;
  const plugins = platform.Plugins ?? {};
  for (const name of ['Filesystem', 'CapacitorFilesystem']) {
    const plugin = plugins[name] as Partial<FilesystemApi> | undefined;
    if (
      plugin &&
      typeof plugin.readdir === 'function' &&
      typeof plugin.readFile === 'function' &&
      typeof plugin.writeFile === 'function'
    ) {
      return plugin as FilesystemApi;
    }
  }
  return null;
}

/** Capacitor's name for `/storage/emulated/0`. */
export const SHARED_DIRECTORY = 'EXTERNAL_STORAGE';

/**
 * Directories to try, in order. Capacitor resolves `EXTERNAL_STORAGE` only on
 * Android 9 and older; on newer phones the base directories still work.
 */
const READ_DIRECTORIES = [SHARED_DIRECTORY, 'DOCUMENTS', 'EXTERNAL'];

let activeDirectory: string | null = null;
let permissionsChecked = false;

export async function ensureDeviceAccess(api: FilesystemApi): Promise<void> {
  if (permissionsChecked) return;
  permissionsChecked = true;
  try {
    const status = await api.checkPermissions?.();
    if (status?.publicStorage !== 'granted') await api.requestPermissions?.();
  } catch {
    /* The read below reports the real failure. */
  }
}

async function withDeviceDirectory<T>(task: (directory: string) => Promise<T>): Promise<T> {
  const order = activeDirectory
    ? [activeDirectory, ...READ_DIRECTORIES.filter((name) => name !== activeDirectory)]
    : READ_DIRECTORIES;
  let lastError: unknown = new Error('Android did not allow reading this folder.');
  for (const directory of order) {
    try {
      const result = await task(directory);
      activeDirectory = directory;
      return result;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export function joinDevicePath(parent: string, name: string): string {
  return parent ? `${parent}/${name}` : name;
}

export function parentDevicePath(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}

function visibleEntry(name: string): boolean {
  // Dot folders are caches; `Android` is app-private and unreadable here.
  return !name.startsWith('.') && name !== 'Android';
}

export async function listDeviceEntries(api: FilesystemApi, path: string): Promise<DeviceEntry[]> {
  await ensureDeviceAccess(api);
  const result = await withDeviceDirectory((directory) => api.readdir({ path, directory }));
  return result.files
    .filter((file) => visibleEntry(file.name))
    .map((file) => ({
      name: file.name,
      kind: file.type === 'directory' ? ('directory' as const) : ('file' as const),
      size: Number(file.size) || 0,
      path: joinDevicePath(path, file.name),
    }))
    .sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === 'directory' ? -1 : 1;
      return left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
    });
}

export async function readDeviceFile(api: FilesystemApi, path: string): Promise<Uint8Array> {
  const result = await withDeviceDirectory((directory) => api.readFile({ path, directory }));
  return base64ToBytes(result.data);
}

const EXPORT_ATTEMPTS: { directory: string; prefix: string }[] = [
  { directory: 'DOCUMENTS', prefix: '' },
  { directory: SHARED_DIRECTORY, prefix: 'Documents' },
  { directory: 'EXTERNAL', prefix: 'Documents' },
  { directory: 'CACHE', prefix: '' },
];

async function uniqueDevicePath(api: FilesystemApi, directory: string, path: string): Promise<string> {
  if (!api.stat) return path;
  const dot = path.lastIndexOf('.');
  const slash = path.lastIndexOf('/');
  const stemEnd = dot > slash + 1 ? dot : path.length;
  const stem = path.slice(0, stemEnd);
  const extension = path.slice(stemEnd);
  let candidate = path;
  for (let index = 1; index < 100; index += 1) {
    try {
      await api.stat({ path: candidate, directory });
    } catch {
      return candidate;
    }
    candidate = `${stem} (${index})${extension}`;
  }
  return candidate;
}

/** Write a converted file into the device's public Documents folder. */
export async function exportToDevice(api: FilesystemApi, filename: string, bytes: Uint8Array): Promise<DeviceExport> {
  await ensureDeviceAccess(api);
  const data = bytesToBase64(bytes);
  let lastError: unknown = new Error('Could not write the file to this device.');
  for (const attempt of EXPORT_ATTEMPTS) {
    const basePath = attempt.prefix ? `${attempt.prefix}/${filename}` : filename;
    try {
      const path = await uniqueDevicePath(api, attempt.directory, basePath);
      const result = await api.writeFile({ path, data, directory: attempt.directory, recursive: true });
      return { directory: attempt.directory, path, uri: result?.uri };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
