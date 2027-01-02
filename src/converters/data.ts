export type Delimiter = ',' | '\t' | ';';

export function detectDelimiter(text: string): Delimiter {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const counts: [Delimiter, number][] = [
    [',', (firstLine.match(/,/g) ?? []).length],
    ['\t', (firstLine.match(/\t/g) ?? []).length],
    [';', (firstLine.match(/;/g) ?? []).length],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

export function parseDelimited(text: string, delimiter: Delimiter): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field === '') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entry) => !(entry.length === 1 && entry[0] === ''));
}

function quoteField(value: string, delimiter: Delimiter): string {
  if (value.includes(delimiter) || value.includes('"') || value.includes('\n') || value.includes('\r')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function toDelimited(rows: unknown[][], delimiter: Delimiter): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          if (cell === null || cell === undefined) return '';
          const value = typeof cell === 'object' ? JSON.stringify(cell) : String(cell);
          return quoteField(value, delimiter);
        })
        .join(delimiter),
    )
    .join('\n') + '\n';
}

export function csvToJson(text: string): string {
  const rows = parseDelimited(text, detectDelimiter(text));
  if (!rows.length) return '[]\n';
  const [header, ...body] = rows;
  const records = body.map((row) => {
    const record: Record<string, string> = {};
    header.forEach((key, index) => {
      record[key.trim() || `column_${index + 1}`] = row[index] ?? '';
    });
    return record;
  });
  return JSON.stringify(records, null, 2) + '\n';
}

export function jsonToRows(text: string): unknown[][] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`That JSON could not be parsed: ${(error as Error).message}`);
  }
  if (Array.isArray(parsed)) {
    const list = parsed as unknown[];
    if (!list.length) return [];
    if (list.every((entry) => entry !== null && typeof entry === 'object' && !Array.isArray(entry))) {
      const keys: string[] = [];
      for (const entry of list) {
        for (const key of Object.keys(entry as Record<string, unknown>)) {
          if (!keys.includes(key)) keys.push(key);
        }
      }
      return [keys, ...list.map((entry) => keys.map((key) => (entry as Record<string, unknown>)[key]))];
    }
    if (list.every((entry) => Array.isArray(entry))) {
      return list.map((entry) => entry as unknown[]);
    }
    return [['value'], ...list.map((entry) => [entry])];
  }
  if (parsed !== null && typeof parsed === 'object') {
    return [['key', 'value'], ...Object.entries(parsed as Record<string, unknown>)];
  }
  throw new Error('To turn JSON into a table, the top level must be an array of objects, an array of arrays, or an object.');
}

export function jsonToCsv(text: string): string {
  return toDelimited(jsonToRows(text), ',');
}

export function jsonToTsv(text: string): string {
  return toDelimited(jsonToRows(text), '\t');
}

export function csvToTsv(text: string): string {
  return toDelimited(parseDelimited(text, detectDelimiter(text)), '\t');
}

export function tsvToCsv(text: string): string {
  return toDelimited(parseDelimited(text, detectDelimiter(text)), ',');
}

const YAML_NEEDS_QUOTES =
  /^(?:true|false|null|yes|no|on|off|~|-?\d[\d._eE+-]*)$/i;

function yamlScalar(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const text = String(value);
  if (
    text === '' ||
    YAML_NEEDS_QUOTES.test(text) ||
    /^[\s\-?:,[\]{}&*!|>'"%@`#]/.test(text) ||
    /[\s:]$/.test(text) ||
    text.includes('\n') ||
    text.includes(': ') ||
    text.includes(' #') ||
    text.includes('\t')
  ) {
    return JSON.stringify(text);
  }
  return text;
}

function yamlLines(value: unknown, indent: number): string[] {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    const list = value as unknown[];
    if (!list.length) return [`${pad}[]`];
    return list.flatMap((item) => {
      if (item !== null && typeof item === 'object' && Object.keys(item).length) {
        const [first, ...rest] = yamlLines(item, indent + 2);
        return [`${pad}- ${first.trimStart()}`, ...rest];
      }
      return [`${pad}- ${yamlScalar(item)}`];
    });
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (!entries.length) return [`${pad}{}`];
    return entries.flatMap(([key, item]) => {
      const name = yamlScalar(key);
      if (item !== null && typeof item === 'object' && Object.keys(item).length) {
        return [`${pad}${name}:`, ...yamlLines(item, indent + 2)];
      }
      if (Array.isArray(item) && !item.length) return [`${pad}${name}: []`];
      return [`${pad}${name}: ${yamlScalar(item)}`];
    });
  }
  return [`${pad}${yamlScalar(value)}`];
}

