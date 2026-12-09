"use client";
// My Account > "Delete or deactivate account" (Dec 2026). The hub redesign (Nov 2026) dropped the old My Account card
// that opened this page, and left only a "Contact support" link, so members could no longer delete their account.
//
// Works like MyHealthOpinions' Account Care:
//   - the card shows the account status and any request still open (GET /api/v1/auth/delete);
//   - the button opens the full page (deactivate 30 / 60 / 90 days, hold, delete) over My Account in the same tab: a
//     full-screen layer with the page in an iframe. The page is the static build in public/member/account-actions/
//     (source: account-actions-src/). It checks the password (POST /api/v1/auth/delete/verify), files the request for
//     the Support Team (POST /api/v1/auth/delete, MADP > Data requests) and then signs the member out;
//   - the page talks back with postMessage { source: "mfr-account-actions", type: "close" | "navigate" | "signedOut", key }.
// Same card, same page and same rules for Consumer, Professional and Teen.
import React from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/util";
import Icon from "./icons.jsx";
import { t } from "./strings";
import { usePrefs, resolvedMode, locale } from "./prefs";
import { useHub } from "./store";

const PAGE = "/member/account-actions/index.html";
const OPEN = ["requested", "approved"];

function kindLabel(r) {
  if (r.kind === "deactivate") return t("acx.k.deactivate", { n: r.days || 30 });
  return t(`acx.k.${r.kind}`);
}

export default function AccountCare() {
  const hub = useHub();
  const { member, pts } = hub;
  const router = useRouter();
  const prefs = usePrefs();
  const dark = resolvedMode(prefs) !== "light";
  const [reqs, setReqs] = React.useState(null);
  const [src, setSrc] = React.useState(null); // the page's address while it is open
  const [loaded, setLoaded] = React.useState(false);
  const signedOut = React.useRef(false);

  const load = React.useCallback(async () => {
    const r = await api.get("/api/v1/auth/delete");
    setReqs(r?.status === "success" && Array.isArray(r.data) ? r.data : []);
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const close = React.useCallback(() => { setSrc(null); load(); }, [load]);
  const leave = React.useCallback(() => {
    if (signedOut.current) window.location.replace("/");
    else close();
  }, [close]);

  const open = () => {
    // opens at once: the balance shown on the page's status card is already in the hub (no wait for /me/points)
    const points = Number(pts?.available ?? pts?.total) || 0;
    const rate = Number(pts?.rate) || 0.001;
    const query = new URLSearchParams({ id: member?._id || "", theme: dark ? "dark" : "light", points: String(points), usd: `$${(points * rate).toFixed(2)}` });
    setLoaded(false);
    setSrc(`${PAGE}?${query}`);
  };

  React.useEffect(() => {
    if (!src) return undefined;
    let timer;
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.data?.source !== "mfr-account-actions") return;
      if (e.data.type === "signedOut") {
        signedOut.current = true;
        timer = setTimeout(() => window.location.replace("/"), 20000);
      }
      if (e.data.type === "close") leave();
      if (e.data.type === "navigate") {
        if (signedOut.current || e.data.key === "home") return window.location.replace("/");
        close();
        if (e.data.key === "dashboard") router.push("/member/dashboard");
        if (e.data.key === "support") router.push("/member/support");
      }
    };
    const onKey = (e) => e.key === "Escape" && leave();
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      document.body.style.overflow = scroll;
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey);
    };
  }, [src, close, leave, router]);

  const live = (reqs || []).find((r) => OPEN.includes(r.status));
  const at = live?.at ? new Date(live.at).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" }) : "";

  return (
    <section aria-labelledby="mc-title" className="acx">
      <div className="acx-head">
        <span className="acx-ic" aria-hidden="true"><Icon name="shield" size={20} /></span>
        <div className="acx-copy">
          <h2 className="k-title" id="mc-title">{t("acx.title")}</h2>
          <p className="k-note">{t("acx.text")}</p>
        </div>
        <span className={`acx-state ${live ? "warn" : "ok"}`}>{live ? t("acx.s.pending") : t("acx.s.active")}</span>
      </div>
      <ul className="acx-opts" aria-label={t("acx.optsLabel")}>
        <li><Icon name="clock" size={16} /> <span>{t("acx.o.break")}</span></li>
        <li><Icon name="lock" size={16} /> <span>{t("acx.o.hold")}</span></li>
        <li><Icon name="trash" size={16} /> <span>{t("acx.o.delete")}</span></li>
      </ul>
      {live ? (
        <p className="acx-live" role="status">
          <Icon name="hourglass" size={16} />
          <span><b>{t("acx.liveTitle", { kind: kindLabel(live) })}</b> {t("acx.liveText", { d: at, s: t(`acx.st.${live.status}`) })}</span>
        </p>
      ) : null}
      <div className="acx-actions">
        <button type="button" className="h-btn acx-go" onClick={open} aria-haspopup="dialog">
          <Icon name="trash" size={16} /> {t("acx.cta")}
        </button>
        <Link href="/member/help?ask=account" className="h-btn h-btn-soft">{t("ma.closeCta")} <Icon name="arrow" size={16} /></Link>
      </div>
      <p className="acx-foot"><Icon name="lock" size={13} /> {t("acx.foot")}</p>

      {src && createPortal(
        <div role="dialog" aria-modal="true" aria-label={t("acx.title")} className={`acx-layer ${dark ? "dark" : "light"}`}>
          <div className="acx-bar">
            <button type="button" onClick={leave} className="acx-bar-btn"><Icon name="arrow" size={16} className="acx-back" /> {t("acx.back")}</button>
            <span className="acx-bar-title">{t("acx.title")}</span>
            <button type="button" onClick={leave} aria-label={t("acx.close")} className="acx-bar-btn acx-x"><Icon name="close" size={18} /></button>
          </div>
          <div className="acx-frame">
            {!loaded && <div className="acx-loading" role="status"><span className="acx-spin" aria-hidden="true" /> {t("acx.opening")}</div>}
            <iframe title={t("acx.title")} src={src} onLoad={() => setLoaded(true)} />
          </div>
        </div>,
        document.body,
      )}
    </section>
  );
}
