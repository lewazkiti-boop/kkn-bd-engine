// The signed proposal letter, built on the phone as a PDF. The layout follows KKN's own demand letters
// (KKN Recoveries): full KKN letterhead on every page, TeX Gyre Adventor (the free match for the Century Gothic
// of the letterhead), Our Ref and Date on one line, the addressee with the town in bold capitals, the channel on
// the right, Attention, Re with a rule, justified body, Yours faithfully and the signature.
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

const A4 = [595.28, 841.89];
const ML = 66, MR = 66, SIZE = 10.5, TOP = 128, BOTTOM = 84;
const W = A4[0] - ML - MR, R = A4[0] - MR;
const INK = rgb(0.1, 0.1, 0.1), GREY = rgb(0.38, 0.38, 0.4), LINE = rgb(0.6, 0.6, 0.6), SHADE = rgb(0.93, 0.93, 0.93);

// The font carries Western and Central European letters; anything else is dropped rather than printed as a box.
export const safe = (s) => String(s ?? "").replace(/[\u00a0\t\u2009\u202f]/g, " ").replace(/[\u2011\u2212]/g, "-").replace(/\r/g, "")
  .replace(/[^\n\x20-\x7E\xA1-\u017F\u2013\u2014\u2018\u2019\u201C\u201D\u2026\u2022\u20AC]/g, "");
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");

let assetCache = null;
/** Fetch the letterhead and the letter font once. Throws if they can't be loaded. */
export async function loadLetterAssets() {
  if (assetCache) return assetCache;
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u); return new Uint8Array(await r.arrayBuffer()); };
  const [r, b, i, bi, letterheadPdf] = await Promise.all([
    get("/fonts/texgyreadventor-regular.ttf"), get("/fonts/texgyreadventor-bold.ttf"), get("/fonts/texgyreadventor-italic.ttf"),
    get("/fonts/texgyreadventor-bolditalic.ttf"), get("/letterhead-kkn.pdf"),
  ]);
  assetCache = { fonts: { r, b, i, bi }, letterheadPdf };
  return assetCache;
}

/**
 * input: { date (YYYY-MM-DD), ref, recipient[], town, channel, attention, subject, body, engagements[],
 *          signoffName, titles, contact, signatureBytes, letterheadImageBytes (optional override) }
 * assets: from loadLetterAssets(). Returns the PDF as a Uint8Array.
 */
