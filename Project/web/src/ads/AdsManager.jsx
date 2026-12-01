"use client";
// Admin › Ads: the ad manager for the website and the member area (API: /api/v1/ads/admin/*, see Project/api/app/ads).
//   Campaigns  create / edit an ad, pick its ad spaces, devices, priority and dates, preview it, and move it through
//              draft → pending approval → scheduled / active → paused → expired (a SECOND admin approves; rejected
//              ads go back to draft). Editing a live ad sends it back for approval.
//   Ad spaces  every slot with its page, section, format and sizes; switch any one off. Plus the pages that never
//              carry ads and why.
//   Reports    impressions, unique views, clicks, CTR and engagement by campaign, advertiser, page, device and space,
//              per day; CSV export.
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/util";
import "./ads-admin.css";

const STATUS = {
  draft: ["Draft", "#6B7493"], pending: ["Pending approval", "#B86E00"], scheduled: ["Scheduled", "#2F6BFF"], active: ["Active", "#0C8A5F"],
  paused: ["Paused", "#8B5CF6"], expired: ["Expired", "#56607D"], rejected: ["Rejected", "#CC2F45"],
};
const ACTIONS = {
  draft: [["submit", "Send for approval"]],
  rejected: [["submit", "Send again"], ["redraft", "Back to draft"]],
  pending: [["approve", "Approve"], ["reject", "Reject"], ["redraft", "Back to draft"]],
  scheduled: [["pause", "Pause"], ["end", "End now"]],
  active: [["pause", "Pause"], ["end", "End now"]],
  paused: [["resume", "Resume"], ["end", "End now"]],
  expired: [],
};
const EMPTY = { name: "", advertiser: "", kind: "sponsor", category: "", title: "", body: "", cta: "Learn more", url: "https://", image: "", video: "", videoSecs: 0, mark: "", icon: "sparkle", art: "orbit", c1: "#2F6BFF", c2: "#14C9B5", points: [], teenSafe: false, startAt: "", endAt: "", placements: [] };
const n = (v) => (v || 0).toLocaleString();
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");

function Chip({ s }) {
  const [label, c] = STATUS[s] || [s, "#6B7493"];
  return <span className="am-chip" style={{ "--c": c }}>{label}</span>;
}

// The preview uses the same two looks as the live ads (paid = Sponsored, house = Frequent Research family).
export function AdPreview({ ad, compact }) {
  const house = ad.kind === "house";
  return (
    <div className={`am-prev ${house ? "house" : "sponsor"} ${compact ? "compact" : ""}`} style={{ "--c1": ad.c1, "--c2": ad.c2 }}>
      <span className="am-prev-art">{ad.image ? <img src={ad.image} alt="" /> : <i>{(ad.mark || ad.advertiser || "?").slice(0, 3)}</i>}{ad.video ? <b className="am-prev-play">▶</b> : null}</span>
      <span className="am-prev-copy">
        <small>{house ? <><em>FR</em> From the Frequent Research family</> : "Sponsored"}{ad.demo ? <strong> DEMO</strong> : null}</small>
        <span className="am-prev-brand">{ad.advertiser || "Advertiser"}</span>
        <b>{ad.title || "Ad title"}</b>
        {compact ? null : <span>{ad.body}</span>}
        <span className="am-prev-cta">{ad.cta || "Learn more"} →</span>
      </span>
    </div>
  );
}

