import { ItemView, Notice, TFile, normalizePath, type Vault, type WorkspaceLeaf } from 'obsidian';
import { IMAGE_MIME } from './converters/image';
import {
  availableConversions,
  extensionOf,
  runConversion,
  stemOf,
  type Conversion,
} from './converters';
import {
  deviceFilesystem,
  exportToDevice,
  formatBytes,
  listDeviceEntries,
  parentDevicePath,
  readDeviceFile,
  type DeviceEntry,
} from './deviceFiles';
import {
  buildArchiveTree,
  countArchiveFiles,
  listZipEntries,
  readZipEntry,
  type ArchiveEntry,
  type ArchiveTreeNode,
} from './archive';
import type FileConverterPlugin from './main';

export const VIEW_TYPE_FILE_CONVERTER = 'file-converter-view';

type SourceKind = 'vault' | 'device';

interface Source {
  kind: SourceKind;
  path: string;
  name: string;
  size: number;
}

const MAX_VAULT_RESULTS = 100;

interface ArchivePreview {
  path: string;
  kind: 'image' | 'audio' | 'video' | 'text' | 'binary' | 'error';
  loading: boolean;
  url?: string;
  text?: string;
  message?: string;
}

const TEXT_PREVIEW_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'xml', 'yaml', 'yml', 'html', 'htm', 'css', 'js', 'mjs', 'cjs',
  'ts', 'log', 'srt', 'vtt', 'ini', 'toml', 'sh', 'py', 'java', 'c', 'cpp', 'h', 'rs', 'go', 'sql', 'rtf', 'b64',
]);
const AUDIO_PREVIEW_EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac']);
const VIDEO_PREVIEW_EXTENSIONS = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv']);

const PREVIEW_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
};

function previewMime(extension: string): string {
  return PREVIEW_MIME[extension] ?? IMAGE_MIME[extension] ?? 'application/octet-stream';
}

function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]+/g, '_').trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'converted';
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function uniqueVaultPath(vault: Vault, folder: string, filename: string): string {
  const folderPath = folder.replace(/^\/+|\/+$/g, '');
  const join = (name: string) => normalizePath(folderPath ? `${folderPath}/${name}` : name);
  if (!vault.getAbstractFileByPath(join(filename))) return join(filename);
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const extension = dot > 0 ? filename.slice(dot) : '';
  for (let index = 1; index < 1000; index += 1) {
    const candidate = join(`${stem} (${index})${extension}`);
    if (!vault.getAbstractFileByPath(candidate)) return candidate;
  }
  throw new Error('No free file name was found in the output folder.');
}

export class FileConverterView extends ItemView {
  private readonly plugin: FileConverterPlugin;
  private source: Source | null = null;
  private conversion: Conversion | null = null;
  private picker: SourceKind = 'vault';
  private vaultQuery = '';
  private devicePath = '';
  private nameDraft: string | null = null;
  private folderDraft: string | null = null;
  private busy = false;
  private status = '';
  private statusIsError = false;
  private deviceLoading = 0;
  private archiveEntries: ArchiveEntry[] | null = null;
  private archiveError = '';
  private archiveLoading = 0;
  private archiveBusy = false;
  private archiveBytes: Uint8Array | null = null;
  private archiveTree: ArchiveTreeNode[] = [];
  private archiveCollapsed = new Set<string>();
  private archivePreview: ArchivePreview | null = null;
  private archivePreviewRequest = 0;

  constructor(leaf: WorkspaceLeaf, plugin: FileConverterPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_FILE_CONVERTER;
  }

  getDisplayText(): string {
    return 'File Converter';
  }