export function jsonToYaml(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`That JSON could not be parsed: ${(error as Error).message}`);
  }
  return yamlLines(parsed, 0).join('\n') + '\n';
}

export function csvToHtml(text: string): string {
  const rows = parseDelimited(text, detectDelimiter(text));
  if (!rows.length) return '<!DOCTYPE html><html><body><p>(empty table)</p></body></html>\n';
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const [header, ...body] = rows;
  const head = `<tr>${header.map((cell) => `<th>${escape(cell)}</th>`).join('')}</tr>`;
  const lines = body.map((row) => `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join('')}</tr>`).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Table</title>
<style>body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 2rem auto; padding: 0 1rem; max-width: 60rem; } table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #d0d7de; padding: 0.4rem 0.6rem; text-align: left; } th { background: #f6f8fa; }</style>
</head>
<body>
<table>
<thead>${head}</thead>
<tbody>
${lines}
</tbody>
</table>
</body>
</html>
`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlTagName(key: string): string {
  const cleaned = key.trim().replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^[^A-Za-z_]+/, '_');
  return cleaned || 'item';
}

function xmlBody(value: unknown, indent: string): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return escapeXml(String(value));
  const childIndent = `${indent}  `;
  if (Array.isArray(value)) {
    return value.map((item) => `\n${childIndent}<item>${xmlBody(item, childIndent)}</item>`).join('');
  }
  return Object.entries(value as Record<string, unknown>)
    .map(([key, item]) => {
      const tag = xmlTagName(key);
      if (item === null || item === undefined) return `\n${childIndent}<${tag}/>`;
      if (Array.isArray(item)) {
        const repeated = item
          .map((entry) => `\n${childIndent}<${tag}>${xmlBody(entry, childIndent)}</${tag}>`)
          .join('');
        return repeated;
      }
      if (typeof item === 'object') {
        return `\n${childIndent}<${tag}>${xmlBody(item, childIndent)}\n${childIndent}</${tag}>`;
      }
      return `\n${childIndent}<${tag}>${escapeXml(String(item))}</${tag}>`;
    })
    .join('');
}

export function jsonToXml(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`That JSON could not be parsed: ${(error as Error).message}`);
  }
  const entries = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? Object.entries(parsed as Record<string, unknown>)
    : [['root', parsed] as [string, unknown]];
  const rootTag = entries.length === 1 ? xmlTagName(entries[0][0]) : 'root';
  const body = entries.length === 1 ? xmlBody(entries[0][1], '') : xmlBody(parsed, '');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<${rootTag}>${body}\n</${rootTag}>\n`;
}

function xmlElementToValue(element: Element): unknown {
  const elementChildren = Array.from(element.children);
  if (!elementChildren.length) {
    const text = (element.textContent ?? '').trim();
    return text;
  }
  const result: Record<string, unknown> = {};
  for (const attribute of Array.from(element.attributes)) {
    result[`@${attribute.name}`] = attribute.value;
  }
  for (const child of elementChildren) {
    const value = xmlElementToValue(child);
    if (child.tagName in result) {
      const existing: unknown = result[child.tagName];
      result[child.tagName] = Array.isArray(existing) ? [...(existing as unknown[]), value] : [existing, value];
    } else {
      result[child.tagName] = value;
    }
  }
  return result;
}

export function xmlToJson(text: string): string {
  if (typeof DOMParser === 'undefined') throw new Error('XML parsing needs the app window.');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const failure = doc.querySelector('parsererror');
  if (failure) throw new Error('That XML could not be parsed.');
  const root = doc.documentElement;
  if (!root) throw new Error('That XML has no root element.');
  const result = { [root.tagName]: xmlElementToValue(root) };
  return JSON.stringify(result, null, 2) + '\n';
}

export function htmlTableToCsv(html: string): string {
  if (typeof DOMParser === 'undefined') throw new Error('HTML parsing needs the app window.');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('table');
  if (!table) throw new Error('No table was found in that HTML file.');
  const rows = Array.from(table.querySelectorAll('tr'))
    .map((row) => Array.from(row.children).map((cell) => (cell.textContent ?? '').trim()))
    .filter((row) => row.length);
  return toDelimited(rows, ',');
}

