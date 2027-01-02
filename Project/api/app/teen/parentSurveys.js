// "Would you like surveys too?" on the parent's consent page (Kunal, 2 Jan 2027): a question of its own, never needed
// for the teen's permission. Only a clear yes or no is kept; anything else means the parent left it open.
export const PARENT_SURVEYS_VERSION = "parent-surveys-v1"; // bump when the wording on the page changes
export const parentSurveys = (v, now = new Date()) =>
    typeof v === "boolean" ? { answer: v ? "yes" : "no", at: now, version: PARENT_SURVEYS_VERSION } : null;
