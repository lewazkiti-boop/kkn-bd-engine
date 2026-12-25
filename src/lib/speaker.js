import { supabase } from "./supabaseClient";

const isDemo = import.meta.env.VITE_APP_MODE === "demo";
const DEMO_KEY = "bidi-demo-speaker-profile";
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const FILE_RULES = {
  headshot: { types: ["image/jpeg", "image/png", "image/webp"], label: "a JPG, PNG or WebP image" },
  cv: { types: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], label: "a PDF or Word file" },
  onePager: { types: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], label: "a PDF or Word file" },
  letterhead: { types: ["image/jpeg", "image/png", "application/pdf"], label: "a PDF, JPG or PNG" },
  signature: { types: ["image/jpeg", "image/png"], label: "a JPG or PNG image (a photo or scan of your signature)" },
  evidence: { types: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/jpeg", "image/png", "image/webp"], label: "a PDF, Word file or image" },
};
export const ENGAGEMENT_ROLES = ["Speaker", "Panelist", "Moderator", "Keynote"];
export const EVIDENCE_KINDS = [
  { key: "invitation", label: "Invitation letter" },
  { key: "thanks", label: "Thank-you note" },
  { key: "programme", label: "Programme or flyer" },
  { key: "photo", label: "Photo" },
  { key: "other", label: "Other" },
];
export const FILE_SLOTS = [
  { key: "headshot", label: "Headshot", hint: "A clear, recent photo" },
  { key: "cv", label: "CV", hint: "PDF or Word, up to 5 MB" },
];

export const EMPTY_PROFILE = {
  engagements: [], onePagers: [], letter: { letterhead: null, signature: null, signoffName: "", titles: "", contact: "" }, useTrackRecord: "ask",
  headline: "", shortBio: "", longBio: "", topics: "", pastTalks: "", whyMe: "",
  languages: "", feeStance: "", feeNote: "", website: "", linkedin: "", files: {},
};

const clip = (v, n) => String(v ?? "").slice(0, n);
const safeUrl = (v) => (/^https?:\/\/\S+$/i.test(String(v || "").trim()) ? String(v).trim().slice(0, 300) : "");
const safeName = (n) => String(n || "file").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 80) || "file";

const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
export function cleanLetter(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const file = (f) => (f && typeof f.path === "string" && f.path.length < 300 ? { path: f.path, name: safeName(f.name) } : null);
  return { letterhead: file(r.letterhead), signature: file(r.signature), signoffName: clip(r.signoffName, 80), titles: clip(r.titles, 400), contact: clip(r.contact, 200) };
}
/** Download one of the owner's private files as bytes (for building the letter on the phone). */
export async function fetchPrivateBytes(path) {
  if (isDemo || !path) return null;
  const url = await speakerFileUrl(path);
  if (!url) return null;
  const res = await fetch(url);
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
}
export const MAX_ONE_PAGERS = 6;
/** Themed one-pagers: a name, matching keywords, the topics for that theme and an optional file. */
export function cleanOnePagers(raw, legacyFile) {
  const list = (Array.isArray(raw) ? raw : []).slice(0, MAX_ONE_PAGERS).filter((t) => t && typeof t === "object").map((t) => ({
    id: clip(t.id, 40).replace(/[^a-zA-Z0-9_-]/g, "") || `t${Math.random().toString(36).slice(2, 10)}`,
    name: clip(t.name, 60), keywords: clip(t.keywords, 300), topics: clip(t.topics, 1500), bio: clip(t.bio, 1200),
    file: t.file && typeof t.file.path === "string" && t.file.path.length < 300 ? { path: t.file.path, name: safeName(t.file.name) } : null,
    cv: t.cv && typeof t.cv.path === "string" && t.cv.path.length < 300 ? { path: t.cv.path, name: safeName(t.cv.name) } : null,
  }));
  // A one-pager uploaded before themes existed becomes the first theme.
  if (!list.length && legacyFile && typeof legacyFile.path === "string") {
    list.push({ id: "general", name: "General", keywords: "", topics: "", bio: "", cv: null, file: { path: legacyFile.path, name: safeName(legacyFile.name) } });
  }
  return list;
}
/** Best theme for an event by shared words, or "" when nothing fits (a lone theme is always offered). */
export function suggestOnePager(themes, event) {
  const list = themes || [];
  if (list.length === 1) return list[0].id;
  const ev = words(`${event?.title} ${event?.type} ${event?.notes} ${event?.outcomesSought}`);
  let best = ""; let top = 0;
  list.forEach((t) => {
    const hit = [...words(`${t.name} ${t.keywords} ${t.topics}`)].filter((w) => ev.has(w)).length;
    if (hit > top) { top = hit; best = t.id; }
  });
  return best;
}