function yamlScalarValue(raw: string): unknown {
  const value = raw.trim();
  if (value === '' || value === '~' || value.toLowerCase() === 'null') return null;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  if (value.startsWith('[') || value.startsWith('{')) {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  if (/^[+-]?\d+$/.test(value)) return Number(value);
  if (/^[+-]?(\d+\.\d*|\.\d+)([eE][+-]?\d+)?$/.test(value)) return Number(value);
  return value;
}

interface YamlLine {
  indent: number;
  text: string;
}

function yamlPrepare(text: string): YamlLine[] {
  const lines: YamlLine[] = [];
  for (const raw of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
    const expanded = raw.replace(/\t/g, '  ');
    const trimmed = expanded.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === '---' || trimmed === '...') continue;
    lines.push({ indent: expanded.length - expanded.trimStart().length, text: trimmed });
  }
  return lines;
}

function splitYamlKey(text: string): [string, string] | null {
  let quote: string | null = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === ':' && (index + 1 === text.length || /\s/.test(text[index + 1]))) {
      const key = text.slice(0, index).trim().replace(/^["']|["']$/g, '');
      return [key, text.slice(index + 1).trim()];
    }
  }
  return null;
}

function parseYamlLines(lines: YamlLine[], start: number, indent: number): { value: unknown; next: number } {
  if (start >= lines.length) return { value: null, next: start };
  const first = lines[start];
  if (first.indent < indent) return { value: null, next: start };
  return first.text.startsWith('- ') || first.text === '-'
    ? parseYamlSequence(lines, start, first.indent)
    : parseYamlMapping(lines, start, first.indent);
}

function parseYamlSequence(lines: YamlLine[], start: number, indent: number): { value: unknown[]; next: number } {
  const result: unknown[] = [];
  let index = start;
  while (index < lines.length && lines[index].indent === indent && (lines[index].text.startsWith('- ') || lines[index].text === '-')) {
    const rest = lines[index].text === '-' ? '' : lines[index].text.slice(2).trim();
    index += 1;
    if (rest === '') {
      const nested = parseYamlLines(lines, index, indent + 1);
      result.push(nested.value);
      index = nested.next;
      continue;
    }
    const pair = splitYamlKey(rest);
    if (pair) {
      const item: Record<string, unknown> = {};
      const [key, value] = pair;
      if (value === '') {
        const nested = parseYamlLines(lines, index, indent + 1);
        item[key] = nested.value;
        index = nested.next;
      } else {
        item[key] = yamlScalarValue(value);
      }
      while (index < lines.length && lines[index].indent > indent) {
        const entry = parseYamlMapping(lines, index, lines[index].indent);
        Object.assign(item, entry.value);
        index = entry.next;
      }
      result.push(item);
      continue;
    }
    result.push(yamlScalarValue(rest));
  }
  return { value: result, next: index };
}

function parseYamlMapping(lines: YamlLine[], start: number, indent: number): { value: Record<string, unknown>; next: number } {
  const result: Record<string, unknown> = {};
  let index = start;
  while (index < lines.length && lines[index].indent === indent) {
    const text = lines[index].text;
    if (text.startsWith('- ') || text === '-') break;
    const pair = splitYamlKey(text);
    index += 1;
    if (!pair) continue;
    const [key, value] = pair;
    if (value === '|' || value === '>' || value === '|-' || value === '>-' || value === '|+' || value === '>+') {
      const block: string[] = [];
      let blockIndent: number | null = null;
      while (index < lines.length && lines[index].indent > indent) {
        if (blockIndent === null) blockIndent = lines[index].indent;
        block.push(' '.repeat(Math.max(0, lines[index].indent - blockIndent)) + lines[index].text);
        index += 1;
      }
      result[key] = value.startsWith('>') ? block.join(' ').trim() : block.join('\n');
      continue;
    }
    if (value === '') {
      if (index < lines.length && lines[index].indent > indent) {
        const nested = parseYamlLines(lines, index, lines[index].indent);
        result[key] = nested.value;
        index = nested.next;
      } else {
        result[key] = null;
      }
    } else {
      result[key] = yamlScalarValue(value);
    }
  }
  return { value: result, next: index };
}

export function yamlToJson(text: string): string {
  const lines = yamlPrepare(text);
  if (!lines.length) return '{}\n';
  const parsed = parseYamlLines(lines, 0, lines[0].indent);
  return JSON.stringify(parsed.value, null, 2) + '\n';
}
