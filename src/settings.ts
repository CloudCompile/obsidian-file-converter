import { App, PluginSettingTab, Setting } from 'obsidian';
import type FileConverterPlugin from './main';

export interface FileConverterSettings {
  outputFolder: string;
}

export const DEFAULT_SETTINGS: FileConverterSettings = {
  outputFolder: '',
};

export class FileConverterSettingTab extends PluginSettingTab {
  plugin: FileConverterPlugin;

  constructor(app: App, plugin: FileConverterPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName('Output folder')
      .setDesc('Vault folder converted files are saved to. Leave empty to save next to the source file.')
      .addText((text) =>
        text
          .setPlaceholder('Converted')
          .setValue(this.plugin.settings.outputFolder)
          .onChange(async (value) => {
            this.plugin.settings.outputFolder = value.trim();
            await this.plugin.saveSettings();
          }),
      );
  }
}