/** Whitelist the track record: past engagements with their evidence and testimonial. */
export function cleanEngagements(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 60).filter((e) => e && typeof e === "object").map((e) => {
    const evidence = (Array.isArray(e.evidence) ? e.evidence : [])
      .filter((x) => x && typeof x.path === "string" && x.path.length < 300)
      .slice(0, 8)
      .map((x) => ({ path: x.path, name: safeName(x.name), kind: EVIDENCE_KINDS.some((k) => k.key === x.kind) ? x.kind : "other" }));
    return {
      id: clip(e.id, 40).replace(/[^a-zA-Z0-9_-]/g, "") || `e${Math.random().toString(36).slice(2, 10)}`,
      title: clip(e.title, 160), date: isDate(e.date) ? e.date : "",
      role: ENGAGEMENT_ROLES.includes(e.role) ? e.role : "Speaker",
      organiser: clip(e.organiser, 120), venue: clip(e.venue, 120), topic: clip(e.topic, 200),
      testimonial: { quote: clip(e.testimonial?.quote, 500), by: clip(e.testimonial?.by, 120) },
      evidence, shareToFirm: !!e.shareToFirm,
    };
  });
}

const STOP = new Set("with from that this have will their about into your what when where which year annual conference summit forum event session panel talk week days".split(" "));
const words = (t) => new Set(String(t || "").toLowerCase().match(/[a-z]{4,}/g)?.filter((w) => !STOP.has(w)) || []);
/**
 * Which past engagements best fit this event? Counts shared words between the event and each
 * engagement's name, topic and organiser, then prefers recent ones. Returns up to n ids, best first.
 */
export function suggestEngagements(engagements, event, n = 3) {
  const list = (engagements || []).filter((e) => e.title);
  const ev = words(`${event?.title} ${event?.type} ${event?.notes} ${event?.contactName} ${event?.outcomesSought}`);
  const scored = list.map((e) => {
    const hit = [...words(`${e.title} ${e.topic} ${e.organiser}`)].filter((w) => ev.has(w)).length;
    return { e, hit };
  }).sort((a, b) => b.hit - a.hit || String(b.e.date).localeCompare(String(a.e.date)));
  const matched = scored.filter((x) => x.hit > 0).slice(0, n);
  if (matched.length) return { ids: matched.map((x) => x.e.id), matched: true };
  return { ids: scored.slice(0, Math.min(2, n)).map((x) => x.e.id), matched: false };
}

/** Whitelist what is read from or written to the database. */
export function cleanProfile(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const files = {};
  FILE_SLOTS.forEach(({ key }) => {
    const f = r.files?.[key];
    if (f && typeof f.path === "string" && f.path.length < 300) files[key] = { path: f.path, name: safeName(f.name) };
  });
  return {
    headline: clip(r.headline, 160), shortBio: clip(r.shortBio, 1200), longBio: clip(r.longBio, 6000),
    topics: clip(r.topics, 2000), pastTalks: clip(r.pastTalks, 4000), whyMe: clip(r.whyMe, 1000),
    languages: clip(r.languages, 200), feeStance: ["", "Pro bono", "Negotiable", "Paid"].includes(r.feeStance) ? r.feeStance : "",
    feeNote: clip(r.feeNote, 300), website: safeUrl(r.website), linkedin: safeUrl(r.linkedin), files,
    onePagers: cleanOnePagers(r.onePagers, r.files?.onePager), letter: cleanLetter(r.letter),
    engagements: cleanEngagements(r.engagements), useTrackRecord: r.useTrackRecord === "always" ? "always" : "ask",
  };
}

async function currentUser() {
  const { data } = await supabase.auth.getUser();
  return data?.user || null;
}

