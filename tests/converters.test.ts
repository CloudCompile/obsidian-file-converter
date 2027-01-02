import { describe, expect, it } from 'vitest';
import { availableConversions, extensionOf, runConversion, stemOf } from '../src/converters';
import {
  parseDelimited,
  csvToJson,
  jsonToCsv,
  jsonToYaml,
  jsonToXml,
  yamlToJson,
  csvToHtml,
  detectDelimiter,
} from '../src/converters/data';
import { textToPdf } from '../src/converters/pdf';
import { pdfToText } from '../src/converters/pdfText';
import { srtToVtt, vttToSrt, subtitlesToText } from '../src/converters/subtitles';
import { rtfToText } from '../src/converters/rtf';
import { csvToSheet, sheetToCsv, sheetToJson } from '../src/converters/spreadsheet';
import { docxToHtml, docxToText } from '../src/converters/office';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { buildArchiveTree, countArchiveFiles, listZipEntries, readZipEntry, zipListing } from '../src/archive';
import { markdownToHtml, markdownToPlainText, plainTextToHtml } from '../src/converters/text';
import { base64ToBytes, bytesToBase64 } from '../src/base64';
import { encodeMp3, encodeWav, type PcmSource } from '../src/converters/audio';

function sinePcm(seconds: number, sampleRate = 44100): PcmSource {
  const frames = Math.floor(seconds * sampleRate);
  const samples = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    samples[index] = Math.sin((2 * Math.PI * 440 * index) / sampleRate) * 0.5;
  }
  return { numberOfChannels: 1, sampleRate, length: frames, getChannelData: () => samples };
}

const encode = (value: string) => new TextEncoder().encode(value);
const decode = (value: Uint8Array) => new TextDecoder().decode(value);

describe('name helpers', () => {
  it('reads extensions and stems', () => {
    expect(extensionOf('notes.md')).toBe('md');
    expect(extensionOf('archive.tar.gz')).toBe('gz');
    expect(extensionOf('README')).toBe('');
    expect(stemOf('notes.md')).toBe('notes');
    expect(stemOf('archive.tar.gz')).toBe('archive.tar');
  });
});

