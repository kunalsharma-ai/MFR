"use client";

import React from "react";
import { useForm } from "react-hook-form";
import { useQuery, useQueries, useMutation, useQueryClient } from "@tanstack/react-query";
import { Grid, FormControl } from "@mui/material";
import { api, Page, getCurrency } from "@/util";
import { readQuestion } from "@/util/questions";
// The date picker (MUI X + dayjs, the largest part of this page's download) is only needed by a date question, so it
// downloads when one is shown (Dec 2026 performance audit). It used to come from the "@/components" Form barrel.
const DateField = React.lazy(() => import("@/components/Form/Date"));
import PhoneElement from "@/app/(memberpages)/survey/components/Phone";
import { typeOf } from "./questionTypes";
import { firstOpen } from "./firstOpen.js";
import CheckboxElement from "@/app/(memberpages)/survey/components/Checkbox";
import { useToast } from "@/hooks";
import { bumpRewards } from "@/hooks/useRewardsRefresh";
import { useI18n } from "./i18n.js";
import { themeOfProfile, progressOf, questionCount } from "./PsHub.jsx";
import { themeVars } from "./themes.js";
import useProfileDark from "@/hooks/useProfileDark";
import { emojiUrl } from "./assets.js";
import { answerIcon } from "./answerIcons.js";
import { questionIcon } from "./optionIcons.js";
import ThemeScene from "./ThemeScene.jsx";
import MemberCard from "./MemberCard.jsx";
import ProgressRing from "./ProgressRing.jsx";
import Celebration from "./Celebration.jsx";
import { tap, ui } from "./sound.js";

// v4.1 click sounds play on the instrument of the member's language (mfr.lang); the hub's Sound setting mutes them
import { soundLang as sndLang } from "./useClickSounds.js";
import { Tiles, Chips, RadioList, Combo, TextInput } from "./Controls.jsx";
import { EXTRA_QUESTIONS, withAdditions } from "./v41Additions.js";
import { IArrow, ICheck, IEdit, IGrid, ILock } from "./Icons.jsx";
// a date question with no range of its own (date of birth) must allow past dates: Form.Date defaults to "from today"
const DOB_RANGE = ["1900-01-01T00:00:00", new Date().toISOString()];


const AUTO_ADVANCE = true; // as in the profile source: a single-answer question moves on by itself (multi-select keeps its Continue button)
const OPTION_TYPES = ["select", "multiselect", "checkbox", "radio"];
// every other type the database may hold (text, number, email, textarea, url…) is typed in, like "text"
const isTyped = (type) => Boolean(type) && !OPTION_TYPES.includes(type) && type !== "phone" && type !== "date";
const safeRe = (p) => { try { return new RegExp(p); } catch { return null; } };
const filled = (v) => !(v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0));
const lower = (x) => String(x ?? "").toLowerCase();
const isOthers = (o) => lower(o?.value) === "others" || lower(o?.label) === "others";
const isSkip = (o) => lower(o?.value) === "prefer_not_to_say" || lower(o?.label) === "prefer not to say";
const isNone = (o) => lower(o?.value) === "none_of_the_above" || lower(o?.label) === "none of the above";
// Questions the member cannot change here: the ones the database marks (isEditable: false, e.g. date of birth, gender) and the country, which
// is taken from the member's IP address at sign-up (the state, city and zip code follow it).
const SIGNUP_LOCKED = new Set(["country"]);
// Issue #213: the phone numbers and the middle name are account details (My Account), not Basic profile answers, so the
// Basic profile does not ask them. If the server still counts one as missing, the save names it as not shown (#162).
const BASIC_SLUGS = new Set(["basic", "teen-basic"]);
const ACCOUNT_FIELDS = new Set(["middlename", "phone", "phone-whatsapp", "alternate-phone", "alternate-phone-whatsapp"]);
export const withoutAccountFields = (pages, slug) => (BASIC_SLUGS.has(String(slug || "").toLowerCase())
  ? pages.map((p) => (Array.isArray(p) ? [p[0], ...p.slice(1).filter((n) => !ACCOUNT_FIELDS.has(n))] : p)).filter((p) => !Array.isArray(p) || p.length > 1)
  : pages);
const isLockedDef = (def) => def?.isEditable === false || SIGNUP_LOCKED.has(def?.name);
// "2002-04-10T00:00:00.000Z" -> "10 Apr 2002" (UTC, so the day never shifts with the time zone)
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T|$)/;
const showDate = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); };

/** Income ranges are shown in the currency of the member's country (the same labels in the question and in the review). */
const moneyRanges = (list, country) => list.sortRange("asc").map((range) => ({ ...range, label: range.label.toMoneyRange(getCurrency(country), "en-IN") }));

/** Same option handling as survey/components/Select.jsx + MultiSelect.jsx. */
function normalizeOptions(raw, def, form, countryFb) {
  let list = Array.isArray(raw) ? raw : [];
  if (def.isMoney) {
    // Issue #157: an income question used to stay hidden when the member's country was not known yet (or a range label
    // could not be read as money): it is now asked with the ranges as the bank words them
    const country = form.watch("country") || countryFb; // the country chosen at sign-up (from the database)
    if (country) { try { list = moneyRanges(list, country); } catch (e) { console.warn("income ranges shown as saved", e); } }
  }
  const out = list.map((o) => (typeof o === "string" ? { label: o, value: o } : { label: o.label, value: o.value, isExclusive: o.isExclusive, describeLabel: o.describeLabel ?? "", img: o.img }));
  if (def.type === "multiselect" || def.type === "select") {
    if (def.hasOthers && !out.some(isOthers)) out.push({ value: "others", label: "Others" });
    if (def.hasSkip && !out.some(isSkip)) out.push({ value: "prefer_not_to_say", label: "Prefer not to say" });
    if (def.hasNone && !out.some(isNone)) out.push({ value: "none_of_the_above", label: "None of the above" });
  }
  return out;
}


