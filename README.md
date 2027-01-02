# File Converter

An Obsidian mobile plugin that opens a converter page: pick a vault file or a device file, choose a target format, and save the result to the vault or send it back to the device.

## Install

1. Copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/file-converter/`.
2. Enable **File Converter** under Settings → Community plugins.
3. Tap the ribbon icon (⇄) or run the **Open file converter** command.

## Conversions

| From | To |
| --- | --- |
| Markdown (`.md`, `.markdown`) | HTML page, plain text, PDF |
| HTML (`.html`, `.htm`) | Markdown, plain text, PDF, CSV (first table) |
| Plain text (`.txt`, `.text`) | HTML page, Markdown, PDF |
| CSV | JSON, TSV, HTML table |
| TSV | CSV, JSON, HTML table |
| JSON | CSV, TSV, YAML, XML, HTML |
| YAML (`.yaml`, `.yml`) | JSON, CSV, HTML table |
| XML | JSON |
| PNG, JPG, JPEG, WEBP, GIF, BMP, AVIF, SVG | PNG, JPG, WEBP, BMP, ICO, SVG (wrapped PNG), PDF |
| Word (`.docx`) | HTML page, Markdown, plain text, PDF |
| PDF | plain text, HTML page |
| Excel (`.xlsx`, `.xls`) | CSV, TSV, JSON, HTML table |
| CSV, TSV, JSON | Excel workbook (`.xlsx`) |
| RTF | plain text, HTML page |
| ZIP | File listing (`.txt`, `.json`); contents are also listed on the page and can be extracted to the vault |
| SRT | WebVTT, plain text |
| WebVTT | SRT, plain text |
| MP4, M4V, MOV, WEBM, MKV, MP3, M4A, AAC, OGG, OGA, OPUS, FLAC, WAV | MP3, WAV |
| Any file | Base64 text (`.b64`) |

Notes:

- Audio extraction decodes the file with the WebView's own audio decoder (`AudioContext.decodeAudioData`), which reads the audio track out of a video file too. WAV is written directly as 16-bit PCM; MP3 is encoded in JavaScript with lamejs at 192 kbps.
- Images are decoded and re-encoded through a canvas. BMP is a 24-bit uncompressed bitmap; ICO embeds a PNG scaled to at most 256 px; SVG wraps the rasterized PNG; PDF places the image on a page sized to fit.
- Text and document PDFs are laid out with Helvetica at 11 pt, wrapped to the page, and paginated.
- YAML uses a practical subset: indentation-based maps and sequences, quoted and plain scalars, flow JSON arrays/objects, comments, and `|`/`>` blocks.
- Word documents are read with mammoth (text, headings, lists, tables). Excel workbooks are read and written with SheetJS (first sheet only when reading; CSV/JSON become one sheet when writing).
- PDF text extraction reads the page content streams directly with pdf-lib (no pdf.js worker, no dynamic script loading); text in simple Latin/WinAnsi-encoded PDFs comes out in order, while scanned or custom-encoded PDFs may come back empty or garbled.
- ZIP files open a folder tree of the archive. Tapping a file previews it in place without extracting: images render inline, audio and video get a player, and text-like files (txt, md, json, csv, xml, yaml, html, code, srt/vtt, rtf, …) show in a scrollable pane. Each file can be extracted on its own, or all of them at once, into the vault folder chosen in the Save step (subfolders in the archive are kept).
- RTF is stripped to its text (paragraph breaks, hex escapes and `\uN` characters are handled).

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
