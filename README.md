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
| MP4, M4V, MOV, WEBM, MKV, MP3, M4A, AAC, OGG, OGA, OPUS, FLAC, WAV | MP3, WAV |
| Any file | Base64 text (`.b64`) |

Audio extraction decodes the file with the WebView's own audio decoder (`AudioContext.decodeAudioData`), which reads the audio track out of a video file too. WAV is written directly as 16-bit PCM; MP3 is encoded in JavaScript with lamejs at 192 kbps.

## Device files

On the Obsidian Android app the plugin uses Capacitor's Filesystem plugin to browse shared storage (tap **Device**), read the chosen file, and export the converted file to the public `Documents` folder. Shared-storage browsing needs Android's "All files access" permission for Obsidian; without it the picker shows an empty folder.

If exporting to `Documents` is refused, the plugin falls back to other available directories and writes to the app's cache as a last resort.

## Limits

Video is not re-encoded, and the audio path decodes the whole track into memory, so a multi-hour video can exhaust memory on a phone. Playable in the Obsidian WebView, not verified: H.265/HEVC audio tracks, DRM files, uncommon containers.

## Settings

- **Output folder** — vault folder where converted files are saved. Empty means next to the source file.

## Development

```bash
bun install
bun run test      # vitest conversion tests
bun run build     # typecheck + production bundle to main.js
```

A local `preview/` folder (ignored by git) holds a browser mock of the Obsidian API used to exercise the view outside the app.
