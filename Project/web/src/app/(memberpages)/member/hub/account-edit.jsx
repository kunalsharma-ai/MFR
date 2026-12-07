"use client";
// My Account edits (Dec 2026):
//   NameEditor      issue #199: edit button next to the name -> First / Middle / Last name, with the warning that a name
//                   can be changed only once. After the change (member.nameChangedAt) the button is gone.
//   LocationEditor  issue #200: Country -> State / Province -> City -> ZIP / postal code, the same choices and checks as
//                   the sign-up form (frontend-1 SignupLocation.jsx), from the same data files (/data/geo, served by the
//                   website). PATCH /api/v1/me/name and /api/v1/me/location check everything again on the server.
import React from "react";
import { api } from "@/util";
import Icon from "./icons.jsx";
import { t } from "./strings";
import { play } from "./sound";

const NAME_OK = /^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u;

export function NameEditor({ member, teen }) {
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState({ first: "", middle: "", last: "" });
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  if (!member || member.nameChangedAt) return null;
  const start = () => {
    setV({ first: member.name?.first || member.firstname || "", middle: member.name?.middle || member.middlename || "", last: member.name?.last || member.lastname || "" });
    setErr("");
    setOpen(true);
  };
  const check = () => {
    if (!v.first.trim()) return t("ne.firstReq");
    if (!teen && !v.last.trim()) return t("ne.lastReq");
    if ([v.first, v.middle, v.last].some((s) => s.trim() && !NAME_OK.test(s.trim()))) return t("ne.chars");
    return "";
  };
  async function save(e) {
    e.preventDefault();
    const bad = check();
    if (bad) { setErr(bad); play("error"); return; }
    setBusy(true);
    setErr("");
    const r = await api.patch("/api/v1/me/name", { first: v.first.trim(), middle: v.middle.trim(), last: v.last.trim() });
    setBusy(false);
    if (r && r.status !== "error") {
      play("complete");
      setOpen(false);
      member.Reload?.(); // the header, the hero and every page read the new name
    } else { setErr(r?.message || t("c.errorTitle")); play("error"); }
  }
  if (!open) {
    return <button type="button" className="ma-name-edit" onClick={start} aria-label={t("ne.edit")} title={t("ne.edit")}><Icon name="sliders" size={16} /></button>;
  }
  return (
    <form className="ma-form ma-name-form" onSubmit={save} aria-label={t("ne.edit")}>
      <div className="ma-form-grid">
        <label><span>{t("ne.first")}</span><input value={v.first} onChange={(e) => setV({ ...v, first: e.target.value })} maxLength={60} autoComplete="given-name" autoFocus /></label>
        <label><span>{t("ne.middle")}</span><input value={v.middle} onChange={(e) => setV({ ...v, middle: e.target.value })} maxLength={60} autoComplete="additional-name" placeholder={t("ne.optional")} /></label>
        <label><span>{teen ? t("ne.lastOpt") : t("ne.last")}</span><input value={v.last} onChange={(e) => setV({ ...v, last: e.target.value })} maxLength={60} autoComplete="family-name" placeholder={teen ? t("ne.optional") : undefined} /></label>
      </div>
      <p className="ma-form-warn" role="note"><Icon name="alert" size={14} /> {t("ne.once")}</p>
      {err ? <p className="ma-err" role="alert">{err}</p> : null}
      <div className="ma-form-actions">
        <button type="submit" className="h-btn h-btn-primary" disabled={busy}><Icon name="check" size={16} /> {busy ? t("c.saving") : t("c.save")}</button>
        <button type="button" className="h-btn h-btn-soft" onClick={() => setOpen(false)} disabled={busy}>{t("c.cancel")}</button>
      </div>
    </form>
  );
}

// ---- location ----
const geoCache = new Map();
function geo(path) {
  if (!geoCache.has(path)) {
    geoCache.set(path, fetch(path, { credentials: "omit" }).then((r) => { if (!r.ok) throw new Error("geo"); return r.json(); }).catch((e) => { geoCache.delete(path); throw e; }));
  }
  return geoCache.get(path);
}
const zipOk = (z, value) => {
  if (!z || !value) return true;
  try { return new RegExp(`^(?:${z})$`, "i").test(String(value).trim()); } catch { return true; }
};
const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

