import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { inflateRawSync } from 'node:zlib';

export type ParsedRow = Record<string, string>;

const MAX_EXPORT_BYTES = 50 * 1024 * 1024; // 50 MB hard cap
const MAX_XML_UNCOMPRESSED_BYTES = 64 * 1024 * 1024; // Zip-bomb defense

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function stripTags(input: string): string {
  return decodeXmlEntities(input.replace(/<[^>]*>/g, '')).trim();
}

export function normalizeHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * RFC-4180 CSV parser (handles quoted fields, escaped quotes, CRLF/LF, BOM).
 */
export function parseCsv(content: string): ParsedRow[] {
  const text = content.replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    const next = text[i + 1] ?? '';

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      matrix.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      matrix.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    matrix.push(row);
  }

  return matrixToRows(matrix);
}

/**
 * Minimal safe HTML-table parser for legacy PHP/CodeIgniter ".xls" exports.
 */
export function parseHtmlTableXls(content: string): ParsedRow[] {
  const matrix: string[][] = [];
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(content)) !== null) {
    const trBody = trMatch[1] ?? '';
    const cells: string[] = [];
    const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(trBody)) !== null) {
      cells.push(stripTags(cellMatch[1] ?? ''));
    }
    if (cells.length > 0) {
      matrix.push(cells);
    }
  }
  return matrixToRows(matrix);
}

/**
 * Safe minimal OOXML (.xlsx) reader using Node's built-in zlib (zero vulnerable exceljs dep!).
 * Supports stored (method 0) and deflated (method 8) ZIP entries with strict size limits.
 */
function readZipEntries(buf: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  // Locate End of Central Directory (signature 0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65_557);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid XLSX archive: missing ZIP end-of-central-directory record');
  }

  const cdCount = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let pos = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < cdCount; i += 1) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('Invalid XLSX archive: corrupt ZIP central directory');
    }
    const method = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const uncompressedSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_XML_UNCOMPRESSED_BYTES) {
      throw new Error('XLSX archive exceeded safe uncompressed size limit');
    }

    if (!name.startsWith('xl/')) continue;
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid XLSX archive: corrupt local header for ${name}`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compressedSize);

    if (method === 0) {
      entries.set(name, Buffer.from(rawSlice));
    } else if (method === 8) {
      const inflated = inflateRawSync(rawSlice, { maxOutputLength: MAX_XML_UNCOMPRESSED_BYTES });
      entries.set(name, inflated);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} in ${name}`);
    }
  }

  return entries;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '').toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

export function parseXlsx(buf: Buffer): ParsedRow[] {
  const entries = readZipEntries(buf);

  const sharedStringsXml = entries.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const sharedStrings: string[] = [];
  if (sharedStringsXml) {
    const siRegex = /<si[^>]*>([\s\S]*?)<\/si>/g;
    let siMatch: RegExpExecArray | null;
    while ((siMatch = siRegex.exec(sharedStringsXml)) !== null) {
      const body = siMatch[1] ?? '';
      const tMatches = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)];
      sharedStrings.push(tMatches.map((m) => decodeXmlEntities(m[1] ?? '')).join(''));
    }
  }

  const sheetXml =
    entries.get('xl/worksheets/sheet1.xml')?.toString('utf8') ??
    [...entries.entries()].find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))?.[1]?.toString('utf8');

  if (!sheetXml) {
    throw new Error('XLSX archive does not contain any worksheet XML');
  }

  const matrix: string[][] = [];
  const rowRegex = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowBody = rowMatch[1] ?? '';
    const rowValues: string[] = [];
    const cellRegex = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1] ?? '';
      const cellInner = cellMatch[2] ?? '';
      const refMatch = /\br="([A-Z]+\d+)"/i.exec(attrs);
      const typeMatch = /\bt="([^"]+)"/i.exec(attrs);
      const cellType = typeMatch?.[1] ?? '';
      const colIdx = refMatch?.[1] ? colRefToIndex(refMatch[1]) : rowValues.length;

      let value = '';
      if (cellType === 'inlineStr') {
        const tMatch = /<t[^>]*>([\s\S]*?)<\/t>/.exec(cellInner);
        value = decodeXmlEntities(tMatch?.[1] ?? '');
      } else {
        const vMatch = /<v[^>]*>([\s\S]*?)<\/v>/.exec(cellInner);
        const rawVal = decodeXmlEntities(vMatch?.[1] ?? '');
        if (cellType === 's') {
          const sIdx = Number.parseInt(rawVal, 10);
          value = Number.isInteger(sIdx) ? (sharedStrings[sIdx] ?? '') : '';
        } else {
          value = rawVal;
        }
      }

      while (rowValues.length < colIdx) {
        rowValues.push('');
      }
      rowValues[colIdx] = value.trim();
    }
    if (rowValues.some((v) => v.length > 0)) {
      matrix.push(rowValues);
    }
  }

  return matrixToRows(matrix);
}

function matrixToRows(matrix: string[][]): ParsedRow[] {
  const nonEmpty = matrix.filter((r) => r.some((cell) => cell.length > 0));
  if (nonEmpty.length < 2) {
    return [];
  }
  const rawHeaders = nonEmpty[0] ?? [];
  const headers = rawHeaders.map((h) => normalizeHeader(h));
  const rows: ParsedRow[] = [];

  for (let i = 1; i < nonEmpty.length; i += 1) {
    const cells = nonEmpty[i] ?? [];
    const obj: ParsedRow = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (!key) continue;
      obj[key] = (cells[c] ?? '').trim();
    }
    rows.push(obj);
  }
  return rows;
}

export async function readExportFile(filePath: string): Promise<ParsedRow[]> {
  const buf = await readFile(filePath);
  if (buf.length > MAX_EXPORT_BYTES) {
    throw new Error(`Export file exceeds ${MAX_EXPORT_BYTES} byte limit: ${filePath}`);
  }
  const ext = extname(filePath).toLowerCase();
  if (ext === '.csv') {
    return parseCsv(buf.toString('utf8'));
  }
  if (ext === '.xlsx') {
    return parseXlsx(buf);
  }
  if (ext === '.xls') {
    const text = buf.toString('utf8');
    if (/<table\b/i.test(text)) {
      return parseHtmlTableXls(text);
    }
    throw new Error(`Unsupported binary .xls file (${filePath}); re-save as .xlsx or .csv`);
  }
  throw new Error(`Unsupported legacy export extension "${ext}" for ${filePath}`);
}
