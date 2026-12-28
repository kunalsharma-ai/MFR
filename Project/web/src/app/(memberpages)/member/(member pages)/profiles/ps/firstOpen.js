// Where an unfinished profile opens: { page, name } of the first question of its pages ([title, question, ...]) that is in
// `missing` (GET /api/v1/me/profile-status), or null to start at the beginning.
const low = (v) => String(v ?? "").trim().toLowerCase();
export function firstOpen(pages, missing) {
  const open = new Set((Array.isArray(missing) ? missing : []).map(low));
  if (!open.size) return null;
  for (let page = 0; page < (pages || []).length; page += 1) {
    const name = (pages[page] || []).slice(1).find((n) => open.has(low(n)));
    if (name) return { page, name };
  }
  return null;
}
