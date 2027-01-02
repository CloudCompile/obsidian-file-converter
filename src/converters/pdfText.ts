import {
  PDFArray,
  PDFDocument,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib';

interface Token {
  kind: 'string' | 'word' | 'arrayStart' | 'arrayEnd';
  value: string;
}

const DELIMITERS = '()<>[]{}/%';

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === '%') {
      while (index < source.length && source[index] !== '\n' && source[index] !== '\r') index += 1;
      continue;
    }
    if (char === '(') {
      let depth = 1;
      let value = '';
      index += 1;
      while (index < source.length && depth > 0) {
        const next = source[index];
        index += 1;
        if (next === '\\') {
          const escape = source[index];
          index += 1;
          if (escape === 'n') value += '\n';
          else if (escape === 'r') value += '\r';
          else if (escape === 't') value += '\t';
          else if (escape === 'b') value += '\b';
          else if (escape === 'f') value += '\f';
          else if (escape === '(' || escape === ')' || escape === '\\') value += escape;
          else if (/[0-7]/.test(escape ?? '')) {
            let octal = escape;
            while (octal.length < 3 && /[0-7]/.test(source[index] ?? '')) {
              octal += source[index];
              index += 1;
            }
            value += String.fromCharCode(parseInt(octal, 8));
          } else if (escape === '\r') {
            if (source[index] === '\n') index += 1;
          } else if (escape !== '\n') {
            value += escape ?? '';
          }
        } else if (next === '(') {
          depth += 1;
          value += next;
        } else if (next === ')') {
          depth -= 1;
          if (depth > 0) value += next;
        } else {
          value += next;
        }
      }
      tokens.push({ kind: 'string', value });
      continue;
    }
    if (char === '<' && source[index + 1] !== '<') {
      const end = source.indexOf('>', index);
      const hex = source.slice(index + 1, end < 0 ? source.length : end).replace(/\s+/g, '');
      index = end < 0 ? source.length : end + 1;
      let value = '';
      for (let position = 0; position < hex.length; position += 2) {
        const byte = parseInt(hex.slice(position, position + 2).padEnd(2, '0'), 16);
        if (!Number.isNaN(byte)) value += String.fromCharCode(byte);
      }
      tokens.push({ kind: 'string', value });
      continue;
    }
    if (char === '[') {
      tokens.push({ kind: 'arrayStart', value: '' });
      index += 1;
      continue;
    }
    if (char === ']') {
      tokens.push({ kind: 'arrayEnd', value: '' });
      index += 1;
      continue;
    }
    if (char === '/' || char === '<' || char === '>') {
      if (char === '<' && source[index + 1] === '<') {
        index += 2;
        continue;
      }
      if (char === '>' && source[index + 1] === '>') {
        index += 2;
        continue;
      }
      const start = index + 1;
      let end = start;
      while (end < source.length && !/\s/.test(source[end]) && !DELIMITERS.includes(source[end])) end += 1;
      index = char === '/' ? end : index + 1;
      continue;
    }
    let end = index;
    while (end < source.length && !/\s/.test(source[end]) && !DELIMITERS.includes(source[end])) end += 1;
    const word = source.slice(index, end);
    index = end === index ? index + 1 : end;
    tokens.push({ kind: 'word', value: word });
  }
  return tokens;
}

function textFromContent(content: string): string {
  let out = '';
  const strings: string[] = [];
  const newline = () => {
    if (out && !out.endsWith('\n')) out += '\n';
  };
  for (const token of tokenize(content)) {
    if (token.kind === 'string') {
      strings.push(token.value);
      continue;
    }
    if (token.kind !== 'word') continue;
    const op = token.value;
    if (/^[-+.\d]+$/.test(op)) continue;
    if (op === 'Tj' || op === "'" || op === '"') {
      if (strings.length) out += strings[strings.length - 1];
    } else if (op === 'TJ') {
      out += strings.join('');
    } else if (op === 'Td' || op === 'TD' || op === 'T*' || op === 'Tm' || op === 'ET' || op === 'BT') {
      newline();
    }
    strings.length = 0;
  }
  return out;
}

function streamBytes(stream: PDFStream): Uint8Array | null {
  if (stream instanceof PDFRawStream) {
    try {
      return decodePDFRawStream(stream).decode();
    } catch {
      return null;
    }
  }
  const candidate = stream as unknown as { getContents?: () => Uint8Array };
  return typeof candidate.getContents === 'function' ? candidate.getContents() : null;
}

function pageContentStreams(document: PDFDocument, page: PDFPage): PDFStream[] {
  const contents = page.node.Contents();
  if (!contents) return [];
  const values: PDFObject[] = contents instanceof PDFArray
    ? contents
        .asArray()
        .map((entry) => document.context.lookup(entry))
        .filter((value): value is PDFObject => value !== undefined)
    : [contents];
  return values.filter((value): value is PDFStream => value instanceof PDFStream);
}

const decoder = new TextDecoder('windows-1252');

export async function pdfToText(bytes: Uint8Array): Promise<string> {
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  } catch (error) {
    throw new Error(`That PDF could not be opened: ${(error as Error).message}`);
  }
  const pages: string[] = [];
  for (const page of document.getPages()) {
    let text = '';
    for (const stream of pageContentStreams(document, page)) {
      const content = streamBytes(stream);
      if (content) text += textFromContent(decoder.decode(content));
    }
    pages.push(
      text
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim(),
    );
  }
  return pages.join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