export function LocationEditor({ addr, member, onDone }) {
  const [countries, setCountries] = React.useState(null);
  const [data, setData] = React.useState(null); // { z, s: [{ c, n, ci }] } for the chosen country
  const [loadErr, setLoadErr] = React.useState(false);
  const [v, setV] = React.useState(() => ({ country: String(addr.country || "").toUpperCase(), stateCode: "", state: addr.state || "", manual: false, city: addr.city || "", zip: String(addr.zipcode || "").toUpperCase(), noZip: false }));
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  React.useEffect(() => {
    geo("/data/geo/index.json").then(setCountries).catch(() => setLoadErr(true));
  }, []);
  React.useEffect(() => {
    let live = true;
    setData(null);
    if (!v.country) return undefined;
    geo(`/data/geo/${v.country}.json`).then((d) => {
      if (!live) return;
      setData(d);
      // the saved state is stored by name: pick it in the list when it is there
      setV((s) => {
        if (s.stateCode || !s.state) return s;
        const hit = (d?.s || []).find((x) => same(x.n, s.state));
        return hit ? { ...s, stateCode: hit.c, state: hit.n } : { ...s, manual: (d?.s || []).length > 0 };
      });
    }).catch(() => { if (live) setData({ s: [], z: "" }); });
    return () => { live = false; };
  }, [v.country]);
  const states = data?.s || [];
  const cities = (v.manual ? [] : states.find((s) => s.c === v.stateCode)?.ci) || [];
  // #210: the city is picked from the list for the chosen country + state; a saved city that is not
  // in the list (or "Not listed") keeps the text box so nobody is forced into a wrong city
  const cityPick = cities.find((c) => same(c, v.city)) || "";
  const citySelect = cities.length > 0 && !v.cityManual && (!v.city.trim() || !!cityPick);
  const zipFormat = data?.z || "";
  const check = () => {
    if (!v.country) return t("le.country");
    if (states.length && !v.state.trim()) return t("le.state");
    if (!v.city.trim()) return t("le.city");
    if (!v.noZip && zipFormat && !v.zip.trim()) return t("le.zip");
    if (!v.noZip && !zipOk(zipFormat, v.zip)) return t("le.zipBad");
    return "";
  };
  async function save(e) {
    e.preventDefault();
    const bad = check();
    if (bad) { setErr(bad); play("error"); return; }
    setBusy(true);
    setErr("");
    const body = { country: v.country, city: (citySelect ? cityPick : v.city).trim(), noZip: v.noZip, zipcode: v.noZip ? "" : v.zip.trim() };
    if (v.stateCode && !v.manual) body.stateCode = v.stateCode; else body.state = v.state.trim();
    const r = await api.patch("/api/v1/me/location", body);
    setBusy(false);
    if (r && r.status !== "error") {
      play("complete");
      member?.Reload?.();
      onDone?.();
    } else { setErr(r?.message || t("c.errorTitle")); play("error"); }
  }
  if (loadErr) return <p className="ma-err" role="alert">{t("c.errorTitle")}</p>;
  return (
    <form className="ma-form ma-loc-form" onSubmit={save} aria-label={t("le.edit")}>
      <div className="ma-form-grid two">
        <label className="full"><span>{t("ma.country")}</span>
          <select value={v.country} disabled={!countries} onChange={(e) => setV({ country: e.target.value, stateCode: "", state: "", manual: false, city: "", zip: "", noZip: false })}>
            <option value="" disabled>{countries ? t("le.pick") : t("c.loading")}</option>
            {(countries || []).map((c) => <option key={c.i} value={c.i}>{c.n}</option>)}
          </select>
        </label>
        {v.country ? (
          <>
            <label><span>{states.length ? t("ma.state") : t("le.stateOpt")}</span>
              {states.length && !v.manual ? (
                <select value={v.stateCode} onChange={(e) => {
                  if (e.target.value === "__type") setV({ ...v, stateCode: "", state: "", manual: true, city: "", cityManual: false });
                  else setV({ ...v, stateCode: e.target.value, state: states.find((s) => s.c === e.target.value)?.n || "", manual: false, city: "", cityManual: false });
                }}>
                  <option value="" disabled>{data ? t("le.pick") : t("c.loading")}</option>
                  {states.map((s) => <option key={s.c} value={s.c}>{s.n}</option>)}
                  <option value="__type">{t("le.notListed")}</option>
                </select>
              ) : (
                <input value={v.state} maxLength={80} onChange={(e) => setV({ ...v, state: e.target.value, stateCode: "", manual: true })} autoComplete="address-level1" />
              )}
            </label>
            <label><span>{t("ma.city")}</span>
              {citySelect ? (
                <select value={cityPick} onChange={(e) => {
                  if (e.target.value === "__type") setV({ ...v, city: "", cityManual: true });
                  else setV({ ...v, city: e.target.value, cityManual: false });
                }} autoComplete="address-level2">
                  <option value="" disabled>{t("le.pick")}</option>
                  {cities.map((c) => <option key={c} value={c}>{c}</option>)}
                  <option value="__type">{t("le.notListed")}</option>
                </select>
              ) : (
                <input value={v.city} maxLength={80} onChange={(e) => setV({ ...v, city: e.target.value })} autoComplete="address-level2" />
              )}
            </label>
            <label><span>{zipFormat ? t("ma.zip") : t("le.zipOpt")}</span>
              <input value={v.zip} maxLength={12} disabled={v.noZip} onChange={(e) => setV({ ...v, zip: e.target.value.toUpperCase(), noZip: false })} autoComplete="postal-code" />
            </label>
            <label className="ma-form-check"><input type="checkbox" checked={v.noZip} onChange={(e) => setV({ ...v, noZip: e.target.checked, zip: e.target.checked ? "" : v.zip })} /> <span>{t("le.noZip")}</span></label>
          </>
        ) : null}
      </div>
      {err ? <p className="ma-err" role="alert">{err}</p> : null}
      <div className="ma-form-actions">
        <button type="submit" className="h-btn h-btn-primary" disabled={busy || !data}><Icon name="check" size={16} /> {busy ? t("c.saving") : t("c.save")}</button>
        <button type="button" className="h-btn h-btn-soft" onClick={onDone} disabled={busy}>{t("c.cancel")}</button>
      </div>
    </form>
  );
}
