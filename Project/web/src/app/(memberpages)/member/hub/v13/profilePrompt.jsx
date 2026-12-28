"use client";
// "Please complete your profile" pop-up (Dec 2026). When a member with an unanswered required question comes to the member
// area, the API says so (GET /api/v1/me/profile-prompt: who, when and the words are set in MADP) and this shows it once,
// with a button that opens the profile at the question that is left. Asked again after the member leaves the Profiles or
// Surveys page, never while they are answering there, and never in an admin session.
import React from "react";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/util";
import Icon from "../icons.jsx";
import { t } from "../strings";
import "./profilePrompt.css";

const ANSWERING = /^\/member\/(profiles|surveys)(\/|$)/;
const tell = (event) => Promise.resolve(api.post("/api/v1/me/profile-prompt", { event })).catch(() => {});

export default function ProfilePrompt({ hub }) {
  const { member } = hub;
  const pathname = usePathname() || "";
  const router = useRouter();
  const [prompt, setPrompt] = React.useState(null);
  const card = React.useRef(null);
  const told = React.useRef(false); // one answer per pop-up
  const ask = Boolean(member?._id) && !member.adminSession && !ANSWERING.test(pathname);
  React.useEffect(() => {
    if (!ask) return undefined;
    let live = true;
    let timer;
    const show = (p) => {
      if (!live) return;
      // another dialog is open (a celebration, the menu): wait until it is closed
      if (document.querySelector('[aria-modal="true"]')) { timer = setTimeout(() => show(p), 1000); return; }
      told.current = false;
      setPrompt(p);
      tell("shown");
    };
    Promise.resolve(api.get("/api/v1/me/profile-prompt"))
      .then((r) => { if (r?.status === "success" && r.data?.show) timer = setTimeout(() => show(r.data), 900); })
      .catch(() => {}); // no pop-up is better than an error about one
    return () => { live = false; clearTimeout(timer); setPrompt(null); };
  }, [ask]);

  const answer = (event) => {
    if (told.current) return;
    told.current = true;
    tell(event);
    setPrompt(null);
    if (event === "open") router.push(prompt.slug ? `/member/profiles?profile=${encodeURIComponent(prompt.slug)}` : "/member/profiles");
  };
  const answerRef = React.useRef(answer);
  answerRef.current = answer;
  const open = Boolean(prompt);
  React.useEffect(() => {
    if (!open) return undefined;
    const before = document.activeElement;
    card.current?.querySelector(".h-btn-primary")?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") { answerRef.current("later"); return; }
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
  if (!prompt) return null;
  return (
    <div className="pp13" role="dialog" aria-modal="true" aria-labelledby="pp13-t" onClick={(e) => { if (e.target === e.currentTarget) answer("later"); }}>
      <div className="pp13-card" ref={card}>
        <button type="button" className="pp13-x" aria-label={t("pp.close")} onClick={() => answer("later")}><Icon name="close" size={18} /></button>
        <div className="pp13-top">
          <span className="pp13-logo"><img src="/images/logo/mfr-logo.png" alt="MyFrequentRewards" width="150" height="36" /></span>
          <span className="pp13-art" aria-hidden="true"><Icon name="profile" size={34} /></span>
        </div>
        <h2 id="pp13-t" className="pp13-title">{prompt.title}</h2>
        <p className="pp13-text">{prompt.message}</p>
        <span className="pp13-left">{t(prompt.left === 1 ? "pp.leftOne" : "pp.left", { n: prompt.left })}</span>
        <div className="pp13-actions">
          <button type="button" className="h-btn h-btn-primary" onClick={() => answer("open")}>{prompt.button}</button>
          <button type="button" className="h-btn h-btn-ghost" onClick={() => answer("later")}>{t("pp.later")}</button>
        </div>
      </div>
    </div>
  );
}
