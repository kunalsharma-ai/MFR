import mongoose from "mongoose";
import { CrudController } from "../utils/index.js";
import { Profile as profileModel, Question as questionModel, Answers as answerModel } from "../model/index.js";
import { namesWithOptions } from "../member/optionPresence.js";

// question types the forms show as a list of options (the console's names too, see web ps/questionTypes.js); a checkbox
// with no options is a single tick box and can be answered
const OPTION_TYPES = ["select", "multiselect", "radio", "select-single", "single-select", "dropdown", "select-multiple", "multi-select"];

// the questions a member can be asked: switched on and not deleted (the same as POST /api/v1/question)
const ASKABLE = { isActive: { $ne: false }, isDeleted: { $ne: true } };
// a question name as the bank keeps it (Question.name is trimmed and lower case); pages and answers can hold other spellings
const tidyJs = (v) => String(v ?? "").trim().toLowerCase();
// An answer that was cleared (saved as [] / null / "") is no answer: it neither counts as filled nor makes the questions
// under it applicable (Kunal, 30 Nov 2026: chained questions go when their parent question is hidden or emptied).
const answered = (a) => !(a === null || a === undefined || a === "" || (Array.isArray(a) && (a.length === 0 || (a.length === 1 && (a[0] === "" || a[0] === null)))));

// Database CPU (4 Dec 2026, live MongoDB CPU spiking): the completion count used to run inside MongoDB as one aggregation
// per call. For every question of every profile it ran a $graphLookup on the Question collection (the parent chain) and
// filtered the member's whole answer list (sent in as a literal), and status() runs on most signed-in requests (Profiles
// list, About You lock, every answer save, every points read through the settle step). It is now worked out here, in
// Node, from a few small indexed reads: the member's profiles, the questions on them, which of those have options, the
// parent chains (one indexed read per level) and the member's answers. The counting rules are exactly the ones the
// aggregation had (tests/profile.*.test.mjs; checked against the old aggregation on 720 random banks before the switch, no difference).

// an aggregation $eq/$ne on two values as MongoDB compares them here (plain values and small arrays of strings)
const same = (a, b) => (Array.isArray(a) || Array.isArray(b))
  ? Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  : a === b;
// $round to 0 places rounds a half to the even number (12.5 -> 12, 99.5 -> 100)
const roundHalfEven = (x) => {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
};
// "$ifNull: [parent, ''] > ''" as MongoDB orders types: a non-empty string, or an object/array, is above ""
const hasParent = (p) => (typeof p === "string" ? p > "" : p !== null && p !== undefined && typeof p === "object");
const asList = (v) => (Array.isArray(v) ? v : v === undefined ? [null] : [v]);

async function completionInputs({ origin, userID, category }) {
  const memberOid = mongoose.isValidObjectId(userID) ? new mongoose.Types.ObjectId(userID) : null;
  const [profiles, answers, member] = await Promise.all([
    profileModel.find({ isActive: true, isDeleted: false, origin, ...(category ? { category } : {}) }).select("slug pages").lean(),
    userID ? answerModel.find({ user: userID, origin }).select("+answer question").sort({ _id: 1 }).lean() : [],
    memberOid ? mongoose.connection.collection("User").findOne({ _id: memberOid }, { projection: { _id: 0, profileNA: 1 } }) : null,
  ]);
  const names = [...new Set(profiles.flatMap((p) => (Array.isArray(p.pages) ? p.pages : []).filter(Array.isArray).flatMap((pg) => pg.slice(1).map(tidyJs))))].filter(Boolean);
  const qs = names.length ? await questionModel.find({ origin, ...ASKABLE, name: { $in: names } }).select("name category parent type isRequired updatedAt").lean() : [];
  // one copy per name: the member's own segment first, then the newest (as the $sort + $group did)
  const own = (q) => ([].concat(q.category ?? []).includes(category) ? 0 : 1);
  const t = (d) => (d ? new Date(d).getTime() : 0);
  qs.sort((a, b) => own(a) - own(b) || t(b.updatedAt) - t(a.updatedAt) || String(b._id).localeCompare(String(a._id)));
  const questions = [];
  const seen = new Set();
  for (const q of qs) if (!seen.has(q.name)) { seen.add(q.name); questions.push(q); }
  // only option questions need it (the others count without options); see member/optionPresence.js for why not distinct
  const optionQuestions = questions.filter((q) => OPTION_TYPES.includes(String(q.type ?? "").toLowerCase())).map((q) => q.name);
  const withOptions = optionQuestions.length ? await namesWithOptions(origin, optionQuestions) : new Set();
  // the parent chain of every question ($graphLookup on Question by name, any segment, askable only): one indexed read
  // per level instead of one lookup per question row
  const parentsOf = new Map(); // name -> the parent values of every askable Question with that name
  const exists = new Set(); // names that have an askable Question (a parent name with none ends the chain, as $graphLookup)
  let frontier = [...new Set(questions.flatMap((q) => asList(q.parent)).filter((v) => typeof v === "string" && v !== ""))];
  while (frontier.length) {
    const rows = await questionModel.find({ origin, ...ASKABLE, name: { $in: frontier } }).select("name parent").lean();
    for (const n of frontier) parentsOf.set(n, []);
    for (const r of rows) if (parentsOf.has(r.name)) { exists.add(r.name); parentsOf.get(r.name).push(...asList(r.parent)); }
    frontier = [...new Set(rows.flatMap((r) => asList(r.parent)).filter((v) => typeof v === "string" && v !== "" && !parentsOf.has(v)))];
  }
  const chainOf = (q) => {
    const found = new Set();
    const todo = asList(q.parent).filter((v) => typeof v === "string");
    while (todo.length) {
      const v = todo.pop();
      if (found.has(v) || !exists.has(v)) continue;
      found.add(v);
      for (const p of parentsOf.get(v)) if (typeof p === "string") todo.push(p);
    }
    return found;
  };
  // the member's first saved record per (tidied) name, as the per-question lookup's first element was
  const answerOf = new Map();
  for (const a of answers) {
    const k = tidyJs(a.question);
    if (!answerOf.has(k)) answerOf.set(k, a);
  }
  const answeredNames = new Set(answers.filter((a) => answered(a.answer)).map((a) => tidyJs(a.question)));
  return { profiles, questions, withOptions, chainOf, answerOf, answeredNames, naMarks: Array.isArray(member?.profileNA) ? member.profileNA : [] };
}

