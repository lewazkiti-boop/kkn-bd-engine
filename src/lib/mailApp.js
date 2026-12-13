import { supabase } from "./supabaseClient";

const KEY = "bidi-mail-app";
const isDemo = import.meta.env.VITE_APP_MODE === "demo";

// Each option turns a message into a link that opens that app straight to a new email.
export const MAIL_APPS = [
  { key: "outlook", label: "Outlook app", note: "Opens the Outlook app on your phone", build: (q) => `ms-outlook://compose?${q}` },
  { key: "outlookWeb", label: "Outlook on the web", note: "Opens outlook.office.com in your browser (good on a computer)", build: (q) => `https://outlook.office.com/mail/deeplink/compose?${q}` },
  { key: "gmail", label: "Gmail app", note: "Opens the Gmail app", build: (q) => `googlegmail:///co?${q}` },
  { key: "apple", label: "Phone's built-in Mail", note: "Opens whatever mail app your phone is set to use", build: null },
];
export const DEFAULT_MAIL_APP = "outlook";

export function getMailApp() {
  try {
    const v = window.localStorage.getItem(KEY);
    return MAIL_APPS.some((a) => a.key === v) ? v : DEFAULT_MAIL_APP;
  } catch {
    return DEFAULT_MAIL_APP;
  }
}

/** Remember the choice on this device and in the user's account so it follows them. */
export async function setMailApp(key, firmId) {
  if (!MAIL_APPS.some((a) => a.key === key)) return;
  try { window.localStorage.setItem(KEY, key); } catch { /* ignore */ }
  if (isDemo) return;
  const { data: u } = await supabase.auth.getUser();
  if (!u?.user) return;
  const { data: cur } = await supabase.from("user_private").select("data").eq("user_id", u.user.id).maybeSingle();
  await supabase.from("user_private").upsert(
    { user_id: u.user.id, firm_id: firmId, data: { ...(cur?.data || {}), mailApp: key }, updated_at: new Date().toISOString() },
    { onConflict: "user_id" }
  );
}

/** On sign-in, pick up the choice saved in the account (if any). */
export async function syncMailApp() {
  if (isDemo) return;
  try {
    const { data: u } = await supabase.auth.getUser();
    if (!u?.user) return;
    const { data } = await supabase.from("user_private").select("data").eq("user_id", u.user.id).maybeSingle();
    const v = data?.data?.mailApp;
    if (MAIL_APPS.some((a) => a.key === v)) window.localStorage.setItem(KEY, v);
  } catch { /* keep the local choice */ }
}

/** A link that opens a new email in the chosen app. */
export function mailHref({ to = "", subject = "", body = "" }, appKey = getMailApp()) {
  const app = MAIL_APPS.find((a) => a.key === appKey) || MAIL_APPS[0];
  const t = String(to).trim();
  if (!app.build) {
    const parts = [subject && `subject=${encodeURIComponent(subject)}`, body && `body=${encodeURIComponent(body)}`].filter(Boolean);
    return `mailto:${t}${parts.length ? `?${parts.join("&")}` : ""}`;
  }
  const parts = [t && `to=${encodeURIComponent(t)}`, subject && `subject=${encodeURIComponent(subject)}`, body && `body=${encodeURIComponent(body)}`].filter(Boolean);
  return app.build(parts.join("&"));
}
