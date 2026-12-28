"use client";
// Social Media Rewards in the member area: the page, the launch pop-up and the dashboard banner. What is on, for how many
// points, and the pop-up's words are set in MADP; this only shows them (GET /api/v1/me/social-rewards).
// The same file is used by the T2O, MFR and MHO sites. Each site passes its own `site`:
//   { name, load(), send(FormData), popup(), tell(event), toast(text), go(), health } - load, send and popup throw an
//   Error with words for the member when the server refuses.
import React from "react";

const MAX_SHOT = 5 * 1024 * 1024;
const SHOT_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PLATFORM = {
  instagram: { name: "Instagram", from: "#f58529", to: "#c13584", d: "M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zm5 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm5.2-1.6v.1", link: "https://www.instagram.com/p/…" },
  facebook: { name: "Facebook", from: "#1877f2", to: "#0b5bd3", d: "M15 3h-2a4 4 0 0 0-4 4v3H6v4h3v7h4v-7h3l1-4h-4V7.5a.8.8 0 0 1 .8-.8H15z", link: "https://www.facebook.com/…/posts/…" },
  youtube: { name: "YouTube", from: "#ff3b3b", to: "#cc0000", d: "M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zm6 3v6l5-3z", link: "https://www.youtube.com/watch?v=…" },
  linkedin: { name: "LinkedIn", from: "#0a66c2", to: "#084c92", d: "M4 9v11M4 4v.1M9 20V9m0 5a4 4 0 0 1 8 0v6", link: "https://www.linkedin.com/posts/…" },
  x: { name: "X", from: "#30363d", to: "#0f1419", d: "M4 4l16 16M20 4L4 20", link: "https://x.com/…/status/…" },
};
const ACTIVITY = {
  video: { name: "Reel or video", icon: "M3 5h13v14H3zM16 10l5-3v10l-5-3", how: "Make a short reel or video about your experience with us.", from: "#ff5e7e", to: "#ff8a00" },
  post: { name: "Original post", icon: "M4 4h16v16H4zM8 9h8M8 13h8M8 17h4", how: "Write a post in your own words, with a picture if you like.", from: "#5b5bf0", to: "#8b5cf6" },
  story: { name: "Story", icon: "M12 3a9 9 0 1 0 9 9M12 8v8M8 12h8M17 3h4v4", how: "Share a story that mentions us, and take a screenshot before it ends.", from: "#c13584", to: "#f58529" },
  subscribe: { name: "Subscribe", icon: "M6 9a6 6 0 0 1 12 0v5l2 3H4l2-3zM10 20h4", how: "Subscribe to our YouTube channel.", from: "#ef4444", to: "#b91c1c" },
  follow: { name: "Follow", icon: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M19 8v6M16 11h6", how: "Follow our official page.", from: "#0ea5e9", to: "#2563eb" },
  share: { name: "Like or share", icon: "M12 20S3 14.5 3 8.7A4.7 4.7 0 0 1 12 6a4.7 4.7 0 0 1 9 2.7C21 14.5 12 20 12 20z", how: "Share one of our posts with your friends.", from: "#0d9488", to: "#0ea5a4" },
};
const STATUS = {
  submitted: { name: "Submitted", step: 0 },
  under_verification: { name: "Under verification", step: 1 },
  approved: { name: "Approved", step: 2 },
  reward_processing: { name: "Reward processing", step: 2 },
  credited: { name: "Reward credited", step: 3 },
  rejected: { name: "Rejected", step: -1 },
  resubmit: { name: "Resubmission required", step: -1 },
};
const STEPS = ["Submitted", "Under verification", "Approved", "Points added"];

const day = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const num = (n) => Number(n || 0).toLocaleString();
const hours = (h) => (h % 24 ? `${h} hours` : h === 24 ? "24 hours" : `${h / 24} days`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const Svg = ({ d, size = 20 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={d} /></svg>
);
const Tile = ({ of, d, size = 44 }) => (
  <span className="smr-tile" style={{ "--f": of.from, "--t": of.to, width: size, height: size }}><Svg d={d || of.d} size={Math.round(size / 2)} /></span>
);

/* ------------------------------------------------------------------------- what the menu, banner and pop-up know */
let known = { member: null, data: null, asking: null };
const listeners = new Set();
const tellAll = () => listeners.forEach((f) => f({}));

/** { section, open, show, title, message, button, offers } for this member; {} until it is known or when it can't be read. */
export function useSocialRewards(site, member) {
  const [, redraw] = React.useState({});
  React.useEffect(() => {
    listeners.add(redraw);
    if (member && known.member !== member) {
      const mine = { member, data: null };
      known = mine;
      site.popup().then((data) => { mine.data = data; if (known === mine) tellAll(); }).catch(() => {}); // the menu simply stays as it was
    }
    if (known.data) redraw({}); // it may have come between the first drawing and now
    return () => { listeners.delete(redraw); };
  }, [member]); // eslint-disable-line react-hooks/exhaustive-deps
  return (known.member === member && known.data) || {};
}

/* ------------------------------------------------------------------------------------------------ launch pop-up */
export function SocialRewardsPopup({ site, member, quiet }) {
  const state = useSocialRewards(site, member);
  const [open, setOpen] = React.useState(false);
  const card = React.useRef(null);
  const wanted = Boolean(state.show) && !quiet;
  React.useEffect(() => {
    if (!wanted) return undefined;
    let timer;
    const show = () => {
      // another dialog is open (a tour, the profile reminder): wait until it is closed
      if (document.querySelector('[aria-modal="true"]')) { timer = setTimeout(show, 1000); return; }
      setOpen(true);
      site.tell("shown");
    };
    timer = setTimeout(show, 1500);
    return () => clearTimeout(timer);
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (event) => {
    if (!open) return;
    setOpen(false);
    known.data = { ...known.data, show: false };
    tellAll();
    site.tell(event);
    if (event === "open") site.go();
  };
  const latest = React.useRef(answer);
  latest.current = answer;
  React.useEffect(() => {
    if (!open) return undefined;
    const before = document.activeElement;
    card.current?.querySelector(".smr-btn")?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") { latest.current("later"); return; }
      if (e.key !== "Tab") return;
      const all = [...(card.current?.querySelectorAll("button") || [])]; // the focus stays inside the dialog
      const edge = e.shiftKey ? all[0] : all[all.length - 1];
      if (document.activeElement === edge || !card.current?.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? all[all.length - 1] : all[0])?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); before?.focus?.(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="smr smr-pop" role="dialog" aria-modal="true" aria-labelledby="smr-pop-t" aria-describedby="smr-pop-m" onClick={(e) => { if (e.target === e.currentTarget) answer("later"); }}>
      <div className="smr-pop-card" ref={card}>
        <button type="button" className="smr-x" aria-label="Close, maybe later" onClick={() => answer("later")}><Svg d="M6 6l12 12M18 6L6 18" size={18} /></button>
        <Orbit />
        <div className="smr-pop-body">
          <h2 id="smr-pop-t">{state.title}</h2>
          <p id="smr-pop-m">{state.message}</p>
          <ul className="smr-offers" aria-label="What you can earn">
            {[...state.offers].sort((a, b) => b.points - a.points).slice(0, 3).map((o, i) => (
              <li key={o.key} style={{ "--i": i }}><b>+{num(o.points)}</b><span>{ACTIVITY[o.key].name}</span></li>
            ))}
          </ul>
          <button type="button" className="smr-btn" onClick={() => answer("open")}>{state.button}</button>
          <button type="button" className="smr-btn is-plain" onClick={() => answer("later")}>Maybe Later</button>
        </div>
      </div>
    </div>
  );
}

/** The platforms circling a gift of points. */
function Orbit() {
  return (
    <div className="smr-orbit" aria-hidden="true">
      <span className="smr-ring" /><span className="smr-ring is-two" />
      {Object.values(PLATFORM).map((p, i) => <span key={p.name} className="smr-sat" style={{ "--i": i }}><i><Tile of={p} size={40} /></i></span>)}
      <span className="smr-core"><Svg d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7S9 2 7 4s1 3 5 3zm0 0s3-5 5-3-1 3-5 3z" size={36} /></span>
      {Array.from({ length: 10 }, (_, i) => <i key={i} className="smr-bit" style={{ "--i": i }} />)}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- dashboard banner */
export function SocialRewardsBanner({ site, member }) {
  const { open, offers } = useSocialRewards(site, member);
  if (!open) return null;
  return (
    <section className="smr smr-banner" aria-labelledby="smr-ban-t">
      <span className="smr-banner-art" aria-hidden="true">{["instagram", "youtube", "facebook"].map((p, i) => <span key={p} style={{ "--i": i }}><Tile of={PLATFORM[p]} size={42} /></span>)}</span>
      <div>
        <h2 id="smr-ban-t">Post about {site.name}, earn points</h2>
        <p>Up to {num(Math.max(...offers.map((o) => o.points)))} points for one post, reel or story.</p>
      </div>
      <button type="button" className="smr-btn" onClick={() => site.go()}>See how</button>
    </section>
  );
}

/* --------------------------------------------------------------------------------------------------------- page */
export function SocialRewardsPage({ site }) {
  const [data, setData] = React.useState(null);
  const [error, setError] = React.useState("");
  const [form, setForm] = React.useState(null); // { activity } or { activity, old } while a submission is written
  const load = React.useCallback(() => {
    setError("");
    return site.load().then(setData).catch((e) => setError(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { load().then(() => site.tell("open")); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  const formRef = React.useRef(null);
  React.useEffect(() => { if (form) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [form]);

  if (error && !data) return (
    <div className="smr"><div className="smr-card smr-empty" role="alert"><p>{error}</p><button type="button" className="smr-btn is-soft" onClick={load}>Try again</button></div></div>
  );
  if (!data) return <div className="smr" aria-busy="true"><div className="smr-card smr-wait" /><div className="smr-card smr-wait" /></div>;
  if (!data.show) return (
    <div className="smr"><div className="smr-card smr-empty"><h1>Social Media Rewards</h1><p>This is not open for your account yet. Please check back soon.</p></div></div>
  );
  const { activities, submissions, totals } = data;
  const best = activities.reduce((n, a) => Math.max(n, a.points), 0);
  const credited = submissions.filter((s) => s.status === "credited");
  const sent = (saved) => {
    setForm(null);
    setData((d) => ({ ...d, submissions: [saved, ...d.submissions.filter((s) => s.id !== saved.id)] }));
    site.toast("Sent. We will check it and you can follow it here.");
    load();
    setTimeout(() => document.getElementById("smr-mine")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  };
  return (
    <div className="smr">
      <header className="smr-hero">
        <div>
          <h1>Social Media Rewards</h1>
          <p>{data.open ? `Post about ${site.name}, send us the link, and earn up to ${num(best)} points each time.` : "New posts are closed right now. You can still follow the ones you sent."}</p>
          <dl>
            <div><dt>Earned</dt><dd>{num(totals.credited)}</dd></div>
            <div><dt>On the way</dt><dd>{num(totals.waiting)}</dd></div>
          </dl>
        </div>
        <Orbit />
      </header>

      {data.open && (
        <>
          <section aria-labelledby="smr-do">
            <h2 id="smr-do">Choose what to do</h2>
            <ul className="smr-acts">
              {activities.map((a, i) => <ActivityCard key={a.key} a={a} i={i} active={form?.activity.key === a.key} onPick={() => setForm({ activity: a })} />)}
            </ul>
            <p className="smr-note">Points shown are a guide. The final points are decided when your post is checked.</p>
          </section>
          {form && <div ref={formRef} className="smr-anchor"><SubmitForm key={form.old?.id || form.activity.key} {...form} data={data} site={site} onSent={sent} onClose={() => setForm(null)} /></div>}
        </>
      )}

      <section id="smr-mine" className="smr-anchor" aria-labelledby="smr-mine-t">
        <h2 id="smr-mine-t">My submissions</h2>
        {submissions.length ? (
          <ul className="smr-subs">
            {submissions.map((s) => {
              const activity = activities.find((a) => a.key === s.activity);
              return <Submission key={s.id} s={s} onFix={s.status === "resubmit" && activity ? () => setForm({ activity, old: s }) : null} />;
            })}
          </ul>
        ) : <div className="smr-card smr-empty"><p>Nothing sent yet. Your posts and their status will show here.</p></div>}
      </section>

      {credited.length > 0 && (
        <section aria-labelledby="smr-hist">
          <h2 id="smr-hist">Earned rewards</h2>
          <div className="smr-card smr-scroll">
            <table>
              <thead><tr><th scope="col">Date</th><th scope="col">Activity</th><th scope="col">Points</th><th scope="col">Transaction ID</th></tr></thead>
              <tbody>
                {credited.map((s) => <tr key={s.id}><td>{day(s.creditedAt)}</td><td>{ACTIVITY[s.activity].name}, {PLATFORM[s.platform].name}</td><td><b>+{num(s.points)}</b></td><td><code>{s.transactionId}</code></td></tr>)}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <Guide data={data} site={site} />
    </div>
  );
}

function ActivityCard({ a, i, active, onPick }) {
  const of = ACTIVITY[a.key];
  return (
    <li className={`smr-act ${active ? "is-on" : ""}`} style={{ "--i": i, "--f": of.from, "--t": of.to }}>
      <div className="smr-act-top"><Tile of={of} d={of.icon} size={48} /><span className="smr-pts"><b>{num(a.points)}</b> points</span></div>
      <h3>{of.name}</h3>
      <p>{of.how}</p>
      <ul className="smr-facts">
        <li>Keep it public for {hours(a.keepHours)}</li>
        <li>{a.once ? "Once per platform" : `${a.left} of ${a.perMonth} left this month`}</li>
      </ul>
      <button type="button" className="smr-btn" disabled={a.left < 1} onClick={onPick}>{a.left < 1 ? (a.once ? "All done" : "Limit reached") : "Submit"}</button>
    </li>
  );
}

function SubmitForm({ activity, old, data, site, onSent, onClose }) {
  const of = ACTIVITY[activity.key];
  const { needs } = activity;
  const choices = activity.platforms.filter((p) => !activity.done.includes(p));
  const [platform, setPlatform] = React.useState(old?.platform || (choices.length === 1 ? choices[0] : ""));
  const [url, setUrl] = React.useState(old?.url || "");
  const [handle, setHandle] = React.useState(old?.handle || "");
  const [comment, setComment] = React.useState(old?.comment || "");
  const [shot, setShot] = React.useState(null);
  const [agreed, setAgreed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const errorRef = React.useRef(null);
  React.useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const account = data.accounts.find((a) => a.platform === platform);
  const takesLink = !needs.handle;
  const takesShot = needs.shot || needs.either || takesLink;

  const missing = () => {
    if (!platform) return "Please choose the platform.";
    if (needs.link && !url.trim()) return "Please paste the public link.";
    if (url.trim() && !/^https:\/\/\S+$/i.test(url.trim())) return "The link must start with https://";
    if (needs.handle && !handle.trim()) return "Please enter your account name.";
    if (needs.shot && !shot && !old?.hasScreenshot) return "Please attach a screenshot.";
    if (needs.either && !url.trim() && !shot && !old?.hasScreenshot) return "Please paste a link or attach a screenshot.";
    if (!agreed) return "Please confirm the last line before you send it.";
    return "";
  };
  const pick = (e) => {
    const f = e.target.files?.[0] || null;
    e.stopPropagation(); // the form clears the message on any other change
    const why = !f ? "" : !SHOT_TYPES.includes(f.type) ? "The screenshot must be a JPG, PNG or WebP image." : f.size > MAX_SHOT ? "The screenshot is too large. Please keep it under 5 MB." : "";
    if (why) e.target.value = "";
    setError(why);
    setShot(why ? null : f);
  };
  const submit = async (e) => {
    e.preventDefault();
    const why = missing();
    setError(why);
    if (why || busy) return;
    const body = new FormData();
    if (old) body.append("id", old.id);
    body.append("activity", activity.key);
    body.append("platform", platform);
    if (takesLink) body.append("url", url.trim());
    if (needs.handle) body.append("handle", handle.trim());
    body.append("comment", comment.trim());
    if (shot) body.append("screenshot", shot);
    setBusy(true);
    try {
      onSent(await site.send(body));
    } catch (x) {
      setError(x.message);
      setBusy(false);
    }
  };
  return (
    <form className="smr-card smr-form" onSubmit={submit} onChange={() => setError("")} noValidate aria-labelledby="smr-form-t">
      <div className="smr-form-top"><Tile of={of} d={of.icon} /><div><h2 id="smr-form-t">{old ? "Correct your submission" : of.name}</h2><p>{num(old?.points ?? activity.points)} points</p></div>
        <button type="button" className="smr-x" aria-label="Close the form" onClick={onClose}><Svg d="M6 6l12 12M18 6L6 18" size={18} /></button></div>
      {old?.reason && <p className="smr-reason">What to correct: {old.reason}</p>}
      <fieldset disabled={Boolean(old)}>
        <legend>Platform</legend>
        <div className="smr-plats">
          {(old ? [old.platform] : choices).map((p) => (
            <label key={p} className={platform === p ? "is-on" : ""}><input type="radio" name="smr-platform" checked={platform === p} onChange={() => setPlatform(p)} /><Tile of={PLATFORM[p]} size={30} />{PLATFORM[p].name}</label>
          ))}
        </div>
      </fieldset>
      {account && <p className="smr-hint">Our official page: <a href={account.url} target="_blank" rel="noopener noreferrer">{account.url.replace(/^https:\/\/(www\.)?/, "")}</a></p>}
      {takesLink && (
        <label className="smr-field">Public link{needs.link ? "" : " (if there is one)"}
          <input type="url" inputMode="url" value={url} maxLength={500} placeholder={PLATFORM[platform]?.link || "https://"} onChange={(e) => setUrl(e.target.value)} />
        </label>
      )}
      {needs.handle && (
        <label className="smr-field">Your account name on {PLATFORM[platform]?.name || "the platform"}
          <input value={handle} maxLength={200} placeholder="@yourname" autoComplete="off" onChange={(e) => setHandle(e.target.value)} />
        </label>
      )}
      {takesShot && (
        <label className="smr-field">Screenshot{needs.shot ? "" : " (optional)"}
          <span className="smr-file"><input type="file" accept={SHOT_TYPES.join(",")} onChange={pick} /><Svg d="M12 16V4M7 9l5-5 5 5M4 20h16" /><span>{shot ? shot.name : old?.hasScreenshot ? "Keep the one you sent, or choose a new one" : "Choose an image (JPG, PNG or WebP, up to 5 MB)"}</span></span>
        </label>
      )}
      <label className="smr-field">Comment (optional)
        <textarea rows={2} value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} />
      </label>
      <label className="smr-check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>{takesLink ? `It is my own, it is public, it is marked as an ad, and I will keep it for ${hours(activity.keepHours)}.` : `This is my own account and I will stay for at least ${hours(activity.keepHours)}.`}</span></label>
      {error && <p className="smr-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</p>}
      <button type="submit" className="smr-btn" disabled={busy}>{busy ? "Sending…" : "Send for checking"}</button>
    </form>
  );
}

function Submission({ s, onFix }) {
  const st = STATUS[s.status];
  const next = {
    submitted: `We are checking it. If it is approved, points come from ${day(s.dueAt)}.`,
    under_verification: `We are checking it. If it is approved, points come from ${day(s.dueAt)}.`,
    approved: `Approved. Points come from ${day(s.dueAt)}. Please keep it public until ${day(s.keepUntil)}.`,
    reward_processing: "Your points are being added.",
    credited: `Added to your balance on ${day(s.creditedAt)}.`,
    rejected: s.reason,
    resubmit: s.reason,
  }[s.status];
  return (
    <li className={`smr-card smr-sub is-${s.status}`}>
      <div className="smr-sub-top">
        <Tile of={PLATFORM[s.platform]} size={40} />
        <div><h3>{ACTIVITY[s.activity].name} on {PLATFORM[s.platform].name}</h3><p>Sent {day(s.submittedAt)}{s.url ? <> · <a href={s.url} target="_blank" rel="noopener noreferrer">Open</a></> : null}</p></div>
        <span className="smr-sub-pts"><b>{s.status === "credited" ? "+" : ""}{num(s.points)}</b> points</span>
      </div>
      {st.step >= 0 ? (
        <ol className="smr-track" aria-label={`Status: ${st.name}`}>
          {STEPS.map((x, i) => <li key={x} className={i < st.step || s.status === "credited" ? "is-done" : i === st.step ? "is-now" : ""} aria-current={i === st.step ? "step" : undefined}><i>{i < st.step || s.status === "credited" ? <Svg d="M5 12l5 5L20 7" size={12} /> : null}</i><span>{i === 2 && s.status === "reward_processing" ? "Reward processing" : i === 3 && s.status === "credited" ? "Reward credited" : x}</span></li>)}
        </ol>
      ) : <p className="smr-flag">{st.name}</p>}
      <p className="smr-next">{next}</p>
      {onFix && <button type="button" className="smr-btn is-soft" onClick={onFix}>Correct and send again</button>}
    </li>
  );
}

function Guide({ data, site }) {
  return (
    <section aria-labelledby="smr-rules">
      <h2 id="smr-rules">Rules and guidelines</h2>
      <div className="smr-card smr-guide">
        <ol>
          <li><b>Post</b><span>Make it yourself and say what you really think.{data.tag ? ` Add ${data.tag}.` : ""}</span></li>
          <li><b>Mark it as an ad</b><span>You earn points for it, so write “Ad” or use the platform’s paid partnership label.</span></li>
          <li><b>Send it here</b><span>Paste the public link. For a story, add a screenshot.</span></li>
          <li><b>Keep it public</b><span>We check that it is still there. A removed post earns no points.</span></li>
          <li><b>Get your points</b><span>They are added {plural(data.waitDays, "day", "days")} after you sent it, once it is approved.</span></li>
        </ol>
        <ul>
          <li>One post counts once, for one account.</li>
          <li>No copied, bought or automated posts, and no fake accounts.</li>
          <li>Nothing rude, misleading or unsafe. Do not show other people without asking them.</li>
          <li>Never show survey questions, your balance or your login.</li>
          {site.health && <li><b>Do not mention your own or anyone else’s health condition, medicine or treatment.</b></li>}
        </ul>
        {data.accounts.length > 0 && (
          <div className="smr-official"><h3>Our official pages</h3><p>{data.accounts.map((a) => <a key={a.platform} href={a.url} target="_blank" rel="noopener noreferrer"><Tile of={PLATFORM[a.platform]} size={28} />{PLATFORM[a.platform].name}</a>)}</p></div>
        )}
      </div>
    </section>
  );
}
