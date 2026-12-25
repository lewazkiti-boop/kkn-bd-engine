import { supabase } from "./supabaseClient";
import { cleanEventFields, parseEventLocal } from "./eventParse";
import { cleanTenderFields, parseTenderLocal } from "./tenderParse";

/**
 * Pasted event text → form fields. Tries the AI service first; if it isn't switched on yet
 * (no key) or can't be reached, the built-in pattern reader does the job instead.
 * Returns { fields, source: "ai" | "pattern" }.
 */
export async function parseEventText(text) {
  try {
    const { data, error } = await supabase.functions.invoke("ai-assist", { body: { action: "parse-event", text } });
    if (!error && data?.event) {
      const fields = cleanEventFields(data.event);
      if (Object.keys(fields).length) return { fields, source: "ai" };
    }
  } catch {
    // fall through to the pattern reader
  }
  return { fields: cleanEventFields(parseEventLocal(text)), source: "pattern" };
}

const looksEmail = (v) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v || "");

/** Read an event's website for contact details. Returns { fields, emails, phones, error? }. */
export async function readEventWebsite(url) {
  try {
    const { data, error } = await supabase.functions.invoke("ai-assist", { body: { action: "read-site", url } });
    if (error) return { error: "unreachable" };
    if (data?.error) return { error: data.error };
    const fields = cleanEventFields({ ...(data?.found || {}) });
    return { fields, emails: (data?.emails || []).filter(looksEmail).slice(0, 12), phones: (data?.phones || []).slice(0, 8), pages: data?.pages || 1 };
  } catch {
    return { error: "unreachable" };
  }
}

export const PITCH_ROLES = ["Speaker", "Panelist", "Moderator"];

const firstLines = (t, n) => String(t || "").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, n);

/** Plain template used when the AI service isn't switched on or fails. Uses only facts the lawyer entered. */
export function localPitch({ profile, event, role, senderName, angle, channel = "email", engagements = [], theme = null, hasLetter = false }) {
  const proof = engagements.slice(0, 3).map((e) => `${e.role === "Keynote" ? "gave the keynote" : e.role === "Moderator" ? "moderated" : e.role === "Panelist" ? "was a panelist" : "spoke"} at ${e.title}${e.date ? ` (${e.date.slice(0, 4)})` : ""}`);
  const proofLine = proof.length ? `Recently I ${proof.join("; ")}.` : "";
  const topics = firstLines(theme?.topics?.trim() ? theme.topics : profile?.topics, 2);
  const when = event.startDate ? ` on ${event.startDate}` : "";
  const files = profile?.files || {};
  const attached = [(theme?.cv || files.cv) && "my CV", theme?.file && "a speaker one-pager"].filter(Boolean);
  const verb = role === "Moderator" ? "moderate a session" : role === "Panelist" ? "join a panel" : "speak";
  const greet = event.contactName?.trim() || "";
  if (channel === "whatsapp") {
    const lines = [
      `Hello${greet ? ` ${greet}` : ""}, this is ${senderName || "an advocate"}${profile?.headline ? ` (${profile.headline})` : ""}.`,
      `I would like to offer to ${verb} at ${event.title}${when}.`,
      topics.length ? `I can speak on ${topics.join(" and ")}.` : "",
      proofLine,
      angle || "",
      attached.length ? `I will send ${attached.join(" and ")} right after this message.` : "",
      "Would you be open to a quick chat?",
    ];
    return { subject: "", body: lines.filter(Boolean).join("\n\n") };
  }
  if (hasLetter) {
    return {
      subject: `${role === "Speaker" ? "Speaking" : role} proposal: ${event.title}`.slice(0, 160),
      body: [`Dear ${greet || "Organising Team"},`, "", `I would like to offer to ${verb} at ${event.title}${when}. Please find my signed proposal letter attached, together with ${attached.length ? attached.join(" and ") : "my profile"}.`, angle ? `\n${angle}` : "", "\nI would be glad to discuss further at your convenience.", "\nKind regards,", senderName || "", profile?.headline || ""].join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    };
  }
  const lines = [
    `Dear ${greet || "Organising Team"},`,
    "",
    `I would like to offer to ${verb} at ${event.title}${when}${event.venue ? ` in ${event.venue}` : ""}.`,
    (theme?.bio?.trim() || profile?.shortBio) ? `\n${theme?.bio?.trim() || profile.shortBio}` : "",
    topics.length ? `\nTopics I can bring to your audience:\n${topics.map((t) => `- ${t}`).join("\n")}` : "",
    proofLine ? `\n${proofLine}` : "",
    angle ? `\n${angle}` : "",
    attached.length ? `\nI have attached ${attached.join(" and ")} for your review.` : "",
    "\nI would be glad to discuss how I can add value to your programme. Please let me know a convenient time to talk.",
    "\nKind regards,",
    senderName || "",
    profile?.headline || "",
  ];
  return { subject: `${role === "Speaker" ? "Speaking" : role} proposal: ${event.title}`.slice(0, 160), body: lines.filter((l) => l !== undefined).join("\n").replace(/\n{3,}/g, "\n\n").trim() };
}

