// Builds the one-page (or two-page) signed proposal letter as a PDF, entirely on the phone.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const A4 = [595.28, 841.89];
const MARGIN_X = 62;
// Replace anything the standard PDF font cannot draw.
const clean = (t) => String(t ?? "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");

function wrap(text, font, size, width) {
  const out = [];
  clean(text).split("\n").forEach((para) => {
    if (!para.trim()) { out.push(""); return; }
    let line = "";
    para.split(/\s+/).forEach((word) => {
      const test = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(test, size) <= width) line = test;
      else { if (line) out.push(line); line = word; }
    });
    if (line) out.push(line);
  });
  return out;
}

async function embedImage(pdf, bytes) {
  if (!bytes) return null;
  const u8 = new Uint8Array(bytes);
  try { return u8[0] === 0x89 ? await pdf.embedPng(u8) : await pdf.embedJpg(u8); } catch { return null; }
}

/**
 * input: { date, recipient[], subject, body, engagements[], signoffName, titles, contact,
 *          signatureBytes, letterheadBytes }
 * Returns a Uint8Array holding the PDF.
 */
export async function buildLetterPdf(input) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const letterhead = await embedImage(pdf, input.letterheadBytes);
  const signature = await embedImage(pdf, input.signatureBytes);
  const ink = rgb(0.1, 0.12, 0.16);
  const grey = rgb(0.38, 0.4, 0.45);
  const contentW = A4[0] - MARGIN_X * 2;

  // A tall image is treated as a full-page letterhead; a wide one as a banner across the top.
  const fullPage = letterhead && letterhead.height / letterhead.width > 1.2;
  let topY = A4[1] - 60; let bottomY = 60;
  let page;
  const newPage = () => {
    page = pdf.addPage(A4);
    if (letterhead && fullPage) { page.drawImage(letterhead, { x: 0, y: 0, width: A4[0], height: A4[1] }); topY = A4[1] - 135; bottomY = 95; return A4[1] - 135; }
    if (letterhead) {
      const h = (letterhead.height / letterhead.width) * A4[0];
      if (pdf.getPageCount() === 1) { page.drawImage(letterhead, { x: 0, y: A4[1] - h, width: A4[0], height: h }); return A4[1] - h - 36; }
      return A4[1] - 60;
    }
    return A4[1] - 60;
  };
  let y = newPage();
  if (!letterhead) {
    // Plain header from the sender's own details.
    page.drawText(clean(input.signoffName || ""), { x: MARGIN_X, y, size: 15, font: bold, color: ink }); y -= 17;
    clean(input.titles || "").split("\n").filter(Boolean).slice(0, 3).forEach((l) => { page.drawText(l, { x: MARGIN_X, y, size: 9.5, font, color: grey }); y -= 12; });
    page.drawLine({ start: { x: MARGIN_X, y: y - 4 }, end: { x: A4[0] - MARGIN_X, y: y - 4 }, thickness: 0.7, color: grey }); y -= 28;
  }
  const need = (h) => { if (y - h < bottomY) { y = newPage(); } };
  const para = (text, { f = font, size = 10.5, gap = 8, color = ink, indent = 0, lead = 15 } = {}) => {
    wrap(text, f, size, contentW - indent).forEach((l) => { need(lead); if (l) page.drawText(l, { x: MARGIN_X + indent, y, size, font: f, color }); y -= lead; });
    y -= gap;
  };

  para(input.date, { gap: 10 });
  (input.recipient || []).filter(Boolean).forEach((l) => para(l, { gap: 0, lead: 14 }));
  y -= 10;
  para(input.subject, { f: bold, size: 11, gap: 10 });
  String(input.body || "").split(/\n{2,}/).filter((s) => s.trim()).forEach((b) => para(b, { gap: 9 }));

  const engs = (input.engagements || []).slice(0, 3);
  if (engs.length) {
    para("Recent engagements", { f: bold, size: 10.5, gap: 4 });
    engs.forEach((e) => para(`- ${e.title}${e.date ? ` (${String(e.date).slice(0, 4)})` : ""}, ${e.role}${e.topic ? `: ${e.topic}` : ""}`, { size: 10, gap: 2, lead: 13.5, indent: 6 }));
    const q = engs.find((e) => e.testimonial?.quote?.trim());
    if (q) para(`"${q.testimonial.quote.trim()}"${q.testimonial.by ? ` - ${q.testimonial.by}` : ""}`, { f: italic, size: 10, gap: 8, indent: 6, color: grey });
    else y -= 6;
  }

  need(120);
  para("Yours sincerely,", { gap: 4 });
  if (signature) {
    const h = 46; const w = Math.min(150, (signature.width / signature.height) * h);
    need(h + 4); page.drawImage(signature, { x: MARGIN_X, y: y - h + 6, width: w, height: h }); y -= h + 4;
  } else y -= 30;
  para(input.signoffName || "", { f: bold, gap: 0, lead: 14 });
  clean(input.titles || "").split("\n").filter(Boolean).slice(0, 3).forEach((l) => para(l, { size: 9.5, gap: 0, lead: 12.5, color: grey }));
  if (input.contact) para(input.contact, { size: 9.5, gap: 0, lead: 12.5, color: grey });
  return pdf.save();
}
