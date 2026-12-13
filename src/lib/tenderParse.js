import { findDates } from "./eventParse";

const clip = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const clipLines = (v, n) => String(v ?? "").split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n").slice(0, n);

/** Whitelist and tidy anything that comes from the pattern reader or the AI before it reaches the form. */
export function cleanTenderFields(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const out = {};
  const kind = String(r.kind || "").toLowerCase();
  if (kind === "tender" || kind === "empanelment") out.kind = kind;
  const title = clip(r.title, 200); if (title) out.title = title;
  const entity = clip(r.procuringEntity, 160); if (entity) out.procuringEntity = entity;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(r.deadline || "")) && !Number.isNaN(Date.parse(`${r.deadline}T00:00:00Z`))) out.deadline = r.deadline;
  const contact = clip(r.contact, 120); if (contact) out.contact = contact;
  const position = clip(r.position, 120); if (position) out.position = position;
  const email = clip(r.contactEmail, 160); if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) out.contactEmail = email.toLowerCase();
  const phone = clip(r.contactPhone, 30); if (/^[+\d][\d\s().-]{6,}$/.test(phone)) out.contactPhone = phone;
  const value = Number(String(r.estimatedValue ?? "").replace(/[^\d.]/g, ""));
  if (Number.isFinite(value) && value > 0 && value < 1e12) out.estimatedValue = String(Math.round(value));
  const notes = clipLines(r.notes, 1500); if (notes) out.notes = notes;
  return out;
}

const KEY_WORDS = /(closing|close|deadline|submission|submit|not later than|on or before|due)/i;