/** Draft a pitch: AI first (uses the saved profile and writing style), template as fallback. channel: "email" | "whatsapp". */
export async function draftSpeakerPitch({ profile, event, role, senderName, angle, channel = "email", engagements = [], theme = null, hasLetter = false }) {
  try {
    const { data, error } = await supabase.functions.invoke("ai-assist", {
      body: {
        action: "draft-pitch", role, angle, senderName, channel, engagementIds: engagements.slice(0, 3).map((e) => e.id), onePagerId: theme?.id || undefined, hasLetter: hasLetter || undefined,
        title: event.title, type: event.type, venue: event.venue, contactName: event.contactName, notes: event.notes,
        dates: [event.startDate, event.endDate].filter(Boolean).join(" to "),
      },
    });
    if (!error && data?.draft?.body && (channel !== "email" || data.draft.subject)) return { ...data.draft, source: "ai" };
  } catch {
    // fall back to the template
  }
  if (channel === "letter") return { body: localLetterBody({ profile, event, role, theme, engagements, angle }), source: "template" };
  return { ...localPitch({ profile, event, role, senderName, angle, channel, engagements, theme, hasLetter }), source: "template" };
}

/** The standard wording used until AI is switched on. */
export function localLetterBody({ profile, event, role, theme, engagements = [], angle }) {
  const verb = role === "Moderator" ? "moderate a session" : role === "Panelist" ? "join a panel" : "speak";
  const topics = String(theme?.topics?.trim() ? theme.topics : profile?.topics || "").split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 2);
  const bio = (theme?.bio?.trim() || profile?.shortBio || "").trim();
  const when = event.startDate ? ` on ${event.startDate}` : "";
  const p1 = `I write to offer to ${verb} at ${event.title}${when}${event.venue ? ` in ${event.venue}` : ""}. I would be honoured to contribute to your programme.`;
  const p2 = [bio, topics.length ? `I can speak on ${topics.join(" and ")}.` : "", angle || ""].filter(Boolean).join(" ");
  const p3 = engagements.length ? "I have set out some of my recent speaking engagements below, and I would gladly provide references." : "";
  const p4 = "I would welcome the opportunity to discuss how I can add value to your audience. Please let me know a convenient time to talk.";
  return [p1, p2, p3, p4].filter(Boolean).join("\n\n");
}

/** WhatsApp wants digits only with the country code. A Kenyan 07… or 01… number gets 254. */
export function whatsappDigits(phone) {
  let d = String(phone || "").replace(/[^\d]/g, "");
  if (/^0[17]\d{8}$/.test(d)) d = `254${d.slice(1)}`;
  return d.length >= 9 && d.length <= 15 ? d : "";
}

/**
 * Tender document → form fields. Give { text } (pasted or read from a PDF) or { url }.
 * AI reads it when switched on; otherwise the built-in reader does its best on the text.
 * Returns { fields, source: "ai" | "pattern" } or { error }.
 */
export async function parseTenderInput({ text, url }) {
  try {
    const { data, error } = await supabase.functions.invoke("ai-assist", { body: { action: "parse-tender", text: text || undefined, url: url || undefined } });
    if (!error && data?.tender) {
      const fields = cleanTenderFields(data.tender);
      if (Object.keys(fields).length) return { fields, source: "ai" };
    }
    if (!error && data?.error && data.error !== "no-key") return { error: data.error };
    if (!error && data?.text) text = data.text; // a link the server fetched; read it here
  } catch {
    if (url && !text) return { error: "unreachable" };
  }
  if (!text) return { error: "empty" };
  return { fields: cleanTenderFields(parseTenderLocal(text)), source: "pattern" };
}
