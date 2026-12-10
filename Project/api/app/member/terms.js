// What a member has agreed to, for the Terms section of Settings (GET /api/v1/me/terms).
// Before Nov 2026 nothing showed this: the box ticked at sign-up was never sent to the server, the consent page saved
// only the term names (no date), and the Teen consent records were not readable by the teen. The QA check found the
// section empty / "not checked" after the terms had been accepted.
//
// Consumer / Professional: the sign-up box (termsAcceptance.signupAt) and each term of the member's category that
// they accepted on the consent page (user.terms, dated termsAcceptance.acceptedAt).
// Teen: the teen's own agreement at registration and the parent or guardian's consent (TeenConsent records).
import { User, Category, TeenRegistration, TeenConsent } from "../model/index.js";
import * as Marketing from "../engagement/marketing.js";

const TEEN_CATEGORY = "b2c-minor";
const iso = (d) => (d ? new Date(d).toISOString() : null);
const plain = (html = "") => String(html).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const titleOf = (t) => {
    const text = plain(t.body);
    return text.length > 140 ? `${text.slice(0, 137)}…` : text || t.name;
};

export async function termsFor(userId, origin) {
    const u = await User.findOne({ _id: userId, origin }).select("category terms termsAcceptance parent createdAt").lean();
    if (!u) return { items: [] };
    const items = [];
    if (u.category === TEEN_CATEGORY) {
        const reg = await TeenRegistration.findOne({ teen: u._id, origin }).select("_id reference").lean();
        const records = reg ? await TeenConsent.find({ registration: reg._id }).sort({ acceptedAt: 1 }).lean() : [];
        const teen = records.filter((r) => r.party === "teen").pop();
        const guardian = records.filter((r) => r.party === "guardian").pop();
        items.push({
            id: "teen-terms", kind: "teen", title: "Teen Research Terms (you agreed at registration)",
            accepted: Boolean(teen && teen.statements.filter((s) => s.required).every((s) => s.accepted)),
            at: iso(teen?.acceptedAt), version: teen?.version || null, href: "/teen-terms",
            statements: (teen?.statements || []).map((s) => ({ id: s.id, text: s.text, required: Boolean(s.required), accepted: Boolean(s.accepted) })),
        });
        items.push({
            id: "parent-consent", kind: "guardian", title: "Parental consent (your parent or guardian)",
            accepted: Boolean(guardian) || u.parent?.consent === true,
            at: iso(guardian?.acceptedAt), version: guardian?.version || null, href: "/teen-terms",
        });
        return { items, reference: reg?.reference || null };
    }
    const accepted = Array.isArray(u.terms) ? u.terms.map((t) => String(t).toLowerCase()) : [];
    const ta = u.termsAcceptance || {};
    items.push({
        id: "signup", kind: "signup", title: "Terms of Use and Privacy Policy (ticked at sign-up)",
        // members who joined before the sign-up box was recorded: the consent page accepted the full terms anyway
        accepted: Boolean(ta.signupAt) || accepted.length > 0,
        at: iso(ta.signupAt), href: "/terms",
    });
    const cat = await Category.findOne({ name: String(u.category || "").toLowerCase() }).select("terms").lean();
    const catTerms = cat?.terms || [];
    for (const t of catTerms) {
        items.push({
            id: t.name, kind: "member", title: titleOf(t), required: Boolean(t.isRequired),
            accepted: accepted.includes(t.name), at: accepted.includes(t.name) ? iso(ta.acceptedAt) : null,
        });
    }
    // accepted names the category no longer lists (renamed terms) still show, so nothing accepted is hidden
    for (const name of accepted.filter((n) => !catTerms.some((t) => t.name === n))) {
        items.push({ id: name, kind: "member", title: name.replace(/[-_]+/g, " "), required: false, accepted: true, at: iso(ta.acceptedAt) });
    }
    return { items };
}

export class TermsError extends Error {
    constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

/**
 * Issue #240: the member changes the terms they accepted, from Settings (PATCH /api/v1/me/terms { accepted: [names] }).
 * Only the optional terms of the member's category can be switched on or off. A required term the member accepted
 * stays accepted (withdrawing it means closing the account, in My Account), and a required one not yet accepted can be
 * accepted here. Names the category does not list are dropped, except ones already accepted (renamed terms), which
 * are kept. Teens agreed their terms with a parent or guardian, so they change them through support, not here.
 * The date shown in Settings moves to now, and a "marketing" term keeps the marketing e-mail opt-in in step.
 */
export async function updateTerms(userId, origin, wanted) {
    if (!Array.isArray(wanted) || wanted.some((n) => typeof n !== "string")) throw new TermsError("bad_request", "accepted must be a list of term names.");
    const u = await User.findOne({ _id: userId, origin }).select("category terms").lean();
    if (!u) throw new TermsError("not_found", "Member not found.", 404);
    if (u.category === TEEN_CATEGORY) throw new TermsError("teen", "Teen Panel terms were agreed with your parent or guardian. Please ask us in Help to change them.", 403);
    const before = Array.isArray(u.terms) ? u.terms.map(String) : [];
    const want = new Set(wanted.map((n) => String(n).trim().toLowerCase()).filter(Boolean));
    const cat = await Category.findOne({ name: String(u.category || "").toLowerCase() }).select("terms").lean();
    const catTerms = cat?.terms || [];
    const next = [];
    for (const t of catTerms) {
        const had = before.map((b) => b.toLowerCase()).includes(t.name);
        if (t.isRequired && had) next.push(t.name); // a required term can't be withdrawn here
        else if (want.has(t.name)) next.push(t.name);
    }
    for (const name of before) if (!catTerms.some((t) => t.name === name.toLowerCase()) && !next.includes(name)) next.push(name);
    const terms = Marketing.stripForTeen(u, next);
    const same = terms.length === before.length && terms.every((n) => before.includes(n));
    if (!same) {
        await User.updateOne({ _id: u._id, origin }, { $set: { terms, "termsAcceptance.acceptedAt": terms.length ? new Date() : null } });
        await Marketing.syncFromTerms(u._id, origin, before, terms);
    }
    return { changed: !same, ...(await termsFor(userId, origin)) };
}
