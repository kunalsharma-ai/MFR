"use client";
// Kunal, 30 Nov 2026: the moment the member finishes the last of the four primary profiles (Basic, Educational,
// Professional, Financial), a pop-up celebrates it: every profile is done, every survey is open now, and the other
// profiles wait in the Surveys section. It shows once per member, and only when the member finished them in this visit
// (someone who finished them before never sees it out of the blue).
import React from "react";
import { useRouter } from "next/navigation";
import useProfileGate from "@/hooks/useProfileGate";
import { useParentStatus } from "../v9/parentStore";
import Icon from "../icons.jsx";
import { t } from "../strings";
import { play } from "../sound";
import { usePrefs, motionReduced } from "../prefs";
import "./allDone.css";

const KEY = (id) => `mfr.primaryDone.${id}`;
const seen = (id) => { try { return localStorage.getItem(KEY(id)) === "1"; } catch { return false; } };
const markSeen = (id) => { try { localStorage.setItem(KEY(id), "1"); } catch { /* storage blocked */ } };
const COLORS = { consumer: ["#FF8A00", "#FF5E7E", "#FFC233", "#2F6BFF"], professional: ["#2F6BFF", "#4F46E5", "#FFC233", "#14C9B5"], teen: ["#7C3AED", "#FF3B8D", "#FFC233", "#2EE6CF"] };

export default function AllPrimaryDone({ hub }) {
  const { member, type } = hub;
  const gate = useProfileGate();
  const parent = useParentStatus();
  const router = useRouter();
  const still = motionReduced(usePrefs());
  const before = React.useRef(null); // the gate as first seen in this visit: true / false
  const [open, setOpen] = React.useState(false);
  const ready = Boolean(member?._id) && !gate.loading && !parent.loading;
  const done = ready && gate.coreDone && parent.done;
  React.useEffect(() => {
    if (!ready) return;
    if (before.current === null) { before.current = done; return; }
    if (done && before.current === false && !seen(member._id)) {
      markSeen(member._id);
      setOpen(true);
      play("complete");
    }
    before.current = done;
  }, [ready, done]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => setOpen(false);
  React.useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!open) return null;
  const colors = COLORS[type] || COLORS.consumer;
  return (
    <div className={`ad11 ad11-${type}`} role="dialog" aria-modal="true" aria-labelledby="ad11-t" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="ad11-card">
        {still ? null : (
          <span className="ad11-confetti" aria-hidden="true">
            {Array.from({ length: 40 }, (_, i) => (
              <i key={i} style={{ "--x": `${(i * 37) % 100}%`, "--d": `${(i % 8) * 80}ms`, "--r": `${(i * 53) % 360}deg`, "--c": colors[i % colors.length], "--s": `${0.7 + ((i * 13) % 6) / 10}` }} />
            ))}
          </span>
        )}
        <img className="ad11-art" src="/hub/3d/trophy.webp" alt="" width="120" height="120" />
        <h2 id="ad11-t" className="ad11-title">{t("v9.allDoneTitle")}</h2>
        <p className="ad11-text">{t("v9.allDoneText")}</p>
        <div className="ad11-actions">
          <button type="button" className="h-btn h-btn-primary" autoFocus onClick={() => { close(); router.push("/member/surveys"); }}>
            <Icon name="surveys" size={17} /> {t("v9.allDoneCta")}
          </button>
          <button type="button" className="h-btn h-btn-ghost" onClick={close}>{t("v9.allDoneLater")}</button>
        </div>
      </div>
    </div>
  );
}
