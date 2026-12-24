import { describe, expect, it } from 'vitest';
import { availableConversions, extensionOf, runConversion, stemOf } from '../src/converters';
import { parseDelimited, csvToJson, jsonToCsv, jsonToYaml, detectDelimiter } from '../src/converters/data';
import { markdownToHtml, markdownToPlainText, plainTextToHtml } from '../src/converters/text';
import { base64ToBytes, bytesToBase64 } from '../src/base64';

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

  it('runs a conversion end to end', async () => {
    const conversion = availableConversions('md').find((entry) => entry.to === 'html');
    expect(conversion).toBeDefined();
    const output = await runConversion(conversion!, encode('# Hi'));
    expect(decode(output)).toContain('<h1>Hi</h1>');
  });
});
