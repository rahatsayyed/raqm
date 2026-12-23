import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { WorkerMessageHandler } from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

// Hermes has no Worker, so pdf.js runs its handler in-process (see patches/pdfjs-dist+4.10.38.patch)
(globalThis as unknown as { pdfjsWorker?: { WorkerMessageHandler: unknown } }).pdfjsWorker = {
  WorkerMessageHandler,
};

export interface PdfCell {
  x: number;
  str: string;
}

export interface PdfLine {
  text: string;
  cells: PdfCell[];
}

export class PdfPasswordError extends Error {
  constructor(readonly incorrect: boolean) {
    super(incorrect ? 'Wrong password' : 'This PDF needs a password');
  }
}

interface PositionedItem extends PdfCell {
  y: number;
}

// Columns are separate text runs, so rows are rebuilt by position, not item order
function linesFromItems(items: PositionedItem[]): PdfLine[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const Y_TOLERANCE = 2;
  const rows: PositionedItem[][] = [];
  for (const item of sorted) {
    const currentRow = rows[rows.length - 1];
    if (currentRow && Math.abs(currentRow[0].y - item.y) <= Y_TOLERANCE) currentRow.push(item);
    else rows.push([item]);
  }
  return rows
    .map((row) => {
      const cells = row.sort((a, b) => a.x - b.x).filter((i) => i.str.trim()).map(({ x, str }) => ({ x, str }));
      return { cells, text: cells.map((c) => c.str).join(' ').replace(/\s+/g, ' ').trim() };
    })
    .filter((line) => line.text);
}

export async function extractPdfLines(data: Uint8Array, password?: string): Promise<PdfLine[]> {
  let doc;
  try {
    // pdf.js may take ownership of the buffer, and a password retry needs it again
    doc = await pdfjsLib.getDocument({ data: data.slice(), password, isEvalSupported: false, useWorkerFetch: false }).promise;
  } catch (e) {
    const err = e as { name?: string; code?: number };
    if (err?.name === 'PasswordException') throw new PdfPasswordError(err.code === 2);
    throw e;
  }
  const lines: PdfLine[] = [];
  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();
    const items = (content.items as Array<{ str?: string; transform: number[] }>)
      .filter((item): item is { str: string; transform: number[] } => typeof item.str === 'string')
      .map((item) => ({ x: item.transform[4], y: item.transform[5], str: item.str }));
    lines.push(...linesFromItems(items));
  }
  return lines;
}
