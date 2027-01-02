import { ItemView, Notice, TFile, normalizePath, type Vault, type WorkspaceLeaf } from 'obsidian';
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
import { listZipEntries, readZipEntry, type ArchiveEntry } from './archive';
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

    const list = section.createDiv({ cls: 'fc-file-list' });
    for (const entry of files) {
      const row = list.createDiv({ cls: 'fc-archive-row' });
      const info = row.createDiv({ cls: 'fc-archive-info' });
      info.createDiv({ cls: 'fc-file-name', text: entry.path });
      info.createDiv({ cls: 'fc-file-path', text: `${formatBytes(entry.size)}` });
      const extract = row.createEl('button', { cls: 'fc-small', text: 'Extract' });
      extract.disabled = this.archiveBusy;
      extract.addEventListener('click', () => {
        void this.extractEntry(entry);
      });
    }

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

  private archiveDestination(): string {
    return normalizePath(this.defaultOutputFolder().trim().replace(/^\/+|\/+$/g, ''));
  }

  private async writeArchiveEntry(entry: ArchiveEntry, data: Uint8Array): Promise<string> {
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

  private async extractEntry(entry: ArchiveEntry): Promise<void> {
    if (!this.source || this.archiveBusy) return;
    this.archiveBusy = true;
    this.status = `Extracting ${entry.path}…`;
    this.statusIsError = false;
    this.render();
    try {
      const bytes = await this.readSource(this.source);
      const data = await readZipEntry(bytes, entry.path);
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
      const bytes = await this.readSource(this.source);
      for (const entry of files) {
        const data = await readZipEntry(bytes, entry.path);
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
