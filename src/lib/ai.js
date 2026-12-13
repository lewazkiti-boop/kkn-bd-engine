import { supabase } from "./supabaseClient";
import { cleanEventFields, parseEventLocal } from "./eventParse";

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
export function localPitch({ profile, event, role, senderName, angle }) {
  const topics = firstLines(profile?.topics, 2);
  const when = event.startDate ? ` on ${event.startDate}` : "";
  const files = profile?.files || {};
  const attached = [files.cv && "my CV", files.onePager && "a speaker one-pager"].filter(Boolean);
  const verb = role === "Moderator" ? "moderate a session" : role === "Panelist" ? "join a panel" : "speak";
  const lines = [
    `Dear ${event.contactName?.trim() || "Organising Team"},`,
    "",
    `I would like to offer to ${verb} at ${event.title}${when}${event.venue ? ` in ${event.venue}` : ""}.`,
    profile?.shortBio ? `\n${profile.shortBio}` : "",
    topics.length ? `\nTopics I can bring to your audience:\n${topics.map((t) => `- ${t}`).join("\n")}` : "",
    angle ? `\n${angle}` : "",
    attached.length ? `\nI have attached ${attached.join(" and ")} for your review.` : "",
    "\nI would be glad to discuss how I can add value to your programme. Please let me know a convenient time to talk.",
    "\nKind regards,",
    senderName || "",
    profile?.headline || "",
  ];
  return { subject: `${role === "Speaker" ? "Speaking" : role} proposal: ${event.title}`.slice(0, 160), body: lines.filter((l) => l !== undefined).join("\n").replace(/\n{3,}/g, "\n\n").trim() };
}

/** Draft a pitch email: AI first (uses the saved profile and writing style), template as fallback. */
export async function draftSpeakerPitch({ profile, event, role, senderName, angle }) {
  try {
    const { data, error } = await supabase.functions.invoke("ai-assist", {
      body: {
        action: "draft-pitch", role, angle, senderName,
        title: event.title, type: event.type, venue: event.venue, contactName: event.contactName, notes: event.notes,
        dates: [event.startDate, event.endDate].filter(Boolean).join(" to "),
      },
    });
    if (!error && data?.draft?.subject && data?.draft?.body) return { ...data.draft, source: "ai" };
  } catch {
    // fall back to the template
  }
  return { ...localPitch({ profile, event, role, senderName, angle }), source: "template" };
}