export async function buildLetterPdf(input, assets) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const F = {
    r: await doc.embedFont(assets.fonts.r, { subset: true }), b: await doc.embedFont(assets.fonts.b, { subset: true }),
    i: await doc.embedFont(assets.fonts.i, { subset: true }), bi: await doc.embedFont(assets.fonts.bi, { subset: true }),
  };
  let lhPage = null; let lhImage = null;
  if (input.letterheadImageBytes) {
    const u8 = new Uint8Array(input.letterheadImageBytes);
    try {
      if (u8[0] === 0x25 && u8[1] === 0x50) [lhPage] = await doc.embedPdf(u8, [0]);   // a PDF letterhead: its first page
      else lhImage = u8[0] === 0x89 ? await doc.embedPng(u8) : await doc.embedJpg(u8);
    } catch { lhImage = null; lhPage = null; }
  }
  if (!lhImage && !lhPage) [lhPage] = await doc.embedPdf(assets.letterheadPdf, [0]);
  const signature = input.signatureBytes ? await (async () => { const u8 = new Uint8Array(input.signatureBytes); try { return u8[0] === 0x89 ? await doc.embedPng(u8) : await doc.embedJpg(u8); } catch { return null; } })() : null;

  const P = { n: 0, y: 0, p: null };
  const add = () => {
    P.p = doc.addPage(A4); P.n += 1;
    if (lhImage) P.p.drawImage(lhImage, { x: 0, y: 0, width: A4[0], height: A4[1] });
    else P.p.drawPage(lhPage, { x: 0, y: 0, width: A4[0], height: A4[1] });
    P.y = A4[1] - TOP;
    if (P.n > 1 && input.ref) { text(`${input.ref} · continued`, ML, { size: 8.5, color: GREY }); P.y -= 20; }
  };
  const need = (h) => { if (P.y - h < BOTTOM) add(); };
  function text(t, x, { size = SIZE, font = F.r, underline = false, color = INK } = {}) {
    t = safe(t); const w = font.widthOfTextAtSize(t, size);
    P.p.drawText(t, { x, y: P.y - size, size, font, color });
    if (underline) P.p.drawLine({ start: { x, y: P.y - size - 1.6 }, end: { x: x + w, y: P.y - size - 1.6 }, thickness: 0.7, color });
    return w;
  }
  const right = (t, opt = {}) => text(t, R - (opt.font || F.r).widthOfTextAtSize(safe(t), opt.size || SIZE), opt);
  const line = (h = SIZE * 1.32) => { P.y -= h; };
  const words = (html) => safe(html).replace(/\n/g, " ").split(/\s+/).filter(Boolean);
  // A wrapped paragraph, justified like KKN's letters unless told otherwise.
  function para(t, { size = SIZE, gap = 8, font = F.r, x0 = ML, width = W, justify = true, color = INK, underline = false } = {}) {
    const ws = words(t); const space = F.r.widthOfTextAtSize(" ", size), lead = size * 1.36; const L = []; let ln = []; let lw = 0;
    ws.forEach((w) => {
      const ww = font.widthOfTextAtSize(w, size);
      if (ln.length && lw + space + ww > width) { L.push([ln, lw, false]); ln = []; lw = 0; }
      lw += (ln.length ? space : 0) + ww; ln.push(w);
    });
    if (ln.length) L.push([ln, lw, true]);
    L.forEach(([wl, w0, hard]) => {
      need(lead);
      const extra = justify && !hard && wl.length > 1 ? (width - w0) / (wl.length - 1) : 0;
      let x = x0; const base = P.y - size;
      wl.forEach((w, i) => { if (i) x += space + extra; const ww = font.widthOfTextAtSize(w, size); P.p.drawText(w, { x, y: base, size, font, color });
        if (underline) P.p.drawLine({ start: { x, y: base - 1.6 }, end: { x: x + ww, y: base - 1.6 }, thickness: 0.6, color }); x += ww; });
      P.y -= lead;
    });
    P.y -= gap;
  }
  // A table with a shaded header row and ruled cells.
  function table(head, rows, widths) {
    const n = head.length, s = 9.5, lead = s * 1.3, pad = 5; const wid = widths.map((f) => f * W);
    const xs = wid.reduce((a, w) => [...a, a.at(-1) + w], [ML]);
    const cellLines = (t, c, font) => { const out = []; let ln = ""; const sp = F.r.widthOfTextAtSize(" ", s);
      words(t).forEach((w) => { const test = ln ? `${ln} ${w}` : w; if (ln && font.widthOfTextAtSize(test, s) > wid[c] - 2 * pad) { out.push(ln); ln = w; } else ln = test; }); void sp;
      if (ln) out.push(ln); return out.length ? out : [""]; };
    const row = (cells, { bold = false, fill = null } = {}) => {
      const font = bold ? F.b : F.r; const L = cells.map((t, c) => cellLines(t, c, font));
      const h = Math.max(...L.map((l) => l.length)) * lead + 2 * pad - 2;
      if (P.y - h < BOTTOM) { add(); if (!bold) row(head, { bold: true, fill: SHADE }); }
      const top = P.y;
      if (fill) P.p.drawRectangle({ x: ML, y: top - h, width: W, height: h, color: fill });
      P.p.drawRectangle({ x: ML, y: top - h, width: W, height: h, borderColor: LINE, borderWidth: 0.6 });
      xs.slice(1, -1).forEach((x) => P.p.drawLine({ start: { x, y: top }, end: { x, y: top - h }, thickness: 0.6, color: LINE }));
      L.forEach((ls, c) => ls.forEach((t, li) => P.p.drawText(t, { x: xs[c] + pad, y: top - pad - s - li * lead + 2, size: s, font, color: INK })));
      P.y -= h;
    };
    row(head, { bold: true, fill: SHADE }); rows.forEach((r) => row(r)); P.y -= 12; void n;
  }

  add();
  // Our Ref on the left, Date on the right
  if (input.ref) { const w = text("Our Ref: ", ML, { font: F.bi }); text(input.ref, ML + w); }
  const d = new Date(`${input.date}T12:00:00Z`);
  const day = d.getUTCDate(); const suf = ordinal(day).slice(-2); const rest = ` ${d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}`;
  const dw = F.bi.widthOfTextAtSize("Date: ", SIZE), nw = F.r.widthOfTextAtSize(String(day), SIZE), sw = F.r.widthOfTextAtSize(suf, SIZE * 0.62), rw = F.r.widthOfTextAtSize(rest, SIZE);
  let dx = R - dw - nw - sw - rw; text("Date: ", dx, { font: F.bi }); dx += dw; text(String(day), dx); dx += nw;
  P.p.drawText(suf, { x: dx, y: P.y - SIZE + SIZE * 0.38, size: SIZE * 0.62, font: F.r, color: INK }); text(rest, dx + sw);
  line(SIZE * 2.6);

  // The addressee: name in bold, address lines, the town in bold capitals
  const rec = (input.recipient || []).filter(Boolean);
  if (rec.length) { para(rec[0], { font: F.b, gap: 0, justify: false, width: W * 0.7 }); rec.slice(1).forEach((l) => { text(l, ML); line(); }); }
  if (input.town) { text(String(input.town).toUpperCase(), ML, { font: F.b, underline: true }); line(); }
  if (input.channel) { line(SIZE * 0.3); right(input.channel, { font: F.b }); line(); }
  line(SIZE * 0.9);
  if (input.attention) { let w = text("Attention", ML, { font: F.i }); w += text(": ", ML + w, { font: F.b }); text(input.attention, ML + w, { font: F.b, underline: true }); line(SIZE * 2.4); }
  text("Dear Sir/Madam,", ML); line(SIZE * 2.4);

  // Re: bold, hanging under itself, then a rule across the page
  need(SIZE * 5); text("Re:", ML, { font: F.b }); para(input.subject, { font: F.b, x0: ML + 30, width: W - 30, justify: false, gap: 0 });
  P.p.drawLine({ start: { x: ML, y: P.y - 2 }, end: { x: R, y: P.y - 2 }, thickness: 0.8, color: INK }); P.y -= 14;

  String(input.body || "").split(/\n{2,}/).filter((s) => s.trim()).forEach((b) => para(b));

  const engs = (input.engagements || []).slice(0, 3);
  if (engs.length) {
    para("Some of my recent speaking engagements are set out below.", { gap: 6 });
    need(60);
    table(["Event", "Date", "Role / topic"], engs.map((e) => [e.title, e.date ? String(e.date).slice(0, 7) : "", [e.role, e.topic].filter(Boolean).join(": ")]), [0.42, 0.14, 0.44]);
    const q = engs.find((e) => e.testimonial?.quote?.trim());
    if (q) para(`"${q.testimonial.quote.trim()}"${q.testimonial.by ? ` - ${q.testimonial.by}` : ""}`, { font: F.i, color: GREY, gap: 8 });
  }

  need(130);
  text("Yours faithfully,", ML); line(SIZE * 1.4);
  if (signature) {
    const h = 48; const w = Math.min(150, (signature.width / signature.height) * h);
    need(h + 4); P.p.drawImage(signature, { x: ML, y: P.y - h + 6, width: w, height: h }); P.y -= h + 4;
  } else P.y -= 34;
  para(input.signoffName || "", { font: F.b, gap: 0, justify: false });
  String(input.titles || "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3).forEach((l) => para(l, { size: 9.5, gap: 0, justify: false, color: GREY }));
  if (input.contact) para(input.contact, { size: 9.5, gap: 0, justify: false, color: GREY });
  doc.setTitle(safe(input.subject || "Proposal letter")); doc.setAuthor(safe(input.signoffName || "")); doc.setProducer("Bidi");
  return doc.save();
}
