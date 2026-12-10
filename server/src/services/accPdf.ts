import { printSafePdf } from "./printSafePdf";
import PDFDocument from "pdfkit";
import type PDFKit from "pdfkit";
import { format } from "date-fns";
import { COLORS, FONT, drawBabuLogo, drawWordmarkText, money, registerFonts, shop } from "./pdf";

/**
 * One table-report renderer for every accessories-shop PDF (stock, sales,
 * dues, statements, suppliers, analytics, wholesale bill). Callers describe
 * the report; this file owns the look: shop header, summary boxes, tables
 * with group headings and subtotals, page breaks and footers.
 */

export type PdfCol = {
  key: string;
  label: string;
  /** Relative width; columns are stretched to the page. */
  width: number;
  align?: "left" | "right" | "center";
  /** Print the text as typed (no Title Case), e.g. "iPhone 15". */
  keepCase?: boolean;
  /** An empty box to fill in with a pen (e.g. a price). */
  writeIn?: boolean;
};

export type PdfRow = {
  cells: Record<string, string>;
  /** Small grey second line under a cell. */
  sub?: Record<string, string>;
  /** Text colour per cell. */
  color?: Record<string, string>;
  /** group: a heading row across the table; subtotal: bold tinted row. */
  kind?: "row" | "group" | "subtotal" | "blank";
};

export type PdfSection = {
  heading?: string;
  columns: PdfCol[];
  rows: PdfRow[];
  /** Bold footer row of the table. */
  total?: Record<string, string>;
  empty?: string;
  /** With twoUp reports: always use the full page width for this table. */
  full?: boolean;
};

export type PdfReport = {
  title: string;
  subtitle?: string;
  landscape?: boolean;
  /** Label/value pairs in a box under the header (customer details…). */
  info?: Array<{ label: string; value: string }>;
  summary?: Array<{ label: string; value: string; tone?: "green" | "red" | "amber" | "blue" }>;
  sections: PdfSection[];
  /** Lines under the last table (terms, notes, signature…). */
  notes?: string[];
  footNote?: string;
  /** Put small tables two side by side (e.g. cover boxes). */
  twoUp?: boolean;
  /** Spreadsheet look: dark text, bold headings, light lines round every cell. */
  grid?: boolean;
};

export const PDF_TONE = {
  green: "#0B7A5B",
  red: "#B42318",
  amber: "#B45309",
  blue: "#1D4ED8",
} as const;

const TONE_FILL: Record<string, string> = {
  green: "#E7F8F1",
  red: "#FDECEC",
  amber: "#FFF7E6",
  blue: "#EAF2FF",
};

const M = 28;

/** Set while a `grid` report is drawn (drawing is synchronous). */
let GRID = false;
const GRID_LINE = "#C5CBD5";
const GRID_INK = "#0B1220";
const GRID_SUB = "#2F3A4D";

/** Light cell borders for one row of the table. */
function gridLines(doc: PDFKit.PDFDocument, y: number, h: number, cols: PdfCol[], W: number) {
  doc.lineWidth(0.6).strokeColor(GRID_LINE);
  doc.rect(M, y, W, h).stroke();
  let x = M;
  for (const col of cols.slice(0, -1)) {
    x += col.width;
    doc.moveTo(x, y).lineTo(x, y + h).stroke();
  }
}
const PAD = 5;
const ROW_H = 26;
const FOOTER_H = 30;

/**
 * Every word starts with a capital letter in the PDFs ("raj mobile, main
 * road" → "Raj Mobile, Main Road"). Letters already in capitals stay.
 */
