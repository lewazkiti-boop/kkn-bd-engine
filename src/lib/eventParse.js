// Turns pasted event text into the fields of the event form.
// Two readers share one safety net: the AI reader (server) and a pattern reader that works with no key at all.

export const EVENT_TYPE_LIST = ["Conference", "Panel / talk", "Networking", "Webinar", "Court / institutional", "Social", "Other"];
export const EVENT_ROLE_LIST = ["Attending", "Speaking", "Hosting", "Exhibiting"];

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const monthNum = (s) => MONTHS[(s || "").toLowerCase().replace(/\.$/, "").slice(0, s.toLowerCase().startsWith("sept") ? 4 : 3)] || 0;
const iso = (y, m, d) => (m && d >= 1 && d <= 31 && y >= 2000 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : "");
const MON = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";

/** First date or date range found in a line of text → { startDate, endDate }. */
export function findDates(text) {
  const t = text || "";
  let m = t.match(new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:[–—-]|to)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\s+(\\d{4})`, "i"));
  if (m) return { startDate: iso(+m[4], monthNum(m[3]), +m[1]), endDate: iso(+m[4], monthNum(m[3]), +m[2]) };
  m = t.match(new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\s+(\\d{4})\\s*(?:[–—-]|to)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\s+(\\d{4})`, "i"));
  if (m) return { startDate: iso(+m[3], monthNum(m[2]), +m[1]), endDate: iso(+m[6], monthNum(m[5]), +m[4]) };
  m = t.match(new RegExp(`${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:[–—-]|to)\\s*(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, "i"));
  if (m) return { startDate: iso(+m[4], monthNum(m[1]), +m[2]), endDate: iso(+m[4], monthNum(m[1]), +m[3]) };
  m = t.match(new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON},?\\s+(\\d{4})`, "i"));
  if (m) return { startDate: iso(+m[3], monthNum(m[2]), +m[1]), endDate: "" };
  m = t.match(new RegExp(`${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, "i"));
  if (m) return { startDate: iso(+m[3], monthNum(m[1]), +m[2]), endDate: "" };
  return { startDate: "", endDate: "" };
}

const labelled = (text, labels) => {
  const re = new RegExp(`^\\s*(?:[-*•]\\s*)?(?:${labels})\\s*[:：]\\s*(.+)$`, "im");
  const m = (text || "").match(re);
  return m ? m[1].trim() : "";
};

const guessType = (t) => {
  const s = t.toLowerCase();
  if (/webinar|online session|zoom|teams meeting/.test(s)) return "Webinar";
  if (/panel|keynote|fireside|\btalk\b/.test(s) && !/exhibition|conference/.test(s)) return "Panel / talk";
  if (/conference|summit|exhibition|expo|forum|congress|symposium/.test(s)) return "Conference";
  if (/networking|mixer|breakfast|cocktail/.test(s)) return "Networking";
  return "";
};

/** Pattern reader: no AI, no key. Works best on tidy, labelled text. */
export function parseEventLocal(text) {
  const raw = (text || "").replace(/\r/g, "").trim();
  if (!raw) return {};
  const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
  const out = {};
  const first = lines[0].replace(/^\s*(?:#+\s*|\d+[.)]\s*|[-*•]\s*)/, "").replace(/\*\*/g, "").trim();
  if (first && first.length <= 140) out.title = first;
  // The line carrying the date usually also carries the venue ("8–10 April 2027 · KICC, Nairobi").
  const dateLine = lines.find((l) => findDates(l).startDate) || "";
  Object.assign(out, findDates(dateLine || raw));
  if (dateLine) {
    const parts = dateLine.split(/\s[·|•@]\s|\sat\s/i).map((p) => p.trim()).filter(Boolean);
    const venue = parts.find((p) => !findDates(p).startDate && !/^\d{1,2}[:.]\d{2}/.test(p));
    if (venue) out.venue = venue;
  }
  const venueLabel = labelled(raw, "Venue|Location|Where");
  if (venueLabel) out.venue = venueLabel;
  const when = raw.match(/\b(?:at|from|starts?(?: at)?)\s+(\d{1,2})[:.](\d{2})\s*(am|pm)?/i);
  if (when) {
    let h = +when[1];
    if (/pm/i.test(when[3] || "") && h < 12) h += 12;
    if (/am/i.test(when[3] || "") && h === 12) h = 0;
    if (h < 24) out.startTime = `${String(h).padStart(2, "0")}:${when[2]}`;
  }
  const url = raw.match(/https?:\/\/[^\s)>\]]+/i) || raw.match(/\bwww\.[^\s)>\]]+/i);
  if (url) out.link = url[0].replace(/[.,;]+$/, "");
  const email = raw.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  if (email) out.contactEmail = email[0];
  const phones = [...raw.matchAll(/(?:^|[^\d])((?:\+|00)?\d[\d\s().-]{7,17}\d)(?!\d)/g)]
    .map((m) => m[1].trim())
    .filter((p) => p.replace(/\D/g, "").length >= 9 && !findDates(p).startDate);
  const phoneLines = lines.filter((l) => /(?:\+|00)?\d[\d\s().-]{7,}\d/.test(l) && /kenya|phone|tel|call|whatsapp|india|uk|uganda|tanzania|mobile|contact/i.test(l));
  if (phones.length) out.contactPhone = phones[0];
  const organiser = labelled(raw, "Organi[sz]er|Organi[sz]ed by|Hosted by|Host");
  if (organiser) out.contactName = organiser.replace(/\.$/, "");
  const reg = raw.match(new RegExp(`regist(?:er|ration)\\s+(?:by|before|closes?(?:\\s+on)?)\\s+([^.\\n]+)`, "i"));
  if (reg) out.registerBy = findDates(reg[1]).startDate;
  const type = guessType(raw);
  if (type) out.type = type;
  if (/recommended presentation|call for (?:speakers|papers)|speaker application|speaking status|\bspeaker\b|\bspeak at\b|\bpanelist\b/i.test(raw)) out.role = "Speaking";
  // What the person could gain, and everything else worth keeping.
  const meet = labelled(raw, "Who to meet");
  const instr = labelled(raw, "Potential instructions|Opportunities|Potential work");
  const outcomes = [meet && `Who to meet: ${meet}`, instr && `Potential instructions: ${instr}`].filter(Boolean).join("\n");
  if (outcomes) out.outcomesSought = outcomes;
  const noteBits = [];
  const present = labelled(raw, "Recommended presentation");
  if (present) noteBits.push(`Recommended presentation: ${present}`);
  const status = labelled(raw, "Speaking status");
  if (status) noteBits.push(`Speaking status: ${status}`);
  const rest = lines.slice(1).filter((l) => !findDates(l).startDate && !/^(?:[-*•]\s*)?(?:Organi[sz]er|Who to meet|Potential instructions|Recommended presentation|Speaking status|Contacts?|Venue|Location)\b/i.test(l) && !/@|\d{3}[\s-]?\d{3}/.test(l));
  const desc = rest.find((l) => l.length > 40 && !/^(?:A second|Free trade)/i.test(l));
  if (desc) noteBits.unshift(desc);
  const extraPhones = phoneLines.filter((l) => !l.includes(out.contactPhone || "~~")).map((l) => l.replace(/^[^A-Za-z+\d]+/, ""));
  if (extraPhones.length) noteBits.push(`Other contacts: ${extraPhones.join("; ")}`);
  if (noteBits.length) out.notes = noteBits.join("\n");
  return out;
}

const str = (v, max) => (typeof v === "string" ? v.replace(/\s+\n/g, "\n").trim().slice(0, max) : "");
const pick = (v, list) => list.find((x) => x.toLowerCase() === str(v, 40).toLowerCase()) || "";
const okDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v, 10)) && !Number.isNaN(Date.parse(v)) ? v : "");
const okUrl = (v) => {
  const t = str(v, 300);
  if (!t) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return /^https?:$/.test(u.protocol) && u.hostname.includes(".") ? u.href : "";
  } catch { return ""; }
};

/** Only known fields, right shapes, sensible sizes — whatever produced the data, including AI output, passes through here. */
export function cleanEventFields(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const out = {
    title: str(o.title, 140),
    type: pick(o.type, EVENT_TYPE_LIST),
    role: pick(o.role, EVENT_ROLE_LIST),
    startDate: okDate(o.startDate),
    endDate: okDate(o.endDate),
    startTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(str(o.startTime, 5)) ? o.startTime : "",
    venue: str(o.venue, 160),
    link: okUrl(o.link),
    registerBy: okDate(o.registerBy),
    contactName: str(o.contactName, 120),
    contactPhone: /^[+\d][\d\s().-]{6,24}$/.test(str(o.contactPhone, 25)) ? o.contactPhone.trim() : "",
    contactEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(o.contactEmail, 120)) ? o.contactEmail.trim() : "",
    outcomesSought: str(o.outcomesSought, 1200),
    notes: str(o.notes, 1500),
  };
  if (out.endDate && out.startDate && out.endDate < out.startDate) out.endDate = "";
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
}
