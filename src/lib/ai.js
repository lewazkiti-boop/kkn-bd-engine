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