function toggleMulti(def, opts, current, value) {
  const cur = Array.isArray(current) ? current : [];
  const opt = opts.find((o) => o.value === value);
  if (cur.includes(value)) return cur.filter((v) => v !== value);
  const exclusiveOn = opts.find((o) => cur.includes(o.value) && o.isExclusive);
  if (exclusiveOn) return cur; // an exclusive answer is selected: nothing else can be added
  if (def.hasNone && isNone(opt)) return [value];
  if (def.hasSkip && isSkip(opt)) return [value];
  if (def.hasOthers && isOthers(opt)) return [value];
  if (opt?.isExclusive) return [value];
  const withoutSpecial = cur.filter((v) => { const o = opts.find((x) => x.value === v); return !(isNone(o) || isSkip(o) || isOthers(o)); });
  const next = [...withoutSpecial, value];
  const max = Number(def.maxSelections);
  return max > 0 ? next.slice(0, max) : next;
}

export const withRequired = (def) => (def && typeof def === "object" ? { ...def, type: def.type === undefined ? def.type : typeOf(def.type), required: def.required ?? def.isRequired !== false } : def);
// the v4.1 questions that are not in the database's question list come from v41Additions.js
const extraArray = (n, v) => (EXTRA_QUESTIONS[n]?.type === "multiselect" && filled(v) && !Array.isArray(v) ? [v] : v);
const questionFn = (n) => async () => {
  if (EXTRA_QUESTIONS[n]) return EXTRA_QUESTIONS[n];
  // sent together with the page's other questions: one request per page instead of one per question (Dec 2026)
  const resp = await readQuestion(n);
  if (resp.status === "error") throw new Error(resp.message);
  // Issue #146: the database stores "isRequired" (true unless set otherwise), the form reads "required". Reading only
  // "required" made every question optional here, so a member could skip one, see "complete", and the server (which
  // needs every required answer) never counted the profile as complete or paid its points.
  // Issue #149: two copies of one question (saved twice) used to count as none, so the question never showed
  // Issue #157: a page name with other capitals or spaces finds the bank's question; it keeps the page's name here so the
  // answer goes where the profile looks for it
  if (resp.data instanceof Array && resp.data.length >= 1) {
    const tidy = String(n).trim().toLowerCase();
    const def = resp.data.find((q) => q?.name === n) || resp.data.find((q) => q?.name === tidy) || resp.data[0];
    return withRequired(def?.name && def.name !== n ? { ...def, name: n } : def);
  }
  return {};
};
const optionFn = (endpoint, name, parentValue, parent) => async () => {
  const extra = EXTRA_QUESTIONS[name];
  if (extra) {
    if (endpoint !== "option") return [];
    if (extra.optionsFrom) return (await api.get(`/api/v1/option/${extra.optionsFrom}`))?.data ?? []; // e.g. the country list
    return extra.options || [];
  }
  // Issue #159: with no parent value to send (no parent question, or the parent not answered) the options are read with
  // GET. A follow-up question then keeps only the options that do not depend on the parent's answer (no parentValue):
  // those are asked whatever the parent says; options tied to a parent answer wait for that answer (POST).
  const hasParent = ![null, undefined, ""].includes(parent);
  if (!hasParent || !filled(parentValue)) {
    // ?free=1: the server keeps only the options that do not depend on the parent's answer, so a follow-up such as
    // city no longer downloads every city before the state is picked (Dec 2026). The filter below stays for an API
    // that does not know the flag yet.
    const resp = await api.get(`/api/v1/${endpoint}/${name}${hasParent && endpoint === "option" ? "?free=1" : ""}`);
    const list = Array.isArray(resp?.data) ? resp.data : resp?.data ?? [];
    if (!hasParent || endpoint !== "option") return hasParent ? [] : list;
    return list.filter((o) => !(Array.isArray(o?.parentValue) && o.parentValue.length));
  }
  const resp = await api.post(`/api/v1/${endpoint}/${name}`, { parentValue });
  return resp?.data ?? [];
};