describe('markdown', () => {
  it('renders headings, lists, code and inline styles into a page', () => {
    const html = markdownToHtml('# Title\n\nSome **bold** and `code`.\n\n- one\n- two\n\n```js\nconst a = 1;\n```');
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('<pre><code class="language-js">const a = 1;</code></pre>');
    expect(html).toContain('<!DOCTYPE html>');
  });

  it('escapes HTML in the source', () => {
    const html = markdownToHtml('<script>alert(1)</script>');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('strips markdown to plain text', () => {
    const text = markdownToPlainText('# Title\n\nSome **bold** and [a link](https://example.com).\n\n- item');
    expect(text).toContain('Title');
    expect(text).toContain('Some bold and a link.');
    expect(text).toContain('item');
    expect(text).not.toContain('**');
  });

  it('turns plain text into an HTML page', () => {
    const html = plainTextToHtml('Hello\n\nWorld');
    expect(html).toContain('<p>Hello</p>');
    expect(html).toContain('<p>World</p>');
  });
});

describe('csv and json', () => {
  it('detects delimiters', () => {
    expect(detectDelimiter('a,b,c')).toBe(',');
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(detectDelimiter('a;b;c')).toBe(';');
  });

  it('parses quoted fields with commas and newlines', () => {
    const rows = parseDelimited('name,note\n"Doe, Jane","line 1\nline 2"\n', ',');
    expect(rows).toEqual([
      ['name', 'note'],
      ['Doe, Jane', 'line 1\nline 2'],
    ]);
  });

  it('converts csv to json and back', () => {
    const json = csvToJson('name,age\nAda,36\nGrace,45\n');
    expect(JSON.parse(json)).toEqual([
      { name: 'Ada', age: '36' },
      { name: 'Grace', age: '45' },
    ]);
    const csv = jsonToCsv(json);
    expect(csv).toContain('name,age');
    expect(csv).toContain('Ada,36');
  });

  it('quotes csv fields that need it', () => {
    const csv = jsonToCsv(JSON.stringify([{ a: 'x,y', b: 'say "hi"' }]));
    expect(csv).toContain('"x,y"');
    expect(csv).toContain('"say ""hi"""');
  });

  it('converts json to yaml', () => {
    const yaml = jsonToYaml(JSON.stringify({ title: 'Hello', tags: ['a', 'b'], nested: { count: 2, ok: true } }));
    expect(yaml).toBe('title: Hello\ntags:\n  - a\n  - b\nnested:\n  count: 2\n  ok: true\n');
  });

  it('parses a yaml subset into json', () => {
    const yaml = `title: Demo
count: 3
enabled: true
tags:
  - alpha
  - "beta gamma"
owner:
  name: Ada
  role: admin
items:
  - name: one
    value: 1
  - name: two
    value: 2
`;
    expect(JSON.parse(yamlToJson(yaml))).toEqual({
      title: 'Demo',
      count: 3,
      enabled: true,
      tags: ['alpha', 'beta gamma'],
      owner: { name: 'Ada', role: 'admin' },
      items: [
        { name: 'one', value: 1 },
        { name: 'two', value: 2 },
      ],
    });
  });

  it('turns json into xml', () => {
    const xml = jsonToXml(JSON.stringify({ book: { title: 'Hi & bye', tags: ['a', 'b'] } }));
    expect(xml).toContain('<title>Hi &amp; bye</title>');
    expect(xml).toContain('<tags>a</tags>');
    expect(xml).toContain('<tags>b</tags>');
  });

  it('turns csv into an html table', () => {
    const html = csvToHtml('name,<b>x</b>\nAda,1\n');
    expect(html).toContain('<th>name</th>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('<td>Ada</td>');
  });

  it('rejects json that is not a table', () => {
    expect(() => jsonToCsv('"just a string"')).toThrow();
  });
});

describe('base64', () => {
  it('round-trips bytes', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 64]);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });
});

describe('pdf', () => {
  it('writes a pdf that starts with a pdf header', async () => {
    const pdf = await textToPdf('Hello world\n\n' + 'long line '.repeat(400));
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(500);
  });

  it('reads the text back out of a pdf', async () => {
    const pdf = await textToPdf('Hello world\nSecond line');
    const extracted = await pdfToText(pdf);
    expect(extracted).toContain('Hello world');
    expect(extracted).toContain('Second line');
  });
});

describe('subtitles', () => {
  const srt = '1\n00:00:01,000 --> 00:00:04,000\nHello there\n\n2\n00:00:05,000 --> 00:00:07,500\n<i>General</i> Kenobi\n';

  it('turns srt into webvtt and back', () => {
    const vtt = srtToVtt(srt);
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('00:00:01.000 --> 00:00:04.000');
    const back = vttToSrt(vtt);
    expect(back).toContain('00:00:01,000 --> 00:00:04,000');
    expect(back).toContain('Hello there');
    expect(back.match(/^\d+$/gm)).toEqual(['1', '2']);
  });

  it('strips timestamps and markup to plain text', () => {
    const text = subtitlesToText(srt);
    expect(text).toBe('Hello there\nGeneral Kenobi\n');
  });
});

describe('rtf', () => {
  it('pulls text out of an rtf document', () => {
    const rtf = String.raw`{\rtf1\ansi{\fonttbl{\f0 Helvetica;}}\f0 Hello \b bold\b0  world\par Second \'e9 line\par}`;
    const text = rtfToText(rtf);
    expect(text).toContain('Hello bold world');
    expect(text).toContain('Second \u00e9 line');
  });
});

