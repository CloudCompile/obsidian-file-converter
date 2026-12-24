import { Plugin, WorkspaceLeaf } from 'obsidian';
import { DEFAULT_SETTINGS, FileConverterSettingTab, type FileConverterSettings } from './settings';
import { FileConverterView, VIEW_TYPE_FILE_CONVERTER } from './view';

export default class FileConverterPlugin extends Plugin {
  settings: FileConverterSettings = { ...DEFAULT_SETTINGS };

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(VIEW_TYPE_FILE_CONVERTER, (leaf) => new FileConverterView(leaf, this));

    this.addRibbonIcon('arrow-left-right', 'File converter', () => {
      void this.activateView();
    });

    this.addCommand({
      id: 'open',
      name: 'Open converter page',
      callback: () => {
        void this.activateView();
      },
    });

    this.addSettingTab(new FileConverterSettingTab(this.app, this));
  }

  async activateView(): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE_FILE_CONVERTER);
    if (existing.length) {
      await workspace.revealLeaf(existing[0]);
      return;
    }
    const leaf: WorkspaceLeaf | null = workspace.getLeaf(true);
    if (!leaf) return;
    await leaf.setViewState({ type: VIEW_TYPE_FILE_CONVERTER, active: true });
    await workspace.revealLeaf(leaf);
  }

  async loadSettings(): Promise<void> {
    const data = (await this.loadData()) as Partial<FileConverterSettings> | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data ?? {});
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
