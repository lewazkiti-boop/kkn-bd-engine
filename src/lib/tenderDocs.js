import { supabase } from "./supabaseClient";

const isDemo = import.meta.env.VITE_APP_MODE === "demo";
export const MAX_DOC_BYTES = 25 * 1024 * 1024;
const TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "image/jpeg",
  "image/png",
];
const safeName = (n) => String(n || "file").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 80) || "file";

/** Whitelist the document list stored on a tender. */
export function cleanDocuments(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((d) => d && typeof d.path === "string" && d.path.includes("/"))
    .slice(0, 20)
    .map((d) => ({ path: d.path.slice(0, 200), name: safeName(d.name), size: Number(d.size) || 0, addedAt: String(d.addedAt || "").slice(0, 10) }));
}

async function myFirmId() {
  const { data: u } = await supabase.auth.getUser();
  if (!u?.user) throw new Error("Sign in first");
  const { data, error } = await supabase.from("firm_members").select("firm_id").eq("user_id", u.user.id).maybeSingle();
  if (error || !data?.firm_id) throw new Error("Couldn't find your firm");
  return data.firm_id;
}

/** Upload one document for a tender. Returns the record to keep on the tender. */
export async function uploadTenderDoc(tenderId, file) {
  const okType = TYPES.includes(file.type) || /\.(pdf|docx|xlsx|jpe?g|png)$/i.test(file.name);
  if (!okType) throw new Error("Please choose a PDF, Word, Excel or image file.");
  if (file.size > MAX_DOC_BYTES) throw new Error("That file is over 25 MB. Please choose a smaller one.");
  if (isDemo) throw new Error("Uploads are switched off in the demo.");
  const firmId = await myFirmId();
  const ext = (file.name.split(".").pop() || "bin").replace(/[^a-z0-9]/gi, "").slice(0, 5).toLowerCase();
  const id = String(tenderId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "tender";
  const path = `${firmId}/${id}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("tender-files").upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (error) throw error;
  return { path, name: safeName(file.name), size: file.size, addedAt: new Date().toISOString().slice(0, 10) };
}

export async function removeTenderDocs(paths) {
  const list = (paths || []).filter(Boolean);
  if (isDemo || !list.length) return;
  await supabase.storage.from("tender-files").remove(list);
}

export async function tenderDocUrl(path) {
  if (isDemo || !path) return "";
  const { data, error } = await supabase.storage.from("tender-files").createSignedUrl(path, 300);
  if (error) throw error;
  return data?.signedUrl || "";
}