  getIcon(): string {
    return 'arrow-left-right';
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  private selectSource(source: Source): void {
    this.source = source;
    this.nameDraft = null;
    this.folderDraft = null;
    const options = availableConversions(extensionOf(source.name));
    this.conversion = options[0] ?? null;
    this.status = '';
    this.statusIsError = false;
    this.archiveEntries = null;
    this.archiveTree = [];
    this.archiveBytes = null;
    this.archiveCollapsed = new Set();
    this.closeArchivePreview();
    this.archiveError = '';
    this.render();
    if (extensionOf(source.name) === 'zip') void this.loadArchive(source);
  }

  private async loadArchive(source: Source): Promise<void> {
    const request = ++this.archiveLoading;
    try {
      const bytes = await this.readSource(source);
      const entries = await listZipEntries(bytes);
      if (request !== this.archiveLoading) return;
      this.archiveEntries = entries;
      this.archiveBytes = bytes;
      this.archiveTree = buildArchiveTree(entries);
    } catch (error) {
      if (request !== this.archiveLoading) return;
      this.archiveError = (error as Error).message ?? String(error);
    }
    this.render();
  }

  private defaultOutputFolder(): string {
    if (this.folderDraft !== null) return this.folderDraft;
    if (this.plugin.settings.outputFolder) return this.plugin.settings.outputFolder;
    if (this.source?.kind === 'vault') {
      const index = this.source.path.lastIndexOf('/');
      return index > 0 ? this.source.path.slice(0, index) : '';
    }
    return '';
  }

  private defaultOutputName(): string {
    if (this.nameDraft !== null) return this.nameDraft;
    if (!this.source || !this.conversion) return '';
    return `${stemOf(this.source.name)}.${this.conversion.to}`;
  }

  private render(): void {
    const container = this.contentEl;
    container.empty();
    container.addClass('file-converter-view');

    const header = container.createDiv({ cls: 'fc-header' });
    header.createEl('h2', { text: 'File Converter' });
    header.createEl('p', { cls: 'fc-subtitle', text: 'Pick a file, choose a format, and convert it.' });

    this.renderSourceSection(container);

    if (this.source) {
      this.renderConversionSection(container);
    }

    if (this.source && this.conversion) {
      this.renderOutputSection(container);
    }

    if (this.source && extensionOf(this.source.name) === 'zip') {
      this.renderArchiveSection(container);
    }

    if (this.status) {
      container.createDiv({ cls: `fc-status${this.statusIsError ? ' is-error' : ''}`, text: this.status });
    }
  }

  private renderSourceSection(container: HTMLElement): void {
    const section = container.createDiv({ cls: 'fc-section' });
    section.createDiv({ cls: 'fc-step', text: '1. Choose a file' });

    if (this.source) {
      const card = section.createDiv({ cls: 'fc-source-card' });
      const info = card.createDiv({ cls: 'fc-source-info' });
      info.createDiv({ cls: 'fc-source-name', text: this.source.name });
      const meta = `${this.source.kind === 'vault' ? 'Vault' : 'Device'} · ${formatBytes(this.source.size)}`;
      info.createDiv({ cls: 'fc-source-meta', text: meta });
      const change = card.createEl('button', { cls: 'fc-small', text: 'Change' });
      change.addEventListener('click', () => {
        this.source = null;
        this.conversion = null;
        this.status = '';
        this.render();
      });
      return;
    }

    const tabs = section.createDiv({ cls: 'fc-tabs' });
    const vaultTab = tabs.createEl('button', { text: 'Vault', cls: this.picker === 'vault' ? 'is-active' : '' });
    vaultTab.addEventListener('click', () => {
      this.picker = 'vault';
      this.render();
    });
    const hasDevice = deviceFilesystem() !== null;
    const deviceTab = tabs.createEl('button', {
      text: 'Device',
      cls: this.picker === 'device' ? 'is-active' : '',
    });
    if (!hasDevice) {
      deviceTab.disabled = true;
      deviceTab.setAttribute('title', 'Device files are available in the Obsidian mobile app.');
    }
    deviceTab.addEventListener('click', () => {
      if (!hasDevice) return;
      this.picker = 'device';
      this.render();
    });

    if (this.picker === 'vault') {
      this.renderVaultPicker(section);
    } else {
      this.renderDevicePicker(section);
    }
  }

  private renderVaultPicker(section: HTMLElement): void {
    const input = section.createEl('input', {
      type: 'search',
      cls: 'fc-input',
      placeholder: 'Filter vault files…',
      value: this.vaultQuery,
    });
    const list = section.createDiv({ cls: 'fc-file-list' });
    const draw = () => this.drawVaultList(list);
    input.addEventListener('input', () => {
      this.vaultQuery = input.value;
      draw();
    });
    draw();
  }

  private drawVaultList(list: HTMLElement): void {
    list.empty();
    const query = this.vaultQuery.trim().toLowerCase();
    const files = this.app.vault
      .getFiles()
      .filter((file) => !query || file.path.toLowerCase().includes(query))
      .sort((left, right) => left.path.localeCompare(right.path, undefined, { sensitivity: 'base' }));

    if (!files.length) {
      list.createDiv({ cls: 'fc-empty', text: 'No vault files match.' });
      return;
    }

    for (const file of files.slice(0, MAX_VAULT_RESULTS)) {
      const row = list.createEl('button', { cls: 'fc-file-row' });
      row.createSpan({ cls: 'fc-file-name', text: file.name });
      const folder = file.parent?.path;
      row.createSpan({ cls: 'fc-file-path', text: folder && folder !== '/' ? folder : '' });
      row.addEventListener('click', () => {
        this.selectSource({ kind: 'vault', path: file.path, name: file.name, size: file.stat.size });
      });
    }
    if (files.length > MAX_VAULT_RESULTS) {
      list.createDiv({ cls: 'fc-empty', text: `Showing ${MAX_VAULT_RESULTS} of ${files.length} files — type to narrow the list.` });
    }
  }

  private renderDevicePicker(section: HTMLElement): void {
    const api = deviceFilesystem();
    if (!api) return;

    const nav = section.createDiv({ cls: 'fc-device-nav' });
    const up = nav.createEl('button', { cls: 'fc-small', text: 'Up' });
    up.disabled = this.devicePath === '';
    up.addEventListener('click', () => {
      this.devicePath = parentDevicePath(this.devicePath);
      this.render();
    });
    nav.createSpan({ cls: 'fc-device-path', text: this.devicePath ? `/${this.devicePath}` : '/Storage' });

    const list = section.createDiv({ cls: 'fc-file-list' });
    list.createDiv({ cls: 'fc-empty', text: 'Loading…' });

    const request = ++this.deviceLoading;
    listDeviceEntries(api, this.devicePath)
      .then((entries) => {
        if (request !== this.deviceLoading || !list.isConnected) return;
        list.empty();
        if (!entries.length) {
          list.createDiv({
            cls: 'fc-empty',
            text: 'This folder is empty or Obsidian does not have "All files access" on this device.',
          });
          return;
        }
        for (const entry of entries) this.drawDeviceEntry(list, entry);
      })
      .catch((error: unknown) => {
        if (request !== this.deviceLoading || !list.isConnected) return;
        list.empty();
        list.createDiv({
          cls: 'fc-empty',
          text: `Could not read this folder: ${(error as Error).message ?? String(error)}`,
        });
      });
  }

  private drawDeviceEntry(list: HTMLElement, entry: DeviceEntry): void {
    const row = list.createEl('button', { cls: 'fc-file-row' });
    row.createSpan({ cls: 'fc-file-name', text: entry.kind === 'directory' ? `${entry.name}/` : entry.name });
    row.createSpan({ cls: 'fc-file-path', text: entry.kind === 'file' ? formatBytes(entry.size) : '' });
    row.addEventListener('click', () => {
      if (entry.kind === 'directory') {
        this.devicePath = entry.path;
        this.render();
      } else {
        this.selectSource({ kind: 'device', path: entry.path, name: entry.name, size: entry.size });
      }
    });
  }

  private renderConversionSection(container: HTMLElement): void {
    const section = container.createDiv({ cls: 'fc-section' });
    section.createDiv({ cls: 'fc-step', text: '2. Convert to' });
    const options = availableConversions(extensionOf(this.source?.name ?? ''));
    if (!options.length) {
      section.createDiv({ cls: 'fc-empty', text: `No conversions are available for .${extensionOf(this.source?.name ?? '')} files yet.` });
      return;
    }
    const chips = section.createDiv({ cls: 'fc-chips' });
    for (const option of options) {
      const chip = chips.createEl('button', {
        cls: `fc-chip${this.conversion === option ? ' is-active' : ''}`,
        text: option.to.toUpperCase(),
        title: option.label,
      });
      chip.addEventListener('click', () => {
        this.conversion = option;
        this.nameDraft = null;
        this.status = '';
        this.render();
      });
    }
    if (this.conversion) {
      section.createDiv({ cls: 'fc-hint', text: this.conversion.label });
    }
  }

  private renderOutputSection(container: HTMLElement): void {
    const section = container.createDiv({ cls: 'fc-section' });
    section.createDiv({ cls: 'fc-step', text: '3. Save' });

    const nameField = section.createDiv({ cls: 'fc-field' });
    nameField.createEl('label', { text: 'File name' });
    const nameInput = nameField.createEl('input', { cls: 'fc-input', type: 'text', value: this.defaultOutputName() });
    nameInput.addEventListener('input', () => {
      this.nameDraft = nameInput.value;
    });

    const folderField = section.createDiv({ cls: 'fc-field' });
    folderField.createEl('label', { text: 'Vault folder' });
    const folderInput = folderField.createEl('input', {
      cls: 'fc-input',
      type: 'text',
      placeholder: 'Same folder as the source',
      value: this.defaultOutputFolder(),
    });
    folderInput.addEventListener('input', () => {
      this.folderDraft = folderInput.value;
    });

    const actions = section.createDiv({ cls: 'fc-actions' });
    const vaultButton = actions.createEl('button', {
      cls: 'mod-cta fc-action',
      text: this.busy ? 'Converting…' : 'Convert and save to vault',
    });
    vaultButton.disabled = this.busy;
    vaultButton.addEventListener('click', () => {
      void this.convert('vault');
    });

    if (deviceFilesystem()) {
      const deviceButton = actions.createEl('button', {
        cls: 'fc-action',
        text: this.busy ? 'Converting…' : 'Convert and send to device',
      });
      deviceButton.disabled = this.busy;
      deviceButton.addEventListener('click', () => {
        void this.convert('device');
      });
    }
  }

  private renderArchiveSection(container: HTMLElement): void {
    const section = container.createDiv({ cls: 'fc-section' });
    section.createDiv({ cls: 'fc-step', text: 'Archive contents' });

    if (this.archiveError) {
      section.createDiv({ cls: 'fc-empty', text: this.archiveError });
      return;
    }
    if (this.archiveEntries === null) {
      section.createDiv({ cls: 'fc-empty', text: 'Reading archive…' });
      return;
    }

    const files = this.archiveEntries.filter((entry) => !entry.isDirectory);
    if (!files.length) {
      section.createDiv({ cls: 'fc-empty', text: 'This archive has no files.' });
      return;
    }

    this.renderArchivePreview(section);

    const tree = section.createDiv({ cls: 'fc-tree' });
    this.renderArchiveTree(tree, this.archiveTree);
    section.createDiv({ cls: 'fc-hint', text: 'Tap a file to preview it without extracting.' });

    const actions = section.createDiv({ cls: 'fc-actions' });
    const all = actions.createEl('button', {
      cls: 'mod-cta fc-action',
      text: this.archiveBusy ? 'Extracting…' : 'Extract all to vault',
    });
    all.disabled = this.archiveBusy;
    all.addEventListener('click', () => {
      void this.extractAll();
    });
    section.createDiv({ cls: 'fc-hint', text: `Destination: ${this.defaultOutputFolder() || 'same folder as the archive'}` });
  }

  private renderArchiveTree(parent: HTMLElement, nodes: ArchiveTreeNode[]): void {
    for (const node of nodes) {
      if (node.kind === 'folder') {
        const details = parent.createEl('details', { cls: 'fc-tree-folder' });
        details.open = !this.archiveCollapsed.has(node.path);
        details.addEventListener('toggle', () => {
          if (details.open) this.archiveCollapsed.delete(node.path);
          else this.archiveCollapsed.add(node.path);
        });
        const summary = details.createEl('summary', { cls: 'fc-tree-summary' });
        summary.createSpan({ cls: 'fc-tree-name', text: node.name });
        summary.createSpan({ cls: 'fc-tree-count', text: `${countArchiveFiles(node.children)}` });
        const children = details.createDiv({ cls: 'fc-tree-children' });
        this.renderArchiveTree(children, node.children);
        continue;
      }
      const active = this.archivePreview?.path === node.path;
      const row = parent.createDiv({ cls: `fc-tree-file${active ? ' is-active' : ''}` });
      const open = row.createEl('button', { cls: 'fc-tree-open' });
      open.createSpan({ cls: 'fc-file-name', text: node.name });
      open.createSpan({ cls: 'fc-tree-size', text: formatBytes(node.size) });
      open.addEventListener('click', () => {
        void this.previewArchiveEntry(node);
      });
      const extract = row.createEl('button', { cls: 'fc-small', text: 'Extract' });
      extract.disabled = this.archiveBusy;
      extract.addEventListener('click', () => {
        void this.extractEntry(node);
      });
    }
  }

  private renderArchivePreview(section: HTMLElement): void {
    const preview = this.archivePreview;
    if (!preview) return;
    const panel = section.createDiv({ cls: 'fc-preview' });
    const head = panel.createDiv({ cls: 'fc-preview-head' });
    head.createSpan({ cls: 'fc-preview-path', text: preview.path });
    const close = head.createEl('button', { cls: 'fc-small', text: 'Close' });
    close.addEventListener('click', () => {
      this.closeArchivePreview();
      this.render();
    });
    if (preview.loading) {
      panel.createDiv({ cls: 'fc-empty', text: 'Loading preview…' });
      return;
    }
    if (preview.kind === 'error' || preview.kind === 'binary') {
      panel.createDiv({ cls: 'fc-empty', text: preview.message ?? '' });
      return;
    }
    if (preview.kind === 'image' && preview.url) {
      const image = panel.createEl('img', { cls: 'fc-preview-image' });
      image.src = preview.url;
      image.alt = preview.path;
    } else if (preview.kind === 'audio' && preview.url) {
      const audio = panel.createEl('audio', { cls: 'fc-preview-audio' });
      audio.controls = true;
      audio.src = preview.url;
    } else if (preview.kind === 'video' && preview.url) {
      const video = panel.createEl('video', { cls: 'fc-preview-video' });
      video.controls = true;
      video.src = preview.url;
    } else if (preview.kind === 'text') {
      panel.createEl('pre', { cls: 'fc-preview-text', text: preview.text ?? '' });
      if (preview.message) panel.createDiv({ cls: 'fc-hint', text: preview.message });
    }
  }

  private closeArchivePreview(): void {
    if (this.archivePreview?.url) URL.revokeObjectURL(this.archivePreview.url);
    this.archivePreview = null;
  }

  private async previewArchiveEntry(entry: ArchiveTreeNode): Promise<void> {
    if (!this.source || entry.kind !== 'file') return;
    const request = ++this.archivePreviewRequest;
    this.closeArchivePreview();
    const extension = extensionOf(entry.path);
    let kind: ArchivePreview['kind'] = 'binary';
    if (extension in IMAGE_MIME) kind = 'image';
    else if (TEXT_PREVIEW_EXTENSIONS.has(extension)) kind = 'text';
    else if (AUDIO_PREVIEW_EXTENSIONS.has(extension)) kind = 'audio';
    else if (VIDEO_PREVIEW_EXTENSIONS.has(extension)) kind = 'video';
    this.archivePreview = { path: entry.path, kind, loading: true };
    this.render();

    try {
      if (!this.archiveBytes) this.archiveBytes = await this.readSource(this.source);
      const data = await readZipEntry(this.archiveBytes, entry.path);
      if (request !== this.archivePreviewRequest) return;
      if (kind === 'text') {
        const decoded = new TextDecoder('utf-8').decode(data);
        const limit = 200_000;
        this.archivePreview = {
          path: entry.path,
          kind,
          loading: false,
          text: decoded.length > limit ? `${decoded.slice(0, limit)}\n…` : decoded,
          message: decoded.length > limit ? 'Showing the first 200,000 characters.' : undefined,
        };
      } else if (kind === 'binary') {
        this.archivePreview = {
          path: entry.path,
          kind,
          loading: false,
          message: `No preview for .${extension || 'unknown'} files (${formatBytes(entry.size)}). Use Extract to save it, or pick a conversion above.`,
        };
      } else {
        const blob = new Blob([data as BlobPart], { type: previewMime(extension) });
        this.archivePreview = { path: entry.path, kind, loading: false, url: URL.createObjectURL(blob) };
      }
    } catch (error) {
      if (request !== this.archivePreviewRequest) return;
      this.archivePreview = {
        path: entry.path,
        kind: 'error',
        loading: false,
        message: `Could not preview: ${(error as Error).message ?? String(error)}`,
      };
    }
    this.render();
  }

  private archiveDestination(): string {
    return normalizePath(this.defaultOutputFolder().trim().replace(/^\/+|\/+$/g, ''));
  }

  private async writeArchiveEntry(entry: { path: string }, data: Uint8Array): Promise<string> {
    const base = this.archiveDestination();
    const fullPath = base ? `${base}/${entry.path}` : entry.path;
    const slash = fullPath.lastIndexOf('/');
    const directory = slash > 0 ? fullPath.slice(0, slash) : '';
    if (directory && !this.app.vault.getAbstractFileByPath(directory)) {
      await this.app.vault.createFolder(directory).catch(() => undefined);
    }
    const target = uniqueVaultPath(this.app.vault, '', fullPath);
    await this.app.vault.createBinary(target, toArrayBuffer(data));
    return target;
  }

  private async extractEntry(entry: { path: string }): Promise<void> {
    if (!this.source || this.archiveBusy) return;
    this.archiveBusy = true;
    this.status = `Extracting ${entry.path}…`;
    this.statusIsError = false;
    this.render();
    try {
      if (!this.archiveBytes) this.archiveBytes = await this.readSource(this.source);
      const data = await readZipEntry(this.archiveBytes, entry.path);
      const target = await this.writeArchiveEntry(entry, data);
      this.status = `Extracted to vault: ${target} (${formatBytes(data.length)})`;
      new Notice(`Extracted to ${target}`);
    } catch (error) {
      this.statusIsError = true;
      this.status = `Could not extract: ${(error as Error).message ?? String(error)}`;
    } finally {
      this.archiveBusy = false;
      this.render();
    }
  }

  private async extractAll(): Promise<void> {
    if (!this.source || this.archiveBusy || !this.archiveEntries) return;
    const files = this.archiveEntries.filter((entry) => !entry.isDirectory);
    this.archiveBusy = true;
    this.status = `Extracting ${files.length} files…`;
    this.statusIsError = false;
    this.render();
    let extracted = 0;
    try {
      if (!this.archiveBytes) this.archiveBytes = await this.readSource(this.source);
      for (const entry of files) {
        const data = await readZipEntry(this.archiveBytes, entry.path);
        await this.writeArchiveEntry(entry, data);
        extracted += 1;
      }
      this.status = `Extracted ${extracted} file${extracted === 1 ? '' : 's'} to ${this.defaultOutputFolder() || 'the archive folder'}`;
      new Notice(`Extracted ${extracted} files`);
    } catch (error) {
      this.statusIsError = true;
      this.status = `Extracted ${extracted} of ${files.length} files before an error: ${(error as Error).message ?? String(error)}`;
    } finally {
      this.archiveBusy = false;
      this.render();
    }
  }

  private async readSource(source: Source): Promise<Uint8Array> {
    if (source.kind === 'vault') {
      const file = this.app.vault.getAbstractFileByPath(source.path);
      if (!(file instanceof TFile)) throw new Error(`The vault file ${source.path} could not be found.`);
      return new Uint8Array(await this.app.vault.readBinary(file));
    }
    const api = deviceFilesystem();
    if (!api) throw new Error('Device files are only available in the Obsidian mobile app.');
    return readDeviceFile(api, source.path);
  }

  private async convert(target: 'vault' | 'device'): Promise<void> {
    if (!this.source || !this.conversion || this.busy) return;
    this.busy = true;
    this.status = 'Converting…';
    this.statusIsError = false;
    this.render();

    try {
      const bytes = await this.readSource(this.source);
      const output = await runConversion(this.conversion, bytes);
      const filename = sanitizeFilename(this.defaultOutputName().trim() || `${stemOf(this.source.name)}.${this.conversion.to}`);

      if (target === 'vault') {
        const folder = this.defaultOutputFolder().trim().replace(/^\/+|\/+$/g, '');
        if (folder && !this.app.vault.getAbstractFileByPath(folder)) {
          await this.app.vault.createFolder(folder).catch(() => undefined);
        }
        const path = uniqueVaultPath(this.app.vault, folder, filename);
        await this.app.vault.createBinary(path, toArrayBuffer(output));
        this.status = `Saved to vault: ${path} (${formatBytes(output.length)})`;
        new Notice(`Converted to ${path}`);
      } else {
        const api = deviceFilesystem();
        if (!api) throw new Error('Device files are only available in the Obsidian mobile app.');
        const result = await exportToDevice(api, filename, output);
        this.status = `Sent to device: ${result.directory} → ${result.path} (${formatBytes(output.length)})`;
        new Notice(`Converted to ${result.path}`);
      }
    } catch (error) {
      this.statusIsError = true;
      this.status = `Could not convert: ${(error as Error).message ?? String(error)}`;
      new Notice(`File Converter: ${(error as Error).message ?? String(error)}`);
    } finally {
      this.busy = false;
      this.render();
    }
  }
}