export async function loadMyProfile() {
  if (isDemo) {
    try {
      const j = JSON.parse(localStorage.getItem(DEMO_KEY) || "null");
      return { data: cleanProfile(j?.data), shared: !!j?.shared };
    } catch { return { data: cleanProfile({}), shared: false }; }
  }
  const user = await currentUser();
  if (!user) throw new Error("Sign in first");
  const { data, error } = await supabase.from("speaker_profiles").select("data, shared").eq("user_id", user.id).maybeSingle();
  if (error) throw error;
  return { data: cleanProfile(data?.data), shared: !!data?.shared };
}

export async function saveMyProfile(data, shared, firmId) {
  const clean = cleanProfile(data);
  if (isDemo) { localStorage.setItem(DEMO_KEY, JSON.stringify({ data: clean, shared: !!shared })); return; }
  const user = await currentUser();
  if (!user) throw new Error("Sign in first");
  const { error } = await supabase.from("speaker_profiles").upsert(
    { user_id: user.id, firm_id: firmId, data: clean, shared: !!shared, updated_at: new Date().toISOString() },
    { onConflict: "user_id" }
  );
  if (error) throw error;
}

/** Upload one file into the owner's private folder. Returns {path, name} to store on the profile. */
export async function uploadSpeakerFile(slot, file) {
  const rule = FILE_RULES[slot];
  if (!rule) throw new Error("Unknown file type");
  if (!rule.types.includes(file.type)) throw new Error(`Please choose ${rule.label}.`);
  if (file.size > MAX_FILE_BYTES) throw new Error("That file is over 5 MB. Please choose a smaller one.");
  if (isDemo) throw new Error("Uploads are switched off in the demo.");
  const user = await currentUser();
  if (!user) throw new Error("Sign in first");
  const ext = (file.name.split(".").pop() || "bin").replace(/[^a-z0-9]/gi, "").slice(0, 5).toLowerCase();
  const path = `${user.id}/${slot}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("speaker-files").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return { path, name: safeName(file.name) };
}

export async function removeSpeakerFile(path) {
  if (isDemo || !path) return;
  await supabase.storage.from("speaker-files").remove([path]);
}

/** A short-lived link for viewing a file; only works for its owner. */
export async function speakerFileUrl(path) {
  if (isDemo || !path) return "";
  const { data, error } = await supabase.storage.from("speaker-files").createSignedUrl(path, 300);
  if (error) throw error;
  return data?.signedUrl || "";
}

/** Profiles that partners chose to share. Own profile is excluded. */
export async function loadSharedProfiles() {
  if (isDemo) return [];
  const user = await currentUser();
  const { data, error } = await supabase.from("speaker_profiles").select("user_id, data, updated_at").eq("shared", true);
  if (error) throw error;
  return (data || []).filter((r) => r.user_id !== user?.id).map((r) => {
    const d = cleanProfile(r.data);
    return { userId: r.user_id, updatedAt: r.updated_at, ...d, files: {}, engagements: [], onePagers: [], letter: cleanLetter({}) }; // files, evidence and testimonials never leave the owner
  });
}

// ---- Writing style: private to the user, kept in their account so it follows them across devices ----
const STYLE_KEY = "bidi-demo-writing-style";
export async function loadWritingStyle() {
  if (isDemo) return localStorage.getItem(STYLE_KEY) || "";
  const user = await currentUser();
  if (!user) throw new Error("Sign in first");
  const { data, error } = await supabase.from("user_private").select("data").eq("user_id", user.id).maybeSingle();
  if (error) throw error;
  return clip(data?.data?.writingStyle, 6000);
}
export async function saveWritingStyle(text, firmId) {
  const clean = clip(text, 6000);
  if (isDemo) { localStorage.setItem(STYLE_KEY, clean); return; }
  const user = await currentUser();
  if (!user) throw new Error("Sign in first");
  const { data: cur } = await supabase.from("user_private").select("data").eq("user_id", user.id).maybeSingle();
  const { error } = await supabase.from("user_private").upsert(
    { user_id: user.id, firm_id: firmId, data: { ...(cur?.data || {}), writingStyle: clean }, updated_at: new Date().toISOString() },
    { onConflict: "user_id" }
  );
  if (error) throw error;
}
