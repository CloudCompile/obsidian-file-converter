const CP1252: Record<number, string> = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡',
  0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž',
  0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—',
  0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ',
};

function decodeByte(hex: string): string {
  const code = parseInt(hex, 16);
  return CP1252[code] ?? String.fromCharCode(code);
}

/** Pull readable text out of an RTF document, dropping the font/colour tables. */
export function rtfToText(rtf: string): string {
  let text = rtf.replace(/\{\\(fonttbl|colortbl|stylesheet|info|pict|object)[\s\S]*?\n?\}/g, '');
  text = text.replace(/\{\\\*[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '');

  let out = '';
  let groupDepth = 0;
  let skipDepth = -1;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '{') {
      groupDepth += 1;
      index += 1;
      if (text.startsWith('*\\', index)) skipDepth = groupDepth;
      continue;
    }
    if (char === '}') {
      if (skipDepth === groupDepth) skipDepth = -1;
      groupDepth -= 1;
      index += 1;
      continue;
    }
    if (char === '\\') {
      const next = text[index + 1];
      if (next === "'") {
        const hex = text.slice(index + 2, index + 4);
        if (skipDepth < 0) out += decodeByte(hex);
        index += 4;
        continue;
      }
      if (next === '\\' || next === '{' || next === '}') {
        if (skipDepth < 0) out += next;
        index += 2;
        continue;
      }
      if (next === '~') {
        if (skipDepth < 0) out += ' ';
        index += 2;
        continue;
      }
      const wordMatch = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(text.slice(index));
      if (wordMatch) {
        const word = wordMatch[1];
        const value = wordMatch[2] ? Number(wordMatch[2]) : null;
        if (skipDepth < 0) {
          if (word === 'par' || word === 'line' || word === 'sect' || word === 'row') out += '\n';
          else if (word === 'tab') out += '\t';
          else if (word === 'cell') out += '\t';
          else if ((word === 'u' || word === 'uc') && word === 'u' && value !== null) {
            const code = value < 0 ? value + 65536 : value;
            out += String.fromCharCode(code);
            if (text.slice(index + wordMatch[0].length).startsWith('?')) index += 1;
          }
        }
        index += wordMatch[0].length;
        continue;
      }
      index += 2;
      continue;
    }
    if (char === '\n' || char === '\r') {
      index += 1;
      continue;
    }
    if (skipDepth < 0) out += char;
    index += 1;
  }
  return out.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
