// One request for many question definitions (Dec 2026 performance audit).
// A profile page asked POST /api/v1/question once per question (20-60 calls a page, each running a $graphLookup on
// the server). Names asked for in the same moment are now sent together as { name: { $in: [...] } }, which the API
// already answers (the admin panelists page uses it), and every caller gets back what a single-name call returned:
// { status, data: [the question] }. Kept free of imports so it can be tested with plain node.
const tidy = (n) => String(n ?? "").trim().toLowerCase();

export function createQuestionBatcher(post, { wait = 0, max = 100 } = {}) {
  let queue = new Map(); // name -> [{ resolve, reject }]
  let timer = null;

  async function send(batch) {
    const names = [...batch.keys()];
    for (let i = 0; i < names.length; i += max) {
      const part = names.slice(i, i + max);
      let resp;
      try {
        resp = await post(part.length === 1 ? { name: part[0] } : { name: { $in: part } });
      } catch (error) {
        part.forEach((n) => batch.get(n).forEach((w) => w.reject(error)));
        continue;
      }
      if (!resp || resp.status === "error") {
        // an error answer is handed to each caller as it was, as the single-name call did
        part.forEach((n) => batch.get(n).forEach((w) => w.resolve(resp)));
        continue;
      }
      const rows = Array.isArray(resp.data) ? resp.data : [];
      for (const n of part) {
        const mine = rows.filter((q) => q?.name === n || q?.name === tidy(n));
        batch.get(n).forEach((w) => w.resolve({ ...resp, data: mine }));
      }
    }
  }

  return function readQuestion(name) {
    return new Promise((resolve, reject) => {
      const n = String(name);
      if (!queue.has(n)) queue.set(n, []);
      queue.get(n).push({ resolve, reject });
      if (!timer) {
        timer = setTimeout(() => {
          const batch = queue;
          queue = new Map();
          timer = null;
          send(batch);
        }, wait);
      }
    });
  };
}
