# File Converter

An Obsidian mobile plugin that opens a converter page: pick a vault file or a device file, choose a target format, and save the result to the vault or send it back to the device.

## Install

1. Copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/file-converter/`.
2. Enable **File Converter** under Settings → Community plugins.
3. Tap the ribbon icon (⇄) or run the **Open file converter** command.

## Conversions

| From | To |
| --- | --- |
| Markdown (`.md`, `.markdown`) | HTML page, plain text |
| HTML (`.html`, `.htm`) | Markdown, plain text |
| Plain text (`.txt`, `.text`) | HTML page |
| CSV | JSON, TSV |
| TSV | CSV, JSON |
| JSON | CSV, TSV, YAML |
| PNG, JPG, JPEG, WEBP, GIF, BMP, AVIF, SVG | PNG, JPG, WEBP |
| Any file | Base64 text (`.b64`) |

## Device files

On the Obsidian Android app the plugin uses Capacitor's Filesystem plugin to browse shared storage (tap **Device**), read the chosen file, and export the converted file to the public `Documents` folder. Shared-storage browsing needs Android's "All files access" permission for Obsidian; without it the picker shows an empty folder.

If exporting to `Documents` is refused, the plugin falls back to other available directories and writes to the app's cache as a last resort.

## Settings

- **Output folder** — vault folder where converted files are saved. Empty means next to the source file.

## Development

```bash
bun install
bun run test      # vitest conversion tests
bun run build     # typecheck + production bundle to main.js
```

`preview/` holds a browser mock of the Obsidian API used to exercise the view outside the app; it is not part of the shipped plugin.
