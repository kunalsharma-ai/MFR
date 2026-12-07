// Issue #192: members see "Teen", never "Minor". Profile and survey names come from the database (old records are
// named "Minor ..."), so the member area swaps the word when it shows them. Only display text changes: category
// values ("b2c-minor"), slugs, question names and API requests keep "minor" exactly as stored.
const WORD = /\b(minor)(s?)\b/gi;
const cased = (src, out) => (src === src.toUpperCase() ? out.toUpperCase() : src[0] === src[0].toUpperCase() ? out[0].toUpperCase() + out.slice(1) : out);
export function teenWord(text) {
  if (typeof text !== "string" || !/minor/i.test(text)) return text;
  return text.replace(WORD, (m, w, s) => cased(w, "teen") + (s ? cased(s, "s") : ""));
}
// "b2c-minor" -> "Teen", for the few places that print a member or survey category
export const segmentLabel = (category) => (/minor/i.test(String(category || "")) ? "Teen" : category);
// the display names of profile / survey rows in a list answer
const LIST_PATHS = new Set(["/api/v1/profile", "/api/v1/me/survey"]);
export function teenNames(endpoint, result) {
  if (typeof window !== "undefined" && window.location?.pathname?.startsWith("/admin")) return result;
  const path = String(endpoint).split("?")[0].replace(/\/+$/, "");
  if (!LIST_PATHS.has(path) || !result || !Array.isArray(result.data)) return result;
  return {
    ...result,
    data: result.data.map((row) => (row && typeof row === "object" && !Array.isArray(row)
      ? { ...row, ...(typeof row.name === "string" ? { name: teenWord(row.name) } : {}), ...(typeof row.title === "string" ? { title: teenWord(row.title) } : {}) }
      : row)),
  };
}