/* ------------------------------------------------------------------------------------------------ question card */
function QuestionCard({ it, value, form, err, pos, total, secLabel, dir, onAnswer, onNext, onBack, showBack, nextLabel, specify, onSpecify, busy, finishing }) {
  const { t } = useI18n();
  const { def, opts } = it;
  const multi = def.type === "multiselect";
  const optLike = OPTION_TYPES.includes(def.type) && def.type !== "checkbox";
  const items = React.useMemo(() => {
    if (!opts) return [];
    const ctx = { q: def.name, text: def.label, fallback: questionIcon(def.label, def.name, opts.map((o) => [o.label, o.value])) };
    return opts.map((o) => { const x = { label: o.label, value: o.value }; Object.defineProperty(x, "icon", { get() { return this._ic || (this._ic = answerIcon(o.label, o.value, ctx)); }, enumerable: true }); return x; });
  }, [opts, def.name, def.label]);
  let control = null;
  if (optLike) {
    const filterPh = t("q.filter", { n: items.length });
    if (multi) {
      control = items.length <= 6
        ? <Tiles items={items} value={value} multi onToggle={(v) => onAnswer(it, toggleMulti(def, opts, value, v))} />
        : <Chips items={items} value={value} onToggle={(v) => onAnswer(it, toggleMulti(def, opts, value, v))} filterPh={filterPh}
            selectedLabel={t("q.selected", { n: (value || []).length })} noMatch={t("q.noMatch")} moreLabel={(a, b) => t("q.more", { n: a, t: b })} />;
    } else if (items.length <= 6) control = <Tiles items={items} value={value} onToggle={(v) => onAnswer(it, v, true)} />;
    else if (items.length <= 30) control = <RadioList items={items} value={value} onPick={(v) => onAnswer(it, v, true)} filterPh={filterPh} noMatch={t("q.noMatch")} />;
    else control = <Combo key={def.name} items={items} value={value} raw="" onPick={(v) => onAnswer(it, v, true)} onRaw={() => {}} placeholder={t("q.search")}
      noMatch={t("q.noMatch")} onEnter={onNext} moreLabel={(a, b) => t("q.more", { n: a, t: b })} />;
  } else if (isTyped(def.type)) {
    control = <TextInput spec={{ type: def.type === "number" ? "number" : "text" }} long={def.type === "textarea"} value={value} onChange={(v) => onAnswer(it, v)} onEnter={onNext} placeholder={t("q.type")} autoFocus />;
  } else if (def.type === "phone") {
    control = <div className="ps-embed"><PhoneElement disabled={false} form={form} question={def} /></div>;
  } else if (def.type === "date") {
    const errors = form?.formState?.errors;
    control = (
      <div className="ps-embed"><Grid size={12} sx={{ px: 0, py: 1 }}><FormControl fullWidth required={def.required}>
        <React.Suspense fallback={null}><DateField {...form.register(def.name)} control={form.control} disabled={false} validations={{ required: def.required ? "This field is required" : false }} dateRange={def.dateRange || DOB_RANGE} errors={errors?.[def.name]} /></React.Suspense>
      </FormControl></Grid></div>
    );
  } else if (def.type === "checkbox") {
    control = <div className="ps-embed"><CheckboxElement disabled={false} form={form} options={opts} question={def} /></div>;
  }
  const hint = multi ? t("q.multi") : optLike && items.length <= 6 && items.length > 1 ? "" : !optLike && isTyped(def.type) ? t("q.enter") : "";
  return (
    <div className={`qcard ${dir > 0 ? "in-next" : "in-back"} ${err ? "has-err" : ""}`} data-q={def.name}>
      <div className="q-top">
        <span className="q-sec">{secLabel}</span>
        <span className="q-pos">{t("q.pos", { i: pos, n: total })}</span>
        {!def.required && <span className="q-opt">{t("q.optional")}</span>}
      </div>
      <h2 className="q-title" id="q-title" aria-live="polite">
        <img className="q-emoji" src={emojiUrl(questionIcon(def.label, def.name, opts ? opts.map((o) => [o.label, o.value]) : null))} alt="" aria-hidden="true" width="44" height="44" decoding="async" onError={(e) => { const i = e.currentTarget; if (!i.dataset.fb) { i.dataset.fb = "1"; i.src = emojiUrl("sparkles"); } else i.style.visibility = "hidden"; }} />
        <span>{def.label}</span>
      </h2>
      {hint && <p className="q-hint">{hint}</p>}
      <div className="q-control" aria-labelledby="q-title">{control}</div>
      {specify && (
        <div className="other-box">
          <label htmlFor="q-other">✍️ {specify.label || t("q.otherSpecify")}</label>
          <input id="q-other" className="field" value={specify.value || ""} maxLength={120} autoComplete="off" placeholder={t("q.otherPh")}
            onChange={(e) => onSpecify(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onNext(); } }} />
        </div>
      )}
      <p className="q-err" role="alert">{err || ""}</p>
      <div className="q-nav">
        <button type="button" className="btn btn-ghost" onClick={onBack} disabled={finishing} style={{ visibility: showBack ? "visible" : "hidden" }}><IArrow back /> {t("q.back")}</button>
        {/* #212: the last answer's save (and the points refresh after it) takes a moment: show it is working */}
        <button type="button" className={`btn${finishing ? " is-loading" : ""}`} onClick={onNext} disabled={busy || finishing} aria-busy={finishing || undefined}>
          {finishing ? <><span className="btn-spin" aria-hidden="true" /> {t("q.finishing")}</> : <>{nextLabel} <IArrow /></>}
        </button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- review screen */
function ReviewRow({ name, answers, onEdit }) {
  const def = useQuery({ queryKey: ["question", name], queryFn: questionFn(name), enabled: !!name }).data;
  const value = answers?.[name];
  const parent = def?.parent;
  // the parent can be a question of another profile (answered at sign-up): its saved answer is read on its own
  const parentSaved = useQuery({
    queryKey: ["answer-one", parent],
    queryFn: () => api.post("/api/v1/me", { questions: [parent] }).then((r) => r?.data?.[parent]),
    enabled: Boolean(parent) && answers !== undefined && answers?.[parent] === undefined,
  }).data;
  const pv = parent ? answers?.[parent] ?? parentSaved : null;
  const optLike = !!def?.name && OPTION_TYPES.includes(def.type);
  const opts = useQuery({ queryKey: ["option", name, filled(pv) ? pv : null, parent], queryFn: optionFn("option", name, pv, parent), enabled: optLike }).data;
  if (!def?.name || !filled(value)) return null;
  let shown = opts;
  if (def.isMoney && answers?.country && Array.isArray(opts)) { try { shown = moneyRanges(opts, answers.country); } catch { shown = opts; } } // income: the member's currency
  const labelOf = (v) => { const o = Array.isArray(shown) ? shown.find((x) => (typeof x === "string" ? x : x.value) === v) : null; return o ? (typeof o === "string" ? o : o.label) : String(v); };
  const text = Array.isArray(value) ? value.map(labelOf).join(", ") : def.type === "date" || ISO_DATE.test(String(value)) ? showDate(value) : labelOf(value);
  const locked = isLockedDef(def);
  return (
    <li>
      <div><small>{def.label}</small><b>{text}</b></div>
      {locked ? <span className="lock"><ILock /> Locked</span> : <button type="button" className="btn-link edit-one" onClick={onEdit}><IEdit /> Edit</button>}
    </li>
  );
}

function Review({ survey, names, theme, onEdit, onEditOne, onHub, onNext, hasNext, asSurvey }) {
  const { t } = useI18n();
  const answers = useQuery({
    queryKey: ["answers-all", survey.slug],
    queryFn: async () => (await api.post("/api/v1/me", { questions: names })).data,
  }).data;
  return (
    <div className="review qcard in-next">
      <div className="rev-head">
        <span className="rev-badge" aria-hidden="true"><img src={emojiUrl("trophy")} alt="" width="64" height="64" /><span className="rev-tick"><ICheck /></span></span>
        <div>
          <p className="rev-kicker">🏆 {t("d.badge")}</p>
          <h2>{survey.name}</h2>
          <p className="muted">{t("d.sub")}</p>
        </div>
      </div>
      <div className="rev-cta">
        <button type="button" className="btn" onClick={onEdit}><IEdit /> {t("d.editNow")}</button>
        {hasNext && <button type="button" className="btn btn-ghost" onClick={onNext}>{t(asSurvey ? "d.next.survey" : "d.next")} <IArrow /></button>}
      </div>
      <h3 className="rev-h">{t("d.answers")}</h3>
      <ul className="rev-list">{names.map((n) => <ReviewRow key={n} name={n} answers={answers} onEdit={() => onEditOne(n)} />)}</ul>
      <div className="q-nav wrap">
        <button type="button" className="btn btn-ghost" onClick={onHub}><IGrid /> {t(asSurvey ? "d.hub.survey" : "d.hub")}</button>
        <button type="button" className="btn btn-ghost" onClick={onEdit}><IEdit /> {t("d.editAll")}</button>
        {hasNext && <button type="button" className="btn" onClick={onNext}>{t(asSurvey ? "d.next.survey" : "d.next")} <IArrow /></button>}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------------- flow */
// asSurvey: a profile filled from the Survey section: the wording says survey instead of profile (Next survey, Back to surveys)
export default function PsFlow({ survey, user, endpage = "/api/v1/me/profile", onHub, onNextProfile, hasNext, onSaved, asSurvey = false }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  // the profile's pages as the database has them, with the v4.1 questions added where the package puts them
  const extraCat = /minor/.test(String(user?.category || "")) ? "minor" : "b2c";
  // Issue #162: the question bank keeps names trimmed and in lower case; a page that names one otherwise saved the answer
  // under a name the server never reads, so the profile never completed
  const pages = React.useMemo(() => withoutAccountFields(withAdditions((survey.pages || []).map((p) => (Array.isArray(p) ? [p[0], ...p.slice(1).map((n) => String(n ?? "").trim().toLowerCase())] : p)), extraCat, survey.slug), survey.slug), [survey.pages, survey.slug, extraCat]);
  const th = React.useMemo(() => themeOfProfile(survey), [survey]);
  // issue #231: the profile form follows the hub's dark / night mode (useProfileDark is kept in step by hub/prefs.js);
  // it was always drawn in the light colours, so in dark mode the page stayed light and the question text faded out
  const [darkUI] = useProfileDark();
  const vars = React.useMemo(() => themeVars(th, darkUI), [th, darkUI]);
  const wasDone = progressOf(survey).done;
  const [mode, setMode] = React.useState(wasDone ? "review" : "q");
  const [pageIdx, setPageIdx] = React.useState(0);
  const [curName, setCurName] = React.useState(null);
  const [dir, setDir] = React.useState(1);
  const [err, setErr] = React.useState("");
  const [party, setParty] = React.useState(false);
  const [specifyOpen, setSpecifyOpen] = React.useState({});
  const [editOne, setEditOne] = React.useState(null); // the review screen's Edit button: only this question is asked, and its button says Update
  const form = useForm({ mode: "onChange" });
  const nextRef = React.useRef(() => {});
  const [note, setNote] = React.useState(null); // v4.1 toast: "Section complete!"
  const toast = (text) => { const id = Date.now(); setNote({ id, text }); setTimeout(() => setNote((n) => (n?.id === id ? null : n)), 2200); };
  const asked = React.useRef(new Set()); // questions already shown on this page
  const resume = React.useRef(null); // while questions listed before their parent are asked: the question the member had reached
  const deferred = React.useRef(null); // Continue / an auto-advance that waits for a follow-up question still loading
  const top = React.useRef(null);

  // An unfinished profile opens at its first question still without an answer (Dec 2026: the "please complete your profile"
  // pop-up leads here), not at question 1. The server says which one; without an answer in time it starts at the beginning.
  const [starting, setStarting] = React.useState(!wasDone);
  React.useEffect(() => {
    if (wasDone) return undefined;
    let live = true;
    const slow = new Promise((r) => { setTimeout(r, 4000); });
    Promise.race([Promise.resolve(api.get("/api/v1/me/profile-status")), slow]).catch(() => null).then((r) => {
      if (!live) return;
      const row = (Array.isArray(r?.data) ? r.data : []).find((x) => x?.slug === String(survey.slug || "").trim().toLowerCase());
      const start = firstOpen(pages, row?.missing);
      if (start) {
        resume.current = start.name; // the answers saved after it are kept
        setPageIdx(start.page); setCurName(start.name); setMode("q");
      }
      setStarting(false);
    });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- names on the current page (Survey.jsx: phone-whatsapp pairs are added, duplicates removed)
  const page = pages[pageIdx] || [];
  const names = React.useMemo(() => {
    const q = [...page];
    if (q.includes("phone")) q.push("phone-whatsapp");
    if (q.includes("alternate-phone")) q.push("alternate-phone-whatsapp");
    return [...new Set(q)];
  }, [page]);
  const list = names.slice(1);
  const allNames = React.useMemo(() => [...new Set(pages.flatMap((p) => p.slice(1)))], [pages]);

  // ---- saved answers of the page go into the form (Survey.jsx)
  const meQ = useQuery({
    queryKey: ["answers", page?.[0], pageIdx],
    queryFn: async () => {
      // "country" is always asked for (not shown): state, city, zip code, currency options follow the country the
      // member picked at sign-up, whichever page of the profile they are on.
      const resp = await api.post("/api/v1/me", { questions: names.includes("country") ? names : [...names, "country"] });
      Object.entries(resp.data || {}).filter(([k]) => names.includes(k)).forEach(([k, v]) => { form.setValue(k, extraArray(k, v)); if (k === "age") form.setValue(k, ""); });
      return resp.data;
    },
    enabled: mode === "q" && Boolean(page?.length),
  });
  const phoneHas = Boolean(meQ.data?.phone);
  const countryFb = meQ.data?.country;

  // ---- question definitions + options (Question.jsx)
  const defQs = useQueries({ queries: list.map((n) => ({ queryKey: ["question", n], queryFn: questionFn(n), enabled: Boolean(n) && mode === "q" })) });
  // Piping: a question that depends on another one (its parent) is shown from the parent's answer. A parent that is not on this page - answered at
  // sign-up, or on another profile - is read from the member's saved answers, so the children follow what the member already answered.
  const outsideParents = [...new Set(defQs.map((q) => q.data?.parent).filter((p) => p && !names.includes(p)))];
  const parentsQ = useQuery({
    queryKey: ["answers-parents", outsideParents.join(",")],
    queryFn: async () => (await api.post("/api/v1/me", { questions: outsideParents })).data || {},
    enabled: mode === "q" && outsideParents.length > 0,
  });
  const watchOf = (name) => form.watch(name) ?? (name === "country" ? countryFb : undefined) ?? parentsQ.data?.[name];
  const optQs = useQueries({
    queries: list.map((n, i) => {
      const def = defQs[i]?.data;
      const parent = def?.parent;
      const pv = parent ? watchOf(parent) : null;
      const kind = def?.name && OPTION_TYPES.includes(def.type) ? "option" : def?.name && isTyped(def.type) ? "validation" : null;
      // Issue #159: an option question is read even before its parent is answered (its options may not depend on it)
      return { queryKey: [kind || "none", n, filled(pv) ? pv : null, parent], queryFn: optionFn(kind, n, pv, parent), enabled: Boolean(kind) && (!parent || kind === "option" || filled(pv)) && mode === "q" };
    }),
  });
  const items = list.map((n, i) => {
    const dq = defQs[i]; const oq = optQs[i]; const def = dq?.data;
    let status = "hidden"; let opts = null; let pattern = null; let chain = false; // chain: hidden because of the question above it
    if (n === "alternate-phone-whatsapp" || (n === "alternate-phone" && !phoneHas)) status = "hidden";
    else if (dq?.isLoading) status = "pending";
    else if (dq?.isError || !def?.name) status = "hidden";
    else {
      const parent = def.parent; const pv = parent ? watchOf(parent) : null;
      if (OPTION_TYPES.includes(def.type)) {
        // Issue #159: a follow-up whose parent is not answered is asked when it has options that do not depend on it
        if (oq?.isLoading) status = "pending";
        else {
          opts = normalizeOptions(oq?.data, def, form, countryFb);
          const waitsForParent = Boolean(parent) && !filled(pv) && !(opts && opts.length);
          status = waitsForParent || !opts || (opts.length === 0 && def.type !== "checkbox") ? "hidden" : "visible";
          chain = status === "hidden" && Boolean(parent);
        }
      } else if (isTyped(def.type)) {
        // asked whether or not the database has a validation pattern for it (as the classic survey form does)
        if (parent && !filled(pv)) { status = "hidden"; chain = true; }
        else if (oq?.isLoading) status = "pending";
        else { pattern = oq?.data?.pattern ? safeRe(oq.data.pattern) : null; status = "visible"; }
      } else if (def.type === "phone" || def.type === "date") status = "visible";
    }
    return { name: n, def, opts, pattern, status, chain, locked: isLockedDef(def) };
  });
  const waiting = items.some((x) => x.status === "pending");
  // Chained questions (Kunal, 30 Nov 2026): a question hidden because of the question above it (that one is hidden, empty, or
  // its answer offers nothing here) loses any old answer, so the questions under it hide too and nothing stale is saved. This
  // runs only once the page's saved answers and its outside parents have loaded, so a slow read never clears an answer.
  const hiddenRef = React.useRef(new Set());
  // Issue #162: every question the form could not show this member (hidden, no options, waiting for a parent), across the
  // pages it went through. The save names them (_hidden) so the server does not wait for answers nobody can give.
  const unseenRef = React.useRef(new Set());
  const settled = mode === "q" && !waiting && !meQ.isFetching && !parentsQ.isFetching && !defQs.some((q) => q.isLoading);
  const chainKey = items.map((x) => `${x.name}:${x.chain ? 1 : 0}`).join(",");
  React.useEffect(() => {
    if (!settled) return;
    items.forEach((x) => {
      if (x.status === "visible") { unseenRef.current.delete(x.name); hiddenRef.current.delete(x.name); return; }
      if (x.status === "hidden") unseenRef.current.add(x.name);
      if (!x.chain || x.locked) return;
      hiddenRef.current.add(x.name);
      if (filled(form.getValues(x.name))) { form.setValue(x.name, null); form.setValue(`${x.name}_specify`, null); }
    });
  }, [settled, chainKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // what a save sends for the hidden chained questions: empty, so the server clears them and the questions under them
  const withHiddenCleared = (data) => { const out = { ...data }; hiddenRef.current.forEach((n) => { out[n] = null; }); return out; };
  // Update on the review screen asks only the edited question and the questions that depend on it (children, grandchildren...)
  const descendantsOf = (name) => {
    const out = new Set();
    const walk = (n) => (items.find((x) => x.name === n)?.def?.children || []).forEach((c) => { if (!out.has(c)) { out.add(c); walk(c); } });
    walk(name);
    return out;
  };
  const editSet = editOne ? new Set([editOne, ...descendantsOf(editOne)]) : null;
  // a locked question the member already has an answer for (date of birth, gender; the country from sign-up) is never asked again
  const hasAnswer = (x) => filled(form.getValues(x.name)) || (x.name === "country" && filled(countryFb));
  const flow = items.filter((x) => x.status === "visible" && !(x.locked && hasAnswer(x)) && (!editSet || editSet.has(x.name)));
  let idx = curName === "__last" ? flow.length - 1 : flow.findIndex((x) => x.name === curName);
  if (idx < 0) idx = 0;
  const cur = flow[idx];

  // a page with nothing to ask (after everything loaded) moves on / finishes
  React.useEffect(() => {
    if (mode !== "q" || waiting || !defQs.length || defQs.some((q) => q.isLoading)) return;
    // the question of an Edit button is not on the page (nothing to ask any more): back to the answers
    if (editOne) { if (!flow.some((x) => x.name === editOne)) { setEditOne(null); setMode("review"); } return; }
    if (cur || starting) return;
    if (pageIdx + 1 < pages.length) { setPageIdx(pageIdx + 1); setCurName(null); } else setMode("review");
  }, [mode, waiting, cur, pageIdx, pages.length, defQs, editOne, starting]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => { top.current?.scrollIntoView?.({ block: "start", behavior: "smooth" }); }, [cur?.name, mode]);

  // ---- saving (Survey.jsx)
  // Issue #144: only this profile's own questions (and their "please specify" text) are sent. Picking an answer clears the
  // question's children in the form, and some children live in other profiles: sending those (still locked until the
  // About You profiles are done) made the server refuse the whole save.
  const own = React.useMemo(() => new Set(allNames.flatMap((n) => [n, `${n}_specify`])), [allNames]);
  const ownOnly = (data) => Object.fromEntries(Object.entries(data || {}).filter(([k]) => own.has(k)));
  // Issue #146: the save names this profile, and the API answers whether it now counts it as complete (and paid it)
  const saveUrl = survey?.slug ? `${endpage}${endpage.includes("?") ? "&" : "?"}profile=${encodeURIComponent(String(survey.slug).toLowerCase())}` : endpage;
  const [finishing, setFinishing] = React.useState(false);
  const save = useMutation({
    onMutate: () => setFinishing(true),
    mutationFn: async (data) => {
      const r = await api.patch(saveUrl, { ...ownOnly(data), respID: survey.respID, _hidden: [...unseenRef.current] });
      // Issue #162: still incomplete only because of questions this form cannot show (not on its pages, or hidden here):
      // the server is told so once, and the profile completes when every question shown was answered
      const missing = Array.isArray(r?.data?.missing) ? r.data.missing : [];
      if (r?.status !== "error" && r?.data?.complete === false && missing.length && missing.every((n) => !canShow(n))) {
        const again = await api.patch(saveUrl, { _hidden: missing });
        if (again && again.status !== "error" && again.data) return again;
      }
      return r;
    },
    onSuccess: (r) => {
      // Issue #142: the API answers a refused save with { status: "error" } (not a thrown error), so check it here: never
      // show "complete" for answers the server did not keep. The answers stay on the screen and the member can try again.
      if (!r || r.status === "error") { setFinishing(false); ui("error"); setErr(r?.message || t("q.saveFailed")); return; }
      qc.invalidateQueries({ queryKey: ["profiles"] });
      qc.invalidateQueries({ queryKey: ["answers-all", survey.slug] });
      // Issue #154: the save settled the profile on the server (points + Quality Score). Every screen that shows them
      // (Reward points, Recent rewards, Activity, survey history, the Prize Machine) reads them again now, once.
      qc.invalidateQueries({ queryKey: ["ps-points"] });
      bumpRewards();
      // Issue #146: the server still counts the profile as incomplete (so it paid nothing): no "complete" pop-up. Take the
      // member to the first question it still needs instead.
      const incomplete = !editOne && r.data?.complete === false;
      // the API has just paid the profile's points: refresh the Prize Machine / balance before the pop-up shows them
      Promise.resolve(onSaved?.()).catch((e) => console.log(e)).finally(() => {
        setFinishing(false);
        if (incomplete) return goToMissing(r.data.missing);
        if (editOne) { setEditOne(null); setMode("review"); } else if (wasDone) setMode("review"); else { ui("complete"); setParty(true); }
      });
    },
    onError: (e) => { console.log(e); setFinishing(false); ui("error"); useToast(e); },
  });
  // a question the form can ask: on one of this profile's pages and not hidden for this member
  const canShow = (n) => { const k = String(n ?? "").trim().toLowerCase(); return allNames.includes(k) && !unseenRef.current.has(k); };
  const goToMissing = (missing) => {
    ui("error");
    setErr(t("q.stillMissing"));
    const names = Array.isArray(missing) ? missing : [];
    const name = names.map((n) => String(n ?? "").trim().toLowerCase()).find(canShow);
    const at = name ? pages.findIndex((p) => p.slice(1).includes(name)) : -1;
    asked.current = new Set();
    setEditOne(null);
    setPageIdx(at >= 0 ? at : 0); setCurName(name || null); setDir(-1); setMode("q");
  };
  // Issue #142: a form check that fails at the end (a field another page owns) used to do nothing at all: say which answer
  // needs a look and go back to it instead of leaving the member on a Finish button that does not save.
  // Issue #160: a field the form registered once (a phone or date question) but now hides could fail that check for good:
  // the member was sent back to a question they could not see and Finish never saved. Every shown question is already
  // checked on Next, so when the same field fails again the answers are saved and the server says what is still missing.
  const failedCheck = React.useRef("");
  const submit = () => finishing || save.isPending ? undefined : form.handleSubmit(
    (data) => { failedCheck.current = ""; save.mutate(withHiddenCleared(data)); },
    (errors) => {
      const name = Object.keys(errors || {})[0];
      console.log("profile form check failed", errors);
      if (name && failedCheck.current === name) { failedCheck.current = ""; form.clearErrors(); save.mutate(withHiddenCleared(form.getValues())); return; }
      failedCheck.current = name || "";
      ui("error");
      setErr(errors?.[name]?.message || t("q.saveFailed"));
      const at = name ? pages.findIndex((p) => p.slice(1).includes(name)) : -1;
      if (at >= 0) { setPageIdx(at); setCurName(name); setDir(-1); setMode("q"); setErr(errors?.[name]?.message || t("q.saveFailed")); }
    },
  )();
  // Save and close (Kunal, 30 Nov 2026): a profile can be left half done. What is answered so far is saved; the points are
  // paid only when the profile is complete (the server pays at 100 %), and the member carries on later where they stopped.
  const draft = useMutation({
    mutationFn: (data) => api.patch(endpage, { ...ownOnly(data), respID: survey.respID }),
    onSuccess: (r) => {
      if (r?.status === "error") { ui("error"); setErr(r.message || t("q.saveFailed")); return; }
      qc.invalidateQueries({ queryKey: ["profiles"] });
      qc.invalidateQueries({ queryKey: ["answers-all", survey.slug] });
      // a draft that answers the last open question completes the profile as well (issue #154: same refresh as Finish)
      if (r?.data?.paid || r?.data?.quality) { qc.invalidateQueries({ queryKey: ["ps-points"] }); bumpRewards(); }
      Promise.resolve(onSaved?.()).catch((e) => console.log(e)).finally(() => onHub());
    },
    onError: (e) => { console.log(e); ui("error"); setErr(t("q.saveFailed")); },
  });
  const saveAndClose = () => {
    const values = form.getValues();
    const data = {};
    Object.entries(values).forEach(([k, v]) => { if (k !== "respID" && filled(v)) data[k] = v; });
    const out = ownOnly(withHiddenCleared(data));
    if (!Object.keys(out).length) { onHub(); return; }
    draft.mutate(out);
  };
  // Update on the review screen: only the edited answer and the answers under it are saved (PATCH takes any number of answers);
  // an answer that was cleared because its parent changed is saved empty, so no old child answer stays behind
  const saveEdited = () => {
    const data = {};
    (editSet ? [...editSet] : []).forEach((n) => {
      const v = form.getValues(n);
      if (v === undefined) return;
      data[n] = v;
      const specify = form.getValues(`${n}_specify`);
      if (filled(specify)) data[`${n}_specify`] = specify;
    });
    save.mutate(data);
  };
  const startEditOne = (name) => {
    const at = pages.findIndex((p) => p.slice(1).includes(name));
    setPageIdx(Math.max(0, at)); setCurName(name); setDir(1); setErr(""); setEditOne(name); setMode("q");
  };

  // ---- answering: children reset + "clear later questions on this page" (Survey.jsx / Select.jsx)
  const answer = (it, value, auto) => {
    const { def, name } = it;
    const prev = form.getValues(name); // before the change: tells a pick from an un-pick for the click sound
    form.setValue(name, value, { shouldDirty: true });
    (def.children || []).forEach((c) => form.setValue(c, null));
    if (editOne) descendantsOf(name).forEach((c) => form.setValue(c, null));
    // (a profile may list a question twice: the list is de-duplicated, and the answered question itself is never cleared)
    const order = [...new Set((pages[pageIdx] || []).slice(1))]; const at = order.indexOf(name);
    // (a question whose definition has not loaded yet is left alone: it may be a locked sign-up answer such as the e-mail)
    if (at >= 0 && !editOne && !resume.current) order.slice(at + 1).forEach((q) => { const d = items.find((x) => x.name === q)?.def; if (q !== name && d?.name && !isLockedDef(d)) form.setValue(q, null); }); // never a locked one (e.g. the sign-up country)
    setErr("");
    if (Array.isArray(it.opts) && it.opts.length) {
      const picked = Array.isArray(value) ? value.find((v) => !(Array.isArray(prev) && prev.includes(v))) : value;
      const removed = Array.isArray(value) && picked === undefined;
      tap(sndLang(), Math.max(0, it.opts.findIndex((o) => o.value === (removed ? (prev || []).find((v) => !value.includes(v)) : picked))), removed ? "unpick" : "pick");
    }
    const opt = (it.opts || []).find((o) => o.value === value);
    const needsSpecify = def.type === "select" && (value === "others" || filled(opt?.describeLabel));
    setSpecifyOpen((s) => ({ ...s, [name]: needsSpecify }));
    if (AUTO_ADVANCE && auto && !needsSpecify && !editOne) setTimeout(() => nextRef.current(), 420); // 420 ms like the source: the pick animation is seen first
  };
  const specifyFor = (it) => {
    const { def, name } = it; const value = form.getValues(name);
    if (def.type === "select") {
      const opt = (it.opts || []).find((o) => o.value === value);
      if (value === "others" || filled(opt?.describeLabel)) return { label: filled(opt?.describeLabel) ? opt.describeLabel : "Please Specify", value: form.getValues(`${name}_specify`) };
    }
    if (def.type === "multiselect") {
      const picked = (it.opts || []).filter((o) => (Array.isArray(value) ? value : []).includes(o.value) && filled(o.describeLabel));
      if (picked.length) return { label: picked[0].describeLabel, value: form.getValues(`${name}_specify`) };
    }
    return null;
  };

  // ---- Next / Back
  const validate = async (it) => {
    const { def, name } = it; const v = form.getValues(name);
    if (["phone", "date", "checkbox"].includes(def.type)) { const ok = await form.trigger(name); return ok ? "" : (form.formState.errors?.[name]?.message || "Please check this answer."); }
    if (def.required && !filled(v)) return "This field is required";
    if (isTyped(def.type) && it.pattern && filled(v) && !it.pattern.test(String(v))) return "Please enter a valid value";
    return "";
  };
  // A follow-up question (one that depends on the answer just given) is still loading when it sits between this question and the next
  // one shown: moving on now would skip it. The move waits for it instead and happens by itself once it has loaded.
  const loadingAhead = () => {
    const at = items.findIndex((x) => x.name === cur?.name);
    const nextShown = flow[idx + 1];
    const until = nextShown ? items.findIndex((x) => x.name === nextShown.name) : items.length;
    return items.slice(at + 1, until).some((x) => x.status === "pending");
  };
  const onNext = async () => {
    if (!cur) return;
    const msg = await validate(cur);
    if (msg) { setErr(msg); return; }
    if (loadingAhead()) { deferred.current = cur.name; setErr(""); return; }
    deferred.current = null;
    if (editOne) {
      if (idx < flow.length - 1) { setErr(""); setDir(1); setCurName(flow[idx + 1].name); return; } // the next question under the edited one
      saveEdited();
      return;
    }
    if (page.includes("age")) {
      const age = form.getValues("age"); const dob = new Date(user?.dob);
      if (age !== undefined && age !== null && age !== "" && new Date().getFullYear() - dob.getFullYear() !== Number(age)) { setErr("The age you entered doesn't match the information on your profile. Please check and correct it."); return; }
    }
    setErr(""); setDir(1);
    asked.current.add(cur.name);
    // A question listed before the one it depends on appears only once that one is answered: it is asked then (and any others like
    // it), and the flow goes on from where the member was. Answers given meanwhile clear nothing.
    const posIn = (n) => list.indexOf(n);
    const from = resume.current || cur.name;
    const missed = flow.find((x) => x.def?.parent && posIn(x.def.parent) > posIn(x.name) && posIn(x.name) < posIn(from) && !asked.current.has(x.name) && !filled(form.getValues(x.name)));
    if (missed) { resume.current = from; ui("next"); setCurName(missed.name); return; }
    if (resume.current) {
      const ahead = flow.find((x) => posIn(x.name) > posIn(from) && !asked.current.has(x.name));
      if (ahead) { resume.current = null; ui("next"); setCurName(ahead.name); return; }
      if (waiting) { deferred.current = cur.name; return; } // a question still loading may be the next one
      resume.current = null; // everything on the page was asked: the page ends
    } else if (idx < flow.length - 1) { ui("next"); setCurName(flow[idx + 1].name); return; }
    else if (waiting) { deferred.current = cur.name; return; } // last question shown, but one that depends on it is still loading
    if (pageIdx + 1 < pages.length) { asked.current = new Set(); ui("section"); toast(t("q.sectionDone")); setPageIdx(pageIdx + 1); setCurName(null); return; }
    submit();
  };
  nextRef.current = onNext;
  const pendingKey = items.map((x) => x.status[0]).join("");
  React.useEffect(() => {
    if (deferred.current && cur?.name === deferred.current && !loadingAhead()) { deferred.current = null; onNext(); }
  }, [pendingKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const onBack = () => {
    deferred.current = null; resume.current = null;
    ui("back");
    setErr(""); setDir(-1);
    if (editOne) { setEditOne(null); setMode("review"); return; }
    if (idx > 0) setCurName(flow[idx - 1].name);
    else if (pageIdx > 0) { setPageIdx(pageIdx - 1); setCurName("__last"); }
    else if (wasDone) setMode("review");
    else onHub();
  };

  const total = questionCount(survey);
  const done = progressOf(survey).done;
  const pct = done ? 100 : Math.max(0, Math.min(99, Math.round(((pageIdx + (flow.length ? idx / flow.length : 0)) / Math.max(1, pages.length)) * 100)));
  const lastQ = pageIdx + 1 >= pages.length && idx >= flow.length - 1 && !waiting;
  const colors = [...th.c.slice(5), "#ffd36a", "#ffa200"];
  return (
    <div className={`flow w-${th.id} card-${th.card} ${th.dark || darkUI ? "is-dark" : ""}`} style={{ ...vars, minHeight: "calc(100vh - 70px)" }} ref={top}>
      <ThemeScene theme={th} />
      <div className="flow-in">
        <aside className="panel" aria-label={survey.name}>
          <button type="button" className="btn-link panel-back" onClick={onHub}><IArrow back /> {t(asSurvey ? "q.surveys" : "q.profiles")}</button>
          {mode === "q" && !editOne ? (
            <button type="button" className="btn btn-ghost panel-save" onClick={saveAndClose} disabled={draft.isPending || save.isPending}>
              {draft.isPending ? "…" : t("q.saveClose")}
            </button>
          ) : null}
          {mode === "q" && !editOne && !done ? <p className="panel-save-note">{t("q.saveCloseNote")}</p> : null}
          <h1 className="panel-name">{survey.name}</h1>
          <MemberCard theme={th} variant="panel" name={survey.name} done={mode === "review"}>
            <span className="mc-bar"><i style={{ transform: `scaleX(${(mode === "review" ? 100 : pct) / 100})` }} /></span>
          </MemberCard>
          <div className="panel-prog">
            <ProgressRing pct={mode === "review" ? 100 : pct} size={58} stroke={6} label={`${mode === "review" ? 100 : pct}%`}><b>{mode === "review" ? 100 : pct}%</b></ProgressRing>
            <div className="panel-bar">
              <b>{t("hub.progress", { p: mode === "review" ? 100 : pct })}</b>
              <small>{mode === "q" ? t("q.left", { n: Math.max(0, flow.length - idx) }) : t("hub.done")}</small>
            </div>
          </div>
          {pages.length > 1 && (
            <ol className="panel-secs">
              {pages.map((p, i) => (
                <li key={p[0] + i} className={`${i < pageIdx || mode === "review" ? "done" : ""} ${mode === "q" && i === pageIdx ? "cur" : ""}`}>
                  <span className="sec-dot" aria-hidden="true">{i < pageIdx || mode === "review" ? <ICheck /> : null}</span><span>{p[0]}</span>
                </li>
              ))}
            </ol>
          )}
        </aside>
        <main className="stage" id="main">
          {mode === "review" ? (
            <Review survey={survey} names={allNames} theme={th} hasNext={hasNext} asSurvey={asSurvey} onHub={onHub} onNext={onNextProfile}
              onEdit={() => { setPageIdx(0); setCurName(null); setEditOne(null); setMode("q"); }} onEditOne={startEditOne} />
          ) : cur && !starting ? (
            <QuestionCard key={cur.name + ":" + pageIdx} it={cur} form={form} value={form.watch(cur.name)} err={err} dir={dir}
              pos={idx + 1} total={flow.length + (waiting ? 1 : 0)} secLabel={pages.length > 1 ? page[0] : survey.name}
              onAnswer={answer} onNext={onNext} onBack={onBack} showBack={idx > 0 || pageIdx > 0 || wasDone || true}
              nextLabel={editOne ? (idx < flow.length - 1 || waiting ? t("q.next") : save.isPending ? "…" : t("q.update")) : lastQ ? (save.isPending ? "…" : "Finish") : t("q.next")} busy={save.isPending} finishing={finishing}
              specify={specifyOpen[cur.name] || specifyFor(cur) ? specifyFor(cur) : null}
              onSpecify={(v) => { form.setValue(`${cur.name}_specify`, v); setErr(""); }} />
          ) : (
            <div className="qcard in-next" aria-busy="true">
              <span className="sk sk-chip" /><span className="sk sk-h" /><span className="sk sk-h short" />
              <div className="sk-tiles"><span className="sk" /><span className="sk" /><span className="sk" /><span className="sk" /></div>
              <p className="sr-only">{t("q.loading")}</p>
            </div>
          )}
        </main>
      </div>
      {note && <div className="toasts" role="status" aria-live="polite"><div className="toast" key={note.id}>🎉 {note.text}</div></div>}
      {party && (
        <Celebration survey={asSurvey} meta={{ s: survey.slug, c: "b2c" }} theme={th} name={survey.name} icon={th.icon} colors={colors}
          onClose={() => { setParty(false); setMode("review"); }} onEdit={() => { setParty(false); setPageIdx(0); setCurName(null); setMode("q"); }}
          onNext={() => { setParty(false); hasNext ? onNextProfile() : onHub(); }} onHub={() => { setParty(false); onHub(); }} />
      )}
    </div>
  );
}