export function titleCase(text: string) {
  return text.replace(/(^|[\s(/·,&+])(\p{Ll})/gu, (_m, before: string, letter: string) => before + letter.toUpperCase());
}

export function rs(amount: number) {
  return `Rs. ${money(amount)}`;
}

export function pdfDay(date: Date | string | null | undefined) {
  if (!date) return "";
  return format(new Date(date), "dd MMM yyyy");
}

export function renderAccPdf(report: PdfReport): Promise<Buffer> {
  const page = report.landscape ? { width: 841.89, height: 595.28 } : { width: 595.28, height: 841.89 };
  const W = page.width - M * 2;
  const bottom = page.height - FOOTER_H - 6;

  return new Promise((resolve, reject) => {
    GRID = Boolean(report.grid);
    const doc = new PDFDocument({
      size: [page.width, page.height],
      margin: 0,
      bufferPages: true,
      info: { Title: report.title, Author: shop.name },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    registerFonts(doc);

    const newPage = () => {
      doc.addPage({ size: [page.width, page.height], margin: 0 });
      return M;
    };

    let y = drawHeader(doc, report, page.width, W);

    if (report.info?.length) y = drawInfo(doc, y, report.info, W);
    if (report.summary?.length) y = drawSummary(doc, y, report.summary, W);

    const drawSection = (section: PdfSection, width: number, paged: boolean) => {
      const cols = fitColumns(section.columns, width);
      if (paged && y + 60 > bottom) y = newPage();
      if (section.heading) {
        doc.font(FONT.bold).fontSize(GRID ? 11 : 10).fillColor(GRID ? GRID_INK : COLORS.ink).text(section.heading, M, y + 2, { width, lineBreak: false, ellipsis: true });
        y += 18;
      }
      y = drawTableHeader(doc, y, cols, width);
      if (!section.rows.length) {
        doc
          .font(FONT.regular)
          .fontSize(9)
          .fillColor(COLORS.muted)
          .text(section.empty || "Nothing to show.", M, y + 10, { width, align: "center" });
        y += 32;
      }
      let stripe = 0;
      for (const row of section.rows) {
        if (paged && y + rowHeight(row, cols) > bottom) {
          y = newPage();
          y = drawTableHeader(doc, y, cols, width);
        }
        y = drawRow(doc, y, row, cols, width, stripe);
        stripe = row.kind === "group" ? 0 : stripe + 1;
      }
      if (section.total) {
        if (paged && y + 22 > bottom) y = newPage();
        y = drawTotal(doc, y, section.total, cols, width);
      }
      y += 14;
    };

    const GAP = 14;
    const half = (W - GAP) / 2;
    const sections = report.sections;
    for (let i = 0; i < sections.length; i += 1) {
      const left = sections[i];
      const right = sections[i + 1];
      if (!report.twoUp || left.full) {
        drawSection(left, W, true);
        continue;
      }
      let pair = right && !right.full ? [left, right] : [left];
      if (pair.length === 2) {
        // Same number of lines on both sides, so the two totals line up.
        const most = Math.max(pair[0].rows.length, pair[1].rows.length, 1);
        pair = pair.map((sec) => ({
          ...sec,
          rows: [...sec.rows, ...Array.from({ length: most - sec.rows.length }, () => ({ cells: {}, kind: "blank" as const }))],
        }));
      }
      const tallest = Math.max(...pair.map(sectionHeight));
      if (tallest > bottom - M) {
        // Too long to sit side by side on one page: print it full width.
        drawSection(left, W, true);
        continue;
      }
      if (y + tallest > bottom) y = newPage();
      const top = y;
      let end = y;
      pair.forEach((section, n) => {
        y = top;
        doc.save();
        doc.translate(n * (half + GAP), 0);
        drawSection(section, half, false);
        doc.restore();
        end = Math.max(end, y);
      });
      y = end;
      if (pair.length === 2) i += 1;
    }

    if (report.notes?.length) {
      for (const note of report.notes) {
        doc.font(FONT.regular).fontSize(8.5);
        const h = doc.heightOfString(note, { width: W });
        if (y + h > bottom) y = newPage();
        doc.fillColor(GRID ? GRID_SUB : COLORS.muted).text(note, M, y, { width: W });
        y += h + 4;
      }
    }

    drawFooters(doc, page, W, report.footNote);
    doc.end();
  });
}

function sectionHeight(section: PdfSection) {
  let h = (section.heading ? 18 : 0) + 20 + (section.rows.length ? 0 : 32) + (section.total ? 22 : 0) + 14;
  for (const row of section.rows) {
    const hasSub = Boolean(row.sub && Object.values(row.sub).some(Boolean));
    h += row.kind === "group" || row.kind === "subtotal" ? 22 : hasSub ? ROW_H + 2 : 20;
  }
  return h;
}

function fitColumns(cols: PdfCol[], W: number) {
  const total = cols.reduce((sum, col) => sum + col.width, 0) || 1;
  return cols.map((col) => ({ ...col, width: (col.width / total) * W }));
}

function drawHeader(doc: PDFKit.PDFDocument, report: PdfReport, pageWidth: number, W: number) {
  const logo = 36;
  drawBabuLogo(doc, M, 22, logo);
  const x = M + logo + 12;
  const nameW = drawWordmarkText(doc, shop.name.toUpperCase(), x, 19, 17);
  doc
    .font(FONT.bold)
    .fontSize(7.5)
    .fillColor(COLORS.accent)
    .text("ACCESSORIES", x + nameW + 6, 27, { lineBreak: false });
  doc
    .font(FONT.regular)
    .fontSize(8)
    .fillColor(COLORS.muted)
    .text(shop.address, x, 42, { lineBreak: false })
    .text(`Ph: ${shop.phone}`, x, 52, { lineBreak: false });

  const rightW = Math.min(W * 0.48, 300);
  doc
    .font(FONT.bold)
    .fontSize(13)
    .fillColor(COLORS.ink)
    .text(report.title.toUpperCase(), M + W - rightW, 22, { width: rightW, align: "right", characterSpacing: 0.4 });
  doc
    .font(FONT.regular)
    .fontSize(8)
    .fillColor(COLORS.muted)
    .text(report.subtitle || `As of ${pdfDay(new Date())}`, M + W - rightW, 42, { width: rightW, align: "right" });

  doc.moveTo(M, 70).lineTo(pageWidth - M, 70).strokeColor(COLORS.slate).lineWidth(1).stroke();
  return 82;
}

function drawInfo(doc: PDFKit.PDFDocument, y: number, info: Array<{ label: string; value: string }>, W: number) {
  const perRow = 3;
  const rows = Math.ceil(info.length / perRow);
  const h = rows * 26 + 10;
  doc.roundedRect(M, y, W, h, 8).fill("#F4F6FB");
  const cw = W / perRow;
  info.forEach((item, i) => {
    const cx = M + (i % perRow) * cw + 10;
    const cy = y + 6 + Math.floor(i / perRow) * 26;
    doc.font(FONT.medium).fontSize(7).fillColor(COLORS.muted).text(item.label.toUpperCase(), cx, cy, {
      width: cw - 20,
      lineBreak: false,
      characterSpacing: 0.4,
    });
    doc.font(FONT.semibold).fontSize(9).fillColor(COLORS.ink).text(titleCase(item.value) || "—", cx, cy + 10, {
      width: cw - 20,
      lineBreak: false,
      ellipsis: true,
    });
  });
  return y + h + 10;
}

function drawSummary(doc: PDFKit.PDFDocument, y: number, boxes: NonNullable<PdfReport["summary"]>, W: number) {
  const perRow = Math.min(boxes.length, 5);
  const gap = 8;
  const bw = (W - gap * (perRow - 1)) / perRow;
  boxes.forEach((box, i) => {
    const bx = M + (i % perRow) * (bw + gap);
    const by = y + Math.floor(i / perRow) * 50;
    doc.roundedRect(bx, by, bw, 42, 8).fill(box.tone ? TONE_FILL[box.tone] : "#F4F6FB");
    doc.font(FONT.medium).fontSize(7).fillColor(COLORS.muted).text(box.label.toUpperCase(), bx + 9, by + 8, {
      width: bw - 18,
      characterSpacing: 0.4,
      lineBreak: false,
      ellipsis: true,
    });
    // Shrink long values to fit the box instead of wrapping.
    let size = 11.5;
    doc.font(FONT.bold).fontSize(size);
    while (size > 7 && doc.widthOfString(box.value) > bw - 18) {
      size -= 0.5;
      doc.fontSize(size);
    }
    doc
      .fillColor(box.tone ? PDF_TONE[box.tone] : COLORS.ink)
      .text(box.value, bx + 9, by + 21, { width: bw - 18, lineBreak: false });
  });
  return y + Math.ceil(boxes.length / perRow) * 50 + 6;
}

function drawTableHeader(doc: PDFKit.PDFDocument, y: number, cols: PdfCol[], W: number) {
  doc.rect(M, y, W, 20).fill(COLORS.slate);
  let x = M;
  doc.font(GRID ? FONT.bold : FONT.semibold).fontSize(GRID ? 8.2 : 7.5).fillColor(COLORS.white);
  for (const col of cols) {
    doc.text(col.label, x + PAD, y + 6.5, { width: col.width - PAD * 2, align: col.align || "left", lineBreak: false });
    x += col.width;
  }
  if (GRID) {
    doc.lineWidth(0.6).strokeColor("#6D7BA8");
    let cx = M;
    for (const col of cols.slice(0, -1)) {
      cx += col.width;
      doc.moveTo(cx, y).lineTo(cx, y + 20).stroke();
    }
  }
  return y + 20;
}

/** Rows with a write-in box are taller, so there is room for handwriting. */
function rowHeight(row: PdfRow, cols: PdfCol[]) {
  if (row.kind === "group") return 22;
  if (cols.some((c) => c.writeIn) && row.kind !== "blank") return 36;
  return row.sub && Object.values(row.sub).some(Boolean) ? ROW_H + 2 : 20;
}

function drawRow(doc: PDFKit.PDFDocument, y: number, row: PdfRow, cols: PdfCol[], W: number, stripe: number) {
  if (row.kind === "group") {
    const h = 22;
    doc.rect(M, y, W, h).fill(COLORS.accentSoft);
    const text = titleCase(Object.values(row.cells).filter(Boolean).join("   ·   "));
    doc.font(FONT.bold).fontSize(GRID ? 9.2 : 8.5).fillColor(GRID ? GRID_INK : COLORS.slate).text(text, M + PAD, y + 7, {
      width: W - PAD * 2,
      lineBreak: false,
      ellipsis: true,
    });
    if (GRID) doc.lineWidth(0.6).strokeColor(GRID_LINE).rect(M, y, W, h).stroke();
    return y + h;
  }
  if (row.kind === "subtotal") return drawTotal(doc, y, row.cells, cols, W, "#EEF2F8");

  const hasSub = Boolean(row.sub && Object.values(row.sub).some(Boolean));
  const h = rowHeight(row, cols);
  if (stripe % 2 === 1) doc.rect(M, y, W, h).fill("#F8FAFD");
  if (row.kind === "blank") {
    // Filler so tables printed side by side end at the same line.
    doc.moveTo(M, y + h).lineTo(M + W, y + h).strokeColor("#E6EAF1").lineWidth(0.5).stroke();
    return y + h;
  }
  const tall = h > ROW_H + 2;
  let x = M;
  for (const col of cols) {
    const w = col.width - PAD * 2;
    if (col.writeIn) {
      // Blank box to write in by hand.
      doc.roundedRect(x + 4, y + 5, col.width - 8, h - 10, 4).lineWidth(0.8).strokeColor("#9AA4B5").stroke();
      doc.font(FONT.regular).fontSize(6.5).fillColor("#9AA4B5").text("Rs.", x + 8, y + h - 14, { lineBreak: false });
      x += col.width;
      continue;
    }
    const raw = row.cells[col.key] ?? "";
    const text = col.keepCase ? raw : titleCase(raw);
    doc
      .font(col === cols[0] || col.key === "name" ? (GRID ? FONT.bold : FONT.semibold) : GRID ? FONT.medium : FONT.regular)
      .fontSize(GRID ? 8.4 : 8)
      .fillColor(row.color?.[col.key] || (GRID ? GRID_INK : COLORS.ink))
      .text(text || "—", x + PAD, y + (tall ? 10 : 6), { width: w, height: 10, align: col.align || "left", lineBreak: false, ellipsis: true });
    const sub = row.sub?.[col.key];
    if (sub) {
      doc.font(GRID ? FONT.medium : FONT.regular).fontSize(6.8).fillColor(GRID ? GRID_SUB : COLORS.muted).text(titleCase(sub), x + PAD, y + (tall ? 21 : 16), {
        width: w,
        height: 9,
        align: col.align || "left",
        lineBreak: false,
        ellipsis: true,
      });
    }
    x += col.width;
  }
  if (GRID) gridLines(doc, y, h, cols, W);
  else doc.moveTo(M, y + h).lineTo(M + W, y + h).strokeColor("#E6EAF1").lineWidth(0.5).stroke();
  return y + h;
}

function drawTotal(
  doc: PDFKit.PDFDocument,
  y: number,
  cells: Record<string, string>,
  cols: PdfCol[],
  W: number,
  fill: string = COLORS.accentSoft,
) {
  const h = 22;
  doc.rect(M, y, W, h).fill(fill);
  let x = M;
  doc.font(FONT.bold).fontSize(GRID ? 8.8 : 8.2).fillColor(GRID ? GRID_INK : COLORS.ink);
  for (const col of cols) {
    const text = cells[col.key];
    if (text) {
      doc.text(text, x + PAD, y + 7, { width: col.width - PAD * 2, align: col.align || "left", lineBreak: false, ellipsis: true });
    }
    x += col.width;
  }
  if (GRID) gridLines(doc, y, h, cols, W);
  return y + h;
}

function drawFooters(doc: PDFKit.PDFDocument, page: { width: number; height: number }, W: number, note?: string) {
  const range = doc.bufferedPageRange();
  const generated = format(new Date(), "dd MMM yyyy, h:mm a");
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const y = page.height - FOOTER_H + 8;
    doc.moveTo(M, y - 6).lineTo(page.width - M, y - 6).strokeColor("#E6EAF1").lineWidth(0.5).stroke();
    doc.font(FONT.regular).fontSize(7.5).fillColor(COLORS.muted);
    if (note) doc.text(note, M, y, { width: W - 190, lineBreak: false, ellipsis: true });
    doc.text(`Generated ${generated}  ·  Page ${i - range.start + 1} of ${range.count}`, M, y, {
      width: W,
      align: "right",
      lineBreak: false,
    });
  }
}

/**
 * Send a PDF. `?print=1` (Share / Print on a phone) sends the image-only
 * copy, which printer apps like Canon PRINT can open; downloads stay vector.
 */
export async function sendPdf(res: import("express").Response, pdf: Buffer, filename: string) {
  const forPrint = res.req?.query?.print === "1";
  const out = forPrint ? await printSafePdf(pdf) : pdf;
  if (res.headersSent) return;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `${forPrint ? "inline" : "attachment"}; filename="${filename}"`);
  res.send(out);
}
