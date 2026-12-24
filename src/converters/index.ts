import * as text from './text';
import * as data from './data';
import * as image from './image';
import * as audio from './audio';
import { IMAGE_MIME } from './image';

export type ConversionKind = 'text' | 'image' | 'audio';

export interface Conversion {
  from: string[];
  to: string;
  label: string;
  kind: ConversionKind;
  run(bytes: Uint8Array): Promise<Uint8Array>;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

const encode = (value: string) => encoder.encode(value);
const decode = (bytes: Uint8Array) => decoder.decode(bytes);

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : '';
}

export function stemOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

const IMAGE_SOURCES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'svg'];
const IMAGE_TARGETS = ['png', 'jpg', 'webp'];

const core: Conversion[] = [
  {
    from: ['md', 'markdown'],
    to: 'html',
    label: 'Markdown → HTML page',
    kind: 'text',
    run: async (bytes) => encode(text.markdownToHtml(decode(bytes))),
  },
  {
    from: ['md', 'markdown'],
    to: 'txt',
    label: 'Markdown → plain text',
    kind: 'text',
    run: async (bytes) => encode(text.markdownToPlainText(decode(bytes))),
  },
  {
    from: ['html', 'htm'],
    to: 'md',
    label: 'HTML → Markdown',
    kind: 'text',
    run: async (bytes) => encode(text.htmlToMarkdown(decode(bytes))),
  },
  {
    from: ['html', 'htm'],
    to: 'txt',
    label: 'HTML → plain text',
    kind: 'text',
    run: async (bytes) => encode(text.htmlToPlainText(decode(bytes))),
  },
  {
    from: ['txt', 'text'],
    to: 'html',
    label: 'Plain text → HTML page',
    kind: 'text',
    run: async (bytes) => encode(text.plainTextToHtml(decode(bytes))),
  },
  {
    from: ['csv'],
    to: 'json',
    label: 'CSV → JSON',
    kind: 'text',
    run: async (bytes) => encode(data.csvToJson(decode(bytes))),
  },
  {
    from: ['csv'],
    to: 'tsv',
    label: 'CSV → TSV',
    kind: 'text',
    run: async (bytes) => encode(data.csvToTsv(decode(bytes))),
  },
  {
    from: ['tsv'],
    to: 'csv',
    label: 'TSV → CSV',
    kind: 'text',
    run: async (bytes) => encode(data.tsvToCsv(decode(bytes))),
  },
  {
    from: ['tsv'],
    to: 'json',
    label: 'TSV → JSON',
    kind: 'text',
    run: async (bytes) => encode(data.csvToJson(decode(bytes))),
  },
  {
    from: ['json'],
    to: 'csv',
    label: 'JSON → CSV',
    kind: 'text',
    run: async (bytes) => encode(data.jsonToCsv(decode(bytes))),
  },
  {
    from: ['json'],
    to: 'tsv',
    label: 'JSON → TSV',
    kind: 'text',
    run: async (bytes) => encode(data.jsonToTsv(decode(bytes))),
  },
  {
    from: ['json'],
    to: 'yaml',
    label: 'JSON → YAML',
    kind: 'text',
    run: async (bytes) => encode(data.jsonToYaml(decode(bytes))),
  },
  {
    from: ['*'],
    to: 'b64',
    label: 'Any file → Base64 text',
    kind: 'text',
    run: async (bytes) => encode(base64Wrap(bytes)),
  },
];

function base64Wrap(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = index + 1 < bytes.length ? bytes[index + 1] : 0;
    const c = index + 2 < bytes.length ? bytes[index + 2] : 0;
    out += alphabet[a >> 2];
    out += alphabet[((a & 3) << 4) | (b >> 4)];
    out += index + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : '=';
    out += index + 2 < bytes.length ? alphabet[c & 63] : '=';
  }
  return out.replace(/(.{76})/g, '$1\n') + '\n';
}

const images: Conversion[] = [];
for (const from of IMAGE_SOURCES) {
  for (const to of IMAGE_TARGETS) {
    if (from === to || (from === 'jpeg' && to === 'jpg')) continue;
    images.push({
      from: [from],
      to,
      label: `${from.toUpperCase()} → ${to.toUpperCase()}`,
      kind: 'image',
      run: (bytes) => image.convertImage(bytes, from, to),
    });
  }
}

const AUDIO_AND_VIDEO_SOURCES = [
  'mp4',
  'm4v',
  'mov',
  'webm',
  'mkv',
  'mp3',
  'wav',
  'm4a',
  'aac',
  'ogg',
  'oga',
  'opus',
  'flac',
];
const AUDIO_TARGETS = ['mp3', 'wav'];

const audioConversions: Conversion[] = [];
for (const from of AUDIO_AND_VIDEO_SOURCES) {
  for (const to of AUDIO_TARGETS) {
    if (from === to) continue;
    audioConversions.push({
      from: [from],
      to,
      label: `${from.toUpperCase()} → ${to.toUpperCase()}`,
      kind: 'audio',
      run: (bytes) => audio.convertAudio(bytes, to),
    });
  }
}

const conversions: Conversion[] = [...core, ...images, ...audioConversions];

export function availableConversions(extension: string): Conversion[] {
  const ext = extension.toLowerCase();
  const exact = conversions.filter((conversion) => conversion.from.includes(ext));
  const any = conversions.filter((conversion) => conversion.from.includes('*'));
  const seen = new Set<string>();
  return [...exact, ...any].filter((conversion) => {
    const key = `${conversion.to}:${conversion.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function isImageExtension(extension: string): boolean {
  return extension.toLowerCase() in IMAGE_MIME;
}

export async function runConversion(conversion: Conversion, bytes: Uint8Array): Promise<Uint8Array> {
  return conversion.run(bytes);
}

export { encode as encodeText, decode as decodeText };