describe('spreadsheets', () => {
  it('turns csv into an xlsx workbook and reads it back', () => {
    const book = csvToSheet('name,age\nAda,36\nGrace,45\n');
    expect(book[0]).toBe(0x50);
    expect(book[1]).toBe(0x4b);
    expect(sheetToCsv(book)).toContain('Ada,36');
    expect(JSON.parse(sheetToJson(book))).toEqual([
      { name: 'Ada', age: 36 },
      { name: 'Grace', age: 45 },
    ]);
  });
});

describe('word documents', () => {
  it('extracts text and html from a docx', async () => {
    const bytes = new Uint8Array(readFileSync('tests/fixtures/single-paragraph.docx'));
    expect(await docxToText(bytes)).toContain('Walking on imported air');
    expect(await docxToHtml(bytes)).toContain('Walking on imported air');
  });
});

describe('audio encoders', () => {
  it('writes a 16-bit mono wav', () => {
    const pcm = sinePcm(1);
    const wav = encodeWav(pcm);
    expect(wav.length).toBe(44 + 44100 * 2);
    expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe('RIFF');
    expect(new TextDecoder().decode(wav.subarray(8, 12))).toBe('WAVE');
    const view = new DataView(wav.buffer);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint32(40, true)).toBe(44100 * 2);
  });

  it('encodes mp3 frames with a valid sync header', () => {
    const mp3 = encodeMp3(sinePcm(1), 128);
    expect(mp3.length).toBeGreaterThan(1000);
    expect(mp3[0]).toBe(0xff);
    expect(mp3[1] & 0xe0).toBe(0xe0);
  });
});

describe('conversion registry', () => {
  it('offers format-specific conversions plus the any-file one', () => {
    const forMd = availableConversions('md').map((conversion) => conversion.to);
    expect(forMd).toContain('html');
    expect(forMd).toContain('txt');
    expect(forMd).toContain('b64');
    expect(availableConversions('png').map((conversion) => conversion.to)).toEqual(
      expect.arrayContaining(['jpg', 'webp']),
    );
    expect(availableConversions('unknown')).toHaveLength(1);
  });

  it('offers audio conversion for video and audio sources', () => {
    expect(availableConversions('mp4').map((conversion) => conversion.to)).toEqual(
      expect.arrayContaining(['mp3', 'wav']),
    );
    expect(availableConversions('m4a').map((conversion) => conversion.to)).toContain('mp3');
    const forMp3 = availableConversions('mp3').map((conversion) => conversion.to);
    expect(forMp3).toContain('wav');
    expect(forMp3).not.toContain('mp3');
  });

  it('lists and reads a zip archive', async () => {
    const zip = new JSZip();
    zip.file('hello.txt', 'hi there');
    zip.folder('sub')?.file('data.json', '{"a":1}');
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const entries = await listZipEntries(bytes);
    expect(entries.map((entry) => entry.path)).toEqual(
      expect.arrayContaining(['hello.txt', 'sub/', 'sub/data.json']),
    );
    expect(new TextDecoder().decode(await readZipEntry(bytes, 'hello.txt'))).toBe('hi there');
    const tree = buildArchiveTree(entries);
    expect(tree.map((node) => `${node.kind}:${node.name}`)).toEqual(['folder:sub', 'file:hello.txt']);
    const sub = tree.find((node) => node.name === 'sub');
    expect(sub?.children[0]).toMatchObject({ name: 'data.json', kind: 'file', path: 'sub/data.json' });
    expect(countArchiveFiles(tree)).toBe(2);
    expect(await zipListing(bytes, 'txt')).toContain('hello.txt');
    expect(JSON.parse(await zipListing(bytes, 'json'))).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'hello.txt', size: 8 })]),
    );
    expect(availableConversions('zip').map((conversion) => conversion.to)).toEqual(
      expect.arrayContaining(['txt', 'json']),
    );
  });

  it('runs a conversion end to end', async () => {
    const conversion = availableConversions('md').find((entry) => entry.to === 'html');
    expect(conversion).toBeDefined();
    const output = await runConversion(conversion!, encode('# Hi'));
    expect(decode(output)).toContain('<h1>Hi</h1>');
  });
});
