import { App, PluginSettingTab, type SettingDefinitionItem } from 'obsidian';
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

  getControlValue(key: string): unknown {
    if (key === 'outputFolder') return this.plugin.settings.outputFolder;
    return undefined;
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    if (key === 'outputFolder') {
      this.plugin.settings.outputFolder = typeof value === 'string' ? value.trim() : '';
      await this.plugin.saveSettings();
    }
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: 'Output folder',
        desc: 'Vault folder converted files are saved to. Leave empty to save next to the source file.',
        control: {
          type: 'text',
          key: 'outputFolder',
          placeholder: 'Converted',
          defaultValue: '',
        },
      },
    ];
  }
}
