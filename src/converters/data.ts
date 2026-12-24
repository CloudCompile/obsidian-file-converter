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
