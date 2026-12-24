import { FileConverterView } from '../src/view';
import { TFile } from './obsidian-stub';

const encoder = new TextEncoder();

const seed: Record<string, TFile> = {};
function putFile(path: string, content: string) {
  const file = new TFile(path, encoder.encode(content));
  seed[file.path] = file;
}

putFile('notes/welcome.md', '# Welcome\n\nThis is a **demo** note with `code`.\n\n- one\n- two\n');
putFile('data/people.csv', 'name,age\nAda,36\nGrace,45\n');
putFile('data/config.json', '{\n  "title": "Demo",\n  "tags": ["a", "b"]\n}\n');
putFile('Inbox/report.txt', 'Quarterly report\n\nAll good.\n');

const vault = {
  getFiles: () => Object.values(seed),
  getAbstractFileByPath: (path: string) => seed[path] ?? null,
  readBinary: async (file: TFile) => file.bytes.slice().buffer,
  createBinary: async (path: string, data: ArrayBuffer) => {
    const file = new TFile(path, new Uint8Array(data));
    seed[file.path] = file;
    ((window as unknown as { __saved?: unknown[] }).__saved ??= []).push({ path, size: file.bytes.length });
    return file;
  },
  createFolder: async (path: string) => {
    return { path };
  },
};

const app = { vault };

const deviceFiles: Record<string, { name: string; type: string; size?: number }[]> = {
  '': [
    { name: 'DCIM', type: 'directory' },
    { name: 'Download', type: 'directory' },
    { name: 'readme.txt', type: 'file', size: 64 },
  ],
  Download: [
    { name: 'hello.txt', type: 'file', size: 24 },
    { name: 'nested', type: 'directory' },
  ],
  'Download/nested': [],
};

const fsMock = {
  checkPermissions: async () => ({ publicStorage: 'granted' }),
  requestPermissions: async () => ({ publicStorage: 'granted' }),
  readdir: async ({ path }: { path: string }) => ({ files: deviceFiles[path] ?? [] }),
  readFile: async ({ path }: { path: string }) => ({ data: btoa(`Device file: ${path}`) }),
  writeFile: async ({ path, data }: { path: string; data: string }) => {
    ((window as unknown as { __exports?: unknown[] }).__exports ??= []).push({ path, size: atob(data).length });
    return { uri: `file:///storage/emulated/0/Documents/${path}` };
  },
  stat: async ({ path }: { path: string }) => {
    const existing = ((window as unknown as { __exports?: { path: string }[] }).__exports ?? []).find((entry) => entry.path.endsWith(path));
    if (existing) return { size: 1 };
    throw new Error('not found');
  },
  readdirOriginal: undefined,
};

(window as unknown as { Capacitor: unknown }).Capacitor = {
  getPlatform: () => 'android',
  Plugins: { Filesystem: fsMock },
};

const view = new FileConverterView({ app } as never, { settings: { outputFolder: '' } } as never);
const root = document.getElementById('root')!;
root.appendChild(view.contentEl);
void view.onOpen();

(window as unknown as { __view: unknown }).__view = view;
