import type { FastifyReply } from 'fastify';
import PDFDocument from 'pdfkit';
import writeXlsxFile from 'write-excel-file/node';

/**
 * Neutralizes spreadsheet formula injection including leading whitespace
 * and full-width Unicode trigger characters.
 */
const FORMULA_TRIGGER_RE = /^[\s]*[=+\-@\t\r\n＝＋－＠]/;

export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_TRIGGER_RE.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function buildSafeCsv(headers: readonly string[], rows: ReadonlyArray<ReadonlyArray<unknown>>): Buffer {
  const escapeField = (val: unknown): string => {
    const safe = sanitizeSpreadsheetCell(val);
    if (/[",\r\n]/.test(safe)) {
      return `"${safe.replaceAll('"', '""')}"`;
    }
    return safe;
  };
  const lines = [
    headers.map(escapeField).join(','),
    ...rows.map((row) => row.map(escapeField).join(',')),
  ];
  return Buffer.from(lines.join('\r\n') + '\r\n', 'utf8');
}

export async function buildSafeXlsx(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
): Promise<Buffer> {
  const sheetData = [
    headers.map((h) => ({
      value: sanitizeSpreadsheetCell(h),
      type: String,
      fontWeight: 'bold' as const,
    })),
    ...rows.map((row) =>
      row.map((cell) => ({
        value: sanitizeSpreadsheetCell(cell),
        type: String,
      })),
    ),
  ];

  const output = await writeXlsxFile(sheetData).toBuffer();
  return Buffer.isBuffer(output) ? output : Buffer.from(output as unknown as Uint8Array);
}

/**
 * Generates a monochrome institutional hairline PDF report programmatically via PDFKit
 * (zero Playwright / Chromium inside API or worker containers).
 */
export async function buildSafePdf(
  title: string,
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      margin: 36,
      size: 'A4',
      layout: headers.length > 6 ? 'landscape' : 'portrait',
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(14).fillColor('#141210').text('VANTORA ASSET MANAGEMENT', { align: 'left' });
    doc.fontSize(9).fillColor('#6d665c').text('Capital With A Global Perspective', { align: 'left' });
    doc.moveDown(0.5);
    doc.fontSize(11).fillColor('#141210').text(title);
    doc.fontSize(8).fillColor('#6d665c').text(`Generated UTC: ${new Date().toISOString()}`);
    doc.moveDown(0.75);

    const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const colWidth = usableWidth / Math.max(1, headers.length);

    let y = doc.y;
    doc.fontSize(7.5).fillColor('#141210');
    headers.forEach((h, i) => {
      doc.text(String(h), doc.page.margins.left + i * colWidth, y, {
        width: colWidth - 4,
        ellipsis: true,
        lineBreak: false,
      });
    });
    y += 14;
    doc
      .strokeColor('#d8d2c7')
      .lineWidth(0.75)
      .moveTo(doc.page.margins.left, y)
      .lineTo(doc.page.margins.left + usableWidth, y)
      .stroke();
    y += 6;

    for (const row of rows.slice(0, 1000)) {
      if (y > doc.page.height - doc.page.margins.bottom - 20) {
        doc.addPage();
        y = doc.page.margins.top;
      }
      doc.fontSize(7).fillColor('#2c2823');
      row.forEach((cell, i) => {
        doc.text(sanitizeSpreadsheetCell(cell), doc.page.margins.left + i * colWidth, y, {
          width: colWidth - 4,
          ellipsis: true,
          lineBreak: false,
        });
      });
      y += 12;
      doc
        .strokeColor('#ece8df')
        .lineWidth(0.4)
        .moveTo(doc.page.margins.left, y)
        .lineTo(doc.page.margins.left + usableWidth, y)
        .stroke();
      y += 4;
    }

    doc.end();
  });
}

export type ExportFormat = 'csv' | 'xlsx' | 'excel' | 'pdf';

export function parseExportFormat(raw: unknown): ExportFormat | null {
  if (raw === 'csv' || raw === 'xlsx' || raw === 'excel' || raw === 'pdf') {
    return raw;
  }
  return null;
}

export function sanitizeFilenamePart(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  return cleaned || 'report';
}

export function sendExportReply(
  reply: FastifyReply,
  file: { buffer: Buffer; contentType: string; filename: string },
) {
  const safeName = file.filename.replace(/["\r\n\\/:*?<>|]+/g, '_');
  return reply
    .header('Content-Type', file.contentType)
    .header('Content-Disposition', `attachment; filename="${safeName}"`)
    .header('X-Content-Type-Options', 'nosniff')
    .header('Cache-Control', 'private, no-store')
    .send(file.buffer);
}

export async function buildExportPayload(
  format: ExportFormat,
  filenameBase: string,
  title: string,
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
  const safeBase = sanitizeFilenamePart(filenameBase);
  if (format === 'csv') {
    return {
      buffer: buildSafeCsv(headers, rows),
      contentType: 'text/csv; charset=utf-8',
      filename: `${safeBase}.csv`,
    };
  }
  if (format === 'pdf') {
    return {
      buffer: await buildSafePdf(title, headers, rows),
      contentType: 'application/pdf',
      filename: `${safeBase}.pdf`,
    };
  }
  return {
    buffer: await buildSafeXlsx(headers, rows),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `${safeBase}.xlsx`,
  };
}
