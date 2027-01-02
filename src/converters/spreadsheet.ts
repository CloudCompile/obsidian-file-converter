import * as XLSX from 'xlsx';

function readBook(bytes: Uint8Array): XLSX.WorkBook {
  try {
    return XLSX.read(bytes, { type: 'array' });
  } catch (error) {
    throw new Error(`That spreadsheet could not be read: ${(error as Error).message}`);
  }
}

function firstSheet(book: XLSX.WorkBook): XLSX.WorkSheet {
  const name = book.SheetNames[0];
  const sheet = name ? book.Sheets[name] : undefined;
  if (!sheet) throw new Error('That workbook has no sheets.');
  return sheet;
}

export function sheetToCsv(bytes: Uint8Array): string {
  return XLSX.utils.sheet_to_csv(firstSheet(readBook(bytes))) + '\n';
}

export function sheetToTsv(bytes: Uint8Array): string {
  return XLSX.utils.sheet_to_csv(firstSheet(readBook(bytes)), { FS: '\t' }) + '\n';
}

export function sheetToJson(bytes: Uint8Array): string {
  const rows = XLSX.utils.sheet_to_json(firstSheet(readBook(bytes)), { defval: '' });
  return JSON.stringify(rows, null, 2) + '\n';
}

export function sheetToHtml(bytes: Uint8Array): string {
  return XLSX.utils.sheet_to_html(firstSheet(readBook(bytes)), { editable: false });
}

function writeBook(book: XLSX.WorkBook): Uint8Array {
  const output = XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(output);
}

export function csvToSheet(text: string, delimiter = ','): Uint8Array {
  const parsed = XLSX.read(text, { type: 'string', FS: delimiter });
  if (!parsed.SheetNames.length) throw new Error('That table is empty.');
  return writeBook(parsed);
}

export function jsonToSheet(text: string): Uint8Array {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`That JSON could not be parsed: ${(error as Error).message}`);
  }
  if (!Array.isArray(parsed)) throw new Error('To build a spreadsheet, the JSON must be an array of objects or rows.');
  const list = parsed as unknown[];
  const allObjects = list.every((entry) => entry !== null && typeof entry === 'object' && !Array.isArray(entry));
  const toRow = (entry: unknown): unknown[] => (Array.isArray(entry) ? (entry as unknown[]) : [entry]);
  const sheet = allObjects
    ? XLSX.utils.json_to_sheet(list as Record<string, unknown>[])
    : XLSX.utils.aoa_to_sheet(list.map(toRow));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Sheet1');
  return writeBook(book);
}