function timeNear(text) {
  const m = text.match(/\b(\d{1,2})[:.](\d{2})\s*(a\.?m\.?|p\.?m\.?|hrs|hours)?/i) || text.match(/\b(\d{1,2})\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (!m) return "";
  let h = Number(m[1]); const min = m[2] && /^\d{2}$/.test(m[2]) ? m[2] : "00";
  const ap = (m[3] || m[2] || "").toLowerCase();
  if (/^p/.test(ap) && h < 12) h += 12;
  if (/^a/.test(ap) && h === 12) h = 0;
  return h < 24 ? `${String(h).padStart(2, "0")}:${min}` : "";
}

/** Reads the usual shape of a Kenyan tender notice without any AI. Best effort: the user checks it. */
export function parseTenderLocal(text) {
  const t = String(text || "").slice(0, 60000).replace(/\r/g, "");
  const flat = t.replace(/\s+/g, " ");
  const out = {};
  const num = flat.match(/(?:tender|rfp|rfq|eoi|reference|ref)\s*(?:no\.?|number|ref\.?|#)\s*[:.\-]?\s*([A-Z0-9][A-Za-z0-9/._-]{3,45})/i);
  const forMatch = flat.match(/(?:tender|request for (?:proposals?|quotations?|expressions? of interest)|invitation to tender)\s+for\s+(.{10,220}?)(?=\s{2,}|\.\s|\s+(?:tender|ref|closing|deadline|date)\b|$)/i)
    || flat.match(/((?:provision|supply|engagement|procurement|pre-?qualification|empanelment)\s+of\s+.{8,200}?)(?=\.\s|\s+(?:tender|ref|closing|deadline)\b|$)/i);
  const lineTitle = t.match(/^[^\n]*?(?:tender|request for (?:proposals?|quotations?|expressions? of interest)|invitation to tender)\s+for\s+([^\n]{10,240})$/im);
  const titleSrc = lineTitle ? [null, lineTitle[1].replace(/[.\s]+$/, "")] : forMatch;
  if (titleSrc) out.title = titleSrc[1].replace(/^[\s:–-]+/, "").replace(/\b(\w)(\w*)\b/g, (w, a, b) => (w === w.toUpperCase() && w.length > 3 ? a + b.toLowerCase() : w));
  if (out.title) out.title = out.title.replace(/\s+(?:Procuring Entity|Tender No|Closing|Deadline|Interested)\b.*$/i, "").slice(0, 200);
  if (/pre-?qualification|empanelment|panel of|framework agreement/i.test(flat)) out.kind = "empanelment"; else out.kind = "tender";
  const lineEntity = t.match(/^\s*(?:procuring entity|procuring organi[sz]ation|client|employer)\s*[:\-]\s*([^\n]{4,110})$/im);
  const named = flat.match(/\b(County (?:Government|Assembly|Public Service Board) of [A-Z][a-z]+(?: [A-Z][a-z]+)?|(?:Kenya|National|Nairobi|Mombasa)\s[A-Z][A-Za-z&]*(?:\s[A-Z][A-Za-z&]*){0,4}\s(?:Authority|Commission|Corporation|Board|Service|Company|Limited|Ltd|Council|Fund|Bank)|(?:Ministry|State Department) of [A-Z][A-Za-z&]*(?:\s[A-Za-z&]+){0,4}|[A-Z][A-Za-z&]*(?:\s[A-Z][A-Za-z&]*){0,3}\sUniversity(?: of [A-Z][a-z]+)?)/);
  const entity = (lineEntity && lineEntity[1]) || (named && named[1]);
  if (entity) out.procuringEntity = entity.trim().replace(/[.\s]+$/, "");
  // Closing date: the first date in a sentence about closing or submitting (never a meeting or clarification date).
  const order = [/closing date|date of closing|deadline|closes? on|closing/gi, /on or before|not later than/gi, /submi(?:t|ssion)/gi];
  const notClosing = /pre-?bid|site visit|clarification|meeting|opening/i;
  search: for (const re of order) {
    for (const m of flat.matchAll(re)) {
      const win = flat.slice(m.index, m.index + 220);
      const sentence = win.split(/\.\s+(?=[A-Z])/)[0];
      if (notClosing.test(flat.slice(Math.max(0, m.index - 60), m.index + sentence.length))) continue;
      let date = findDates(sentence).startDate;
      if (!date) {
        const n = sentence.match(/(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
        if (n && +n[2] >= 1 && +n[2] <= 12 && +n[1] >= 1 && +n[1] <= 31) date = `${n[3]}-${String(n[2]).padStart(2, "0")}-${String(n[1]).padStart(2, "0")}`;
      }
      if (date) { out.deadline = date; const tm = timeNear(win); if (tm) out.closingTime = tm; break search; }
    }
  }
  const email = flat.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/);
  if (email) out.contactEmail = email[0];
  const phone = flat.match(/(?:\+\d{1,3}[\s().-]*)?(?:\(?0\d{2,3}\)?[\s.-]*)?\d{3}[\s.-]?\d{3,4}[\s.-]?\d{0,4}/g)?.find((x) => x.replace(/\D/g, "").length >= 9 && /^(?:\+|0)/.test(x.trim()));
  if (phone) out.contactPhone = phone.trim();
  const contact = flat.match(/(?:[Cc]ontact [Pp]erson|[Cc]ontact|[Ee]nquiries (?:to|should be (?:sent|addressed) to)|[Cc]larifications? (?:to|from))\s*[:\-]\s*((?:Mr|Mrs|Ms|Dr|Eng|Prof)\.?\s+)?([A-Z][a-z]+(?:\s[A-Z][a-z]+){1,3})/);
  if (contact) out.contact = `${contact[1] || ""}${contact[2]}`.trim();
  const notes = [];
  if (num) notes.push(`Tender no: ${num[1].replace(/[.,;]+$/, "")}`);
  if (out.closingTime) notes.push(`Closing time: ${out.closingTime}`);
  const security = flat.match(/(?:tender|bid) (?:security|bond|guarantee)[^.]{0,140}\./i); if (security) notes.push(security[0].trim().slice(0, 220));
  const visit = flat.match(/(?:pre-?bid|site) (?:meeting|visit)[^.]{0,140}\./i); if (visit) notes.push(visit[0].trim().slice(0, 220));
  const clar = flat.match(/clarifications?[^.]{0,40}(?:by|before|not later than)[^.]{0,100}\./i); if (clar) notes.push(clar[0].trim().slice(0, 220));
  if (notes.length) out.notes = notes.join("\n");
  delete out.closingTime;
  return out;
}

/** Text of a PDF, read in the browser (nothing is uploaded). Only the first pages are read. */
export async function extractPdfText(file, { maxPages = 40, maxChars = 60000 } = {}) {
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  let text = "";
  const pages = Math.min(doc.numPages, maxPages);
  for (let i = 1; i <= pages && text.length < maxChars; i += 1) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    text += `${content.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("")}\n`;
  }
  try { await doc.destroy(); } catch { /* ignore */ }
  return { text: text.slice(0, maxChars), pages: doc.numPages };
}