function Editor({ value, slots, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ ...EMPTY, ...value, startAt: day(value?.startAt), endAt: day(value?.endAt), points: value?.points || [] }));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? (e.target.type === "checkbox" ? e.target.checked : e.target.value) : e }));
  const on = (id) => f.placements.find((p) => p.slot === id);
  const toggle = (s) => setF((x) => ({ ...x, placements: on(s.id) ? x.placements.filter((p) => p.slot !== s.id) : [...x.placements, { slot: s.id, priority: 5, devices: { desktop: true, tablet: true, mobile: true }, perVisit: 0 }] }));
  const setP = (id, patch) => setF((x) => ({ ...x, placements: x.placements.map((p) => (p.slot === id ? { ...p, ...patch, devices: { ...p.devices, ...(patch.devices || {}) } } : p)) }));
  const upload = async (e, field) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const r = await api.post("/api/v1/ads/admin/upload", fd);
    if (r?.status === "success") setF((x) => ({ ...x, [field]: r.data.url }));
    else setErr(r?.message || "Upload failed");
  };
  const save = async () => {
    setBusy(true); setErr("");
    const body = { ...f, points: f.points.filter(Boolean), startAt: f.startAt || null, endAt: f.endAt || null };
    const r = value?.id ? await api.put(`/api/v1/ads/admin/campaigns/${value.id}`, body) : await api.post("/api/v1/ads/admin/campaigns", body);
    setBusy(false);
    if (r?.status === "success") onSaved(r.data);
    else setErr(r?.message || "Could not save");
  };
  const allowed = slots.filter((s) => (s.allow === "house" ? f.kind === "house" : true) && (!s.teen || (f.kind === "house" && f.teenSafe)));
  return (
    <div className="am-modal" role="dialog" aria-modal="true" aria-labelledby="am-ed-t">
      <div className="am-sheet">
        <header className="am-sheet-head">
          <h2 id="am-ed-t">{value?.id ? "Edit ad" : "New ad"}</h2>
          {value?.id && ["active", "scheduled", "paused"].includes(value.status) ? <p className="am-warn">Changing the text, link or media of a live ad sends it back for approval.</p> : null}
          <button type="button" className="am-x" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="am-ed">
          <div className="am-form">
            <fieldset>
              <legend>Advertisement</legend>
              <label>Campaign name<input value={f.name} onChange={set("name")} maxLength={80} /></label>
              <label>Advertiser / company<input value={f.advertiser} onChange={set("advertiser")} maxLength={60} /></label>
              <div className="am-row">
                <label>Type<select value={f.kind} onChange={set("kind")}><option value="sponsor">External advertiser (paid)</option><option value="house">Frequent Research platform (internal)</option></select></label>
                <label>Category<input value={f.category} onChange={set("category")} placeholder="Education, SaaS, Travel…" maxLength={40} /></label>
              </div>
              <label>Title<input value={f.title} onChange={set("title")} maxLength={90} /></label>
              <label>Description<textarea rows={2} value={f.body} onChange={set("body")} maxLength={220} /></label>
              <div className="am-row">
                <label>Button text<input value={f.cta} onChange={set("cta")} maxLength={24} /></label>
                <label>Destination link (https)<input value={f.url} onChange={set("url")} inputMode="url" /></label>
              </div>
              <div className="am-row">
                <label>Image (WebP/PNG/JPEG, 16:9, ≤ 2 MB)<input type="file" accept="image/webp,image/png,image/jpeg" onChange={(e) => upload(e, "image")} />{f.image ? <small>{f.image}</small> : null}</label>
                <label>Video (MP4 ≤ 8 MB, or https link)<input value={f.video} onChange={set("video")} placeholder="https://… or upload" /><input type="file" accept="video/mp4" onChange={(e) => upload(e, "video")} /></label>
              </div>
              <div className="am-row">
                <label>Colour 1<input type="color" value={f.c1} onChange={set("c1")} /></label>
                <label>Colour 2<input type="color" value={f.c2} onChange={set("c2")} /></label>
                <label>Short mark<input value={f.mark} onChange={set("mark")} maxLength={4} placeholder="T2O" /></label>
              </div>
              <label>“What you get” lines (optional, up to 3)<textarea rows={2} value={f.points.join("\n")} onChange={(e) => setF((x) => ({ ...x, points: e.target.value.split("\n").slice(0, 3) }))} /></label>
              {f.kind === "house" ? <label className="am-check"><input type="checkbox" checked={f.teenSafe} onChange={set("teenSafe")} /> Suitable for teens (13–17)</label> : <p className="am-note">Paid ads are never shown to teens or on teen pages.</p>}
            </fieldset>
            <fieldset>
              <legend>Schedule</legend>
              <div className="am-row">
                <label>Start date<input type="date" value={f.startAt} onChange={set("startAt")} /></label>
                <label>End date<input type="date" value={f.endAt} onChange={set("endAt")} /></label>
              </div>
            </fieldset>
            <fieldset>
              <legend>Where it appears</legend>
              <ul className="am-slots">
                {allowed.map((s) => {
                  const p = on(s.id);
                  return (
                    <li key={s.id} className={p ? "on" : ""}>
                      <label className="am-check"><input type="checkbox" checked={Boolean(p)} onChange={() => toggle(s)} /> <b>{s.page}</b> · {s.section} <em>{s.format}</em>{s.area === "member" ? <em className="mem">member area</em> : null}</label>
                      {p ? (
                        <div className="am-slot-opts">
                          {["desktop", "tablet", "mobile"].map((d) => <label key={d} className="am-check"><input type="checkbox" checked={p.devices[d] !== false} onChange={(e) => setP(s.id, { devices: { [d]: e.target.checked } })} /> {d}</label>)}
                          <label>Priority<select value={p.priority} onChange={(e) => setP(s.id, { priority: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => <option key={v}>{v}</option>)}</select></label>
                          <label>Max views per visit<select value={p.perVisit} onChange={(e) => setP(s.id, { perVisit: Number(e.target.value) })}>{[0, 1, 2, 3, 5, 10].map((v) => <option key={v} value={v}>{v || "no cap"}</option>)}</select></label>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          </div>
          <aside className="am-side">
            <p className="am-side-t">Preview</p>
            <AdPreview ad={f} />
            <p className="am-side-t">On a phone</p>
            <div className="am-phone"><AdPreview ad={f} compact /></div>
            {err ? <p className="am-err" role="alert">{err}</p> : null}
            <button type="button" className="am-btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save as draft"}</button>
          </aside>
        </div>
      </div>
    </div>
  );
}

function Campaigns({ slots }) {
  const [data, setData] = useState({ campaigns: [], counts: {} });
  const [status, setStatus] = useState("");
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    const r = await api.get(`/api/v1/ads/admin/campaigns${status ? `?status=${status}` : ""}`);
    if (r?.status === "success") setData(r.data);
  }, [status]);
  useEffect(() => { load(); }, [load]);
  const act = async (c, action) => {
    let reason;
    if (action === "reject") { reason = window.prompt("Why is this ad rejected? (the advertiser sees this)"); if (!reason) return; }
    const r = action === "delete" ? await api.delete(`/api/v1/ads/admin/campaigns/${c.id}`) : await api.post(`/api/v1/ads/admin/campaigns/${c.id}/${action}`, { reason });
    setMsg(r?.status === "success" ? `${c.name}: done` : r?.message || "Not allowed");
    load();
  };
  const demo = async () => { const r = await api.post("/api/v1/ads/admin/campaigns/demo", {}); setMsg(r?.status === "success" ? `${r.data.created} DEMO ads added as drafts` : r?.message); load(); };
  return (
    <section className="am-panel" aria-label="Campaigns">
      <div className="am-bar">
        <div className="am-filters" role="tablist">
          <button type="button" role="tab" aria-selected={!status} className={!status ? "on" : ""} onClick={() => setStatus("")}>All</button>
          {Object.keys(STATUS).map((s) => <button key={s} type="button" role="tab" aria-selected={status === s} className={status === s ? "on" : ""} onClick={() => setStatus(s)}>{STATUS[s][0]} <b>{data.counts?.[s] || 0}</b></button>)}
        </div>
        <div className="am-bar-r">
          <button type="button" className="am-btn" onClick={demo}>Load DEMO ads</button>
          <button type="button" className="am-btn primary" onClick={() => setEdit({})}>+ New ad</button>
        </div>
      </div>
      {msg ? <p className="am-msg" role="status">{msg}</p> : null}
      <div className="am-table-wrap">
        <table className="am-table">
          <thead><tr><th>Ad</th><th>Advertiser</th><th>Type</th><th>Status</th><th>Dates</th><th>Spaces</th><th className="r">Impr.</th><th className="r">Clicks</th><th className="r">CTR</th><th>Actions</th></tr></thead>
          <tbody>
            {data.campaigns.map((c) => (
              <tr key={c.id}>
                <td><AdPreview ad={c} compact /><span className="am-name">{c.name}</span></td>
                <td>{c.advertiser}<small>{c.category}</small></td>
                <td>{c.kind === "house" ? "Internal" : "External"}{c.demo ? <small className="am-demo">DEMO</small> : null}</td>
                <td><Chip s={c.status} />{c.rejectedReason ? <small>{c.rejectedReason}</small> : null}</td>
                <td>{day(c.startAt) || "now"} → {day(c.endAt) || "open"}</td>
                <td>{c.placements.length}<small>{c.placements.slice(0, 2).map((p) => p.slot).join(", ")}{c.placements.length > 2 ? "…" : ""}</small></td>
                <td className="r">{n(c.impressions)}</td><td className="r">{n(c.clicks)}</td><td className="r">{c.impressions ? `${((c.clicks / c.impressions) * 100).toFixed(2)}%` : "–"}</td>
                <td className="am-acts">
                  {c.status !== "expired" ? <button type="button" onClick={() => setEdit(c)}>Edit</button> : null}
                  {(ACTIONS[c.status] || []).map(([a, l]) => <button key={a} type="button" onClick={() => act(c, a)}>{l}</button>)}
                  <button type="button" onClick={() => act(c, "duplicate")}>Duplicate</button>
                  {["draft", "rejected", "expired", "paused"].includes(c.status) ? <button type="button" onClick={() => act(c, "delete")}>Delete</button> : null}
                </td>
              </tr>
            ))}
            {!data.campaigns.length ? <tr><td colSpan={10} className="am-empty">No ads here yet. Create one, or load the DEMO ads to see how it works.</td></tr> : null}
          </tbody>
        </table>
      </div>
      {edit ? <Editor value={edit} slots={slots} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setMsg("Saved as a draft. Send it for approval when it is ready."); load(); }} /> : null}
    </section>
  );
}

function Spaces({ info, reload }) {
  const flip = async (s) => {
    const reason = window.prompt(`${s.on ? "Switch off" : "Switch on"} “${s.page} · ${s.section}”. Reason?`);
    if (!reason) return;
    await api.put(`/api/v1/ads/admin/slots/${encodeURIComponent(s.id)}`, { on: !s.on, reason });
    reload();
  };
  return (
    <section className="am-panel" aria-label="Ad spaces">
      <p className="am-lead">Website ads are {info.switches?.ads_site ? <b className="ok">ON</b> : <b className="off">OFF</b>} · Member-area ads are {info.switches?.ads_member ? <b className="ok">ON</b> : <b className="off">OFF</b>} <small>(feature switches <code>ads_site</code> and <code>ads_member</code> in the super admin console)</small></p>
      <div className="am-table-wrap">
        <table className="am-table">
          <thead><tr><th>Page</th><th>Section</th><th>Format</th><th>Desktop</th><th>Tablet</th><th>Mobile</th><th>Who</th><th className="r">Live ads</th><th>On</th></tr></thead>
          <tbody>
            {(info.slots || []).map((s) => (
              <tr key={s.id} className={s.on ? "" : "dim"}>
                <td><b>{s.page}</b><small>{s.id}</small></td><td>{s.section}</td><td>{info.formats?.[s.format]?.label || s.format}</td>
                <td>{s.size.desktop}</td><td>{s.size.tablet}</td><td>{s.size.mobile}</td>
                <td>{s.allow === "house" ? "Internal only" : "Internal + external"}{s.teen ? <small>teen page</small> : null}</td>
                <td className="r">{s.activeAds}</td>
                <td><button type="button" className={`am-switch ${s.on ? "on" : ""}`} role="switch" aria-checked={s.on} onClick={() => flip(s)}><i /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="am-h3">Never any ads here</h3>
      <ul className="am-zones">{(info.noAdZones || []).map((z) => <li key={z.where}><b>{z.where}</b><span>{z.why}</span></li>)}</ul>
    </section>
  );
}

// one slot per day of the chosen range (days without data stay empty), so a single day is not one wide block
function fillDays(rows, from, to) {
  const by = new Map(rows.map((r) => [r.day, r]));
  const a = new Date(`${from}T00:00:00Z`), b = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(+a) || Number.isNaN(+b) || b < a || (b - a) / 864e5 > 400) return rows;
  const out = [];
  for (let d = a; d <= b; d = new Date(+d + 864e5)) { const day = d.toISOString().slice(0, 10); out.push(by.get(day) || { day, impressions: 0, clicks: 0 }); }
  return out;
}
function Bars({ rows: raw, from, to, k = "impressions" }) {
  const rows = from && to ? fillDays(raw, from, to) : raw;
  const max = Math.max(1, ...rows.map((r) => r[k] || 0));
  return (
    <svg className="am-chart" viewBox={`0 0 ${Math.max(rows.length, 1) * 24} 120`} preserveAspectRatio="none" role="img" aria-label="Impressions per day">
      {rows.map((r, i) => {
        const h = ((r[k] || 0) / max) * 110;
        const c = ((r.clicks || 0) / max) * 110;
        return <g key={r.day}><rect x={i * 24 + 3} y={120 - h} width="18" height={h} rx="3" className="b1"><title>{`${r.day}: ${n(r.impressions)} impressions, ${n(r.clicks)} clicks`}</title></rect><rect x={i * 24 + 7} y={120 - c} width="10" height={c} rx="2" className="b2" /></g>;
      })}
    </svg>
  );
}
function Table({ title, rows, first, firstLabel }) {
  return (
    <div className="am-card">
      <h3 className="am-h3">{title}</h3>
      <table className="am-table small">
        <thead><tr><th>{firstLabel}</th><th className="r">Impr.</th><th className="r">Unique</th><th className="r">Clicks</th><th className="r">CTR</th><th className="r">Engag.</th></tr></thead>
        <tbody>{rows.slice(0, 12).map((r, i) => <tr key={i}><td>{first(r)}</td><td className="r">{n(r.impressions)}</td><td className="r">{r.unique == null ? "–" : n(r.unique)}</td><td className="r">{n(r.clicks)}</td><td className="r">{r.ctr}%</td><td className="r">{n(r.engagement)}</td></tr>)}
          {!rows.length ? <tr><td colSpan={6} className="am-empty">No data in this period.</td></tr> : null}</tbody>
      </table>
    </div>
  );
}
function Reports() {
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const [area, setArea] = useState("");
  const [a, setA] = useState(null);
  useEffect(() => { api.get(`/api/v1/ads/admin/analytics?from=${from}&to=${to}${area ? `&area=${area}` : ""}`).then((r) => r?.status === "success" && setA(r.data)); }, [from, to, area]);
  const download = async () => {
    const token = localStorage.getItem("token");
    const r = await fetch(`/api/v1/ads/admin/export.csv?from=${from}&to=${to}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "same-origin" });
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = `mfr-ads-${from}-to-${to}.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const t = a?.totals || {};
  return (
    <section className="am-panel" aria-label="Reports">
      <div className="am-bar">
        <div className="am-range">
          <label>From<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} /></label>
          <label>Where<select value={area} onChange={(e) => setArea(e.target.value)}><option value="">Website + member area</option><option value="site">Website</option><option value="member">Member area</option></select></label>
        </div>
        <button type="button" className="am-btn" onClick={download}>Export CSV</button>
      </div>
      <ul className="am-kpis">
        {[["Impressions", n(t.impressions)], ["Unique views", n(t.unique)], ["Clicks", n(t.clicks)], ["CTR", `${t.ctr || 0}%`], ["Video plays", n(t.plays)], ["Engagement", n(t.engagement)]].map(([l, v]) => <li key={l}><small>{l}</small><b>{v}</b></li>)}
      </ul>
      <div className="am-card"><h3 className="am-h3">Per day <small>bars = impressions, inner bars = clicks</small></h3><Bars rows={a?.daily || []} from={from} to={to} /></div>
      <div className="am-grid">
        <Table title="By campaign" firstLabel="Campaign" rows={a?.campaigns || []} first={(r) => <>{r.name}<small>{r.advertiser} · {day(r.startAt) || "—"} → {day(r.endAt) || "open"}{r.status ? ` · ${STATUS[r.status]?.[0] || r.status}` : ""}</small></>} />
        <Table title="By advertiser" firstLabel="Advertiser" rows={a?.advertisers || []} first={(r) => <>{r.advertiser}<small>{r.campaigns} campaign(s)</small></>} />
        <Table title="By page" firstLabel="Page" rows={(a?.pages || []).map((r) => ({ ...r, unique: null }))} first={(r) => r.page} />
        <Table title="By device" firstLabel="Device" rows={(a?.devices || []).map((r) => ({ ...r, unique: null }))} first={(r) => r.device} />
        <Table title="By ad space" firstLabel="Space" rows={(a?.slots || []).map((r) => ({ ...r, unique: null }))} first={(r) => <>{r.slot}<small>{r.page}</small></>} />
      </div>
      <p className="am-fine">Counts hold no names, e-mails or IP addresses. “Unique views” only count visitors who accepted analytics cookies, using a one-way code that changes daily. Numbers here are measured, never estimated.</p>
    </section>
  );
}

export default function AdsManager() {
  const [tab, setTab] = useState("campaigns");
  const [info, setInfo] = useState({});
  const loadSlots = useCallback(() => api.get("/api/v1/ads/admin/slots").then((r) => r?.status === "success" && setInfo(r.data)), []);
  useEffect(() => { loadSlots(); }, [loadSlots]);
  const slots = useMemo(() => info.slots || [], [info]);
  return (
    <div className="am">
      <header className="am-head">
        <div><h1>Ads</h1><p>Ads on the website and in the member area. Every ad needs a second admin’s approval before anyone sees it.</p></div>
        <nav className="am-tabs" role="tablist">
          {[["campaigns", "Campaigns"], ["spaces", "Ad spaces"], ["reports", "Reports"]].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}
        </nav>
      </header>
      {tab === "campaigns" ? <Campaigns slots={slots} /> : tab === "spaces" ? <Spaces info={info} reload={loadSlots} /> : <Reports />}
    </div>
  );
}