// One row per (profile, question) with the same fields the aggregation stages produced.
function completionRows(input) {
  const rows = [];
  for (const p of input.profiles) {
    const questionNames = (Array.isArray(p.pages) ? p.pages : []).filter(Array.isArray).flatMap((pg) => pg.slice(1, 100001)).map(tidyJs);
    const inProfile = new Set(questionNames);
    for (const q of input.questions) {
      if (!inProfile.has(q.name)) continue;
      const rec = input.answerOf.get(q.name);
      const hasRecord = Boolean(rec);
      // a record without an answer field went into the aggregation as null
      const ansVal = rec ? (rec.answer === undefined ? null : rec.answer) : undefined;
      const hasValue = hasRecord && ansVal !== null && !same(ansVal, "") && !same(ansVal, []) && !same(ansVal, [""]) && !same(ansVal, [null]);
      const answerable = !OPTION_TYPES.includes(String(q.type ?? "").toLowerCase()) || input.withOptions.has(q.name);
      let isApplicable = q.parent === null ? true : [...input.chainOf(q)].every((n) => input.answeredNames.has(n));
      const marked = typeof p.slug === "string" && input.naMarks.includes(`${p.slug}:${q.name}`);
      isApplicable = isApplicable
        && (q.isRequired !== false || hasValue)
        && (answerable || hasValue)
        && (!marked || hasValue);
      const isFilled = isApplicable && (hasValue || (hasRecord && hasParent(q.parent)));
      rows.push({ slug: p.slug, name: q.name, order: questionNames.indexOf(q.name), hasRecord, isApplicable, isFilled });
    }
  }
  return rows;
}

class ProfileController extends CrudController {

  // For every question of every active profile of the member's segment: whether it applies to this member (isApplicable)
  // and whether the member answered it (isFilled). status() turns them into a % per profile; missing() lists the
  // questions that still keep one profile below 100 % (issue #146).
  async completionRows() {
    const userID = this?.request?.user?._id?.toString();
    // One database holds every brand: profiles, questions and answers are read for this brand only.
    const origin = this?.request?.origin;
    // Issue #165 (as turn2opinion): only the member's own segment. Consumer and Professional both have a "basic" profile
    // (and more slugs in common); grouped by slug, a Consumer's Basic also counted every Professional Basic question,
    // which that member is never asked, so it never reached 100 % and was never paid.
    const category = String(this?.request?.user?.category || "").trim().toLowerCase();
    return completionRows(await completionInputs({ origin, userID, category }));
  }

  async status() {
    const by = new Map();
    for (const r of await this.completionRows()) {
      const g = by.get(r.slug) || { applicable: 0, filled: 0, recorded: 0 };
      if (r.isApplicable) g.applicable += 1;
      if (r.isFilled) g.filled += 1;
      if (r.hasRecord) g.recorded += 1;
      by.set(r.slug, g);
    }
    // no profile with a question: the aggregation answered [] (callers treat that as "nothing complete")
    if (!by.size) return [];
    const out = {};
    for (const [slug, g] of by) {
      // nothing in it applies to this member (every question optional and left blank, a follow-up of an answer not
      // given, or marked as not shown): complete once the member has saved it, 0 before that
      out[slug] = g.applicable === 0 ? (g.recorded > 0 ? 100 : 0) : roundHalfEven((g.filled / g.applicable) * 100);
    }
    return out;
  }

  // Issue #146: the questions of one profile that still keep it below 100 % for this member (applicable, not answered),
  // in the order the profile asks them. The profile form uses it to take the member back to them instead of
  // celebrating a profile the server does not count as complete (and so does not pay).
  async missing(slug) {
    const rows = (await this.completionRows())
      .filter((r) => r.slug === String(slug || "") && r.isApplicable && !r.isFilled)
      .sort((a, b) => a.order - b.order);
    return [...new Set(rows.map((r) => r.name))];
  }

  // missing() for every profile at once ({ slug: [names] }), for the profile-status page: one pass instead of one per profile
  async missingAll() {
    const rows = (await this.completionRows())
      .filter((r) => r.isApplicable && !r.isFilled)
      .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0) || a.order - b.order);
    const out = {};
    for (const r of rows) (out[r.slug] ||= new Set()).add(r.name);
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v]]));
  }
}

export default new ProfileController(profileModel);
