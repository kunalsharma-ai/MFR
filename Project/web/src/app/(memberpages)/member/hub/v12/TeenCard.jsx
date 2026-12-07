"use client";
// Round 12 (Kunal, 30 Nov 2026): the Teen profile and survey card, "neon quest".
// Design only. Tile (tiles.jsx) still decides every value on it: name, points (XP), questions, minutes, state,
// progress, the action and the lock. This file only draws them:
//   stage  a small 3D scene in the card's own palette: an animated sky pattern (one of six per card), a moving neon
//          floor grid, a glowing pedestal with the topic's 3D art floating on it, two topic objects orbiting it,
//          sparkles, the topic tag with its icon, and the XP gem badge
//   body   the kind (profile / survey) with the topic icon, the name, one short line that says what the card is
//          about (v12/strings.js), the facts, the quality note and the progress bar
//   foot   the state and the action
// Every Teen profile and survey topic has its own palette, art, objects, icon and line (v12/teenIds.js).
import React from "react";
import Icon from "../icons.jsx";
import { t } from "../strings";
import { teenIdOf } from "./teenIds";

const E = (n) => `/hub/3d/${n}.webp`;
const tx = (key, fallback) => { const s = t(key); return s === key ? fallback : s; };

export default function TeenCard12(v) {
  const id = teenIdOf(v.k, v.kind);
  const c1 = id?.c1 || v.c1, c2 = id?.c2 || v.c2, c3 = id?.c3 || "#e9d5ff";
  const art = id ? E(id.art) : v.art;
  const sats = id ? id.sats : v.sats;
  const ic = id?.ic || (v.kind === "survey" ? "surveys" : "profile");
  const tag = id ? tx(`v12.t.${v.k}.tag`, v.topic) : v.topic;
  const line = id ? tx(`v12.t.${v.k}.line`, "") : "";
  const kicker = v.topic || (v.kind === "survey" ? t("v12.survey") : t("v12.profile"));
  return (
    <li className={`c10 t12 m${v.motif} is-${v.state} ${v.featured ? "is-featured" : ""}`} style={{ "--c1": c1, "--c2": c2, "--c3": c3, "--i": Math.min(v.i || 0, 12) }}>
      <button type="button" className="c10-btn t12-btn" onClick={v.onClick} disabled={v.disabled} aria-label={v.ariaLabel || `${v.cta}: ${v.name}`}>
        <i className="t12-frame" aria-hidden="true" />
        <span className="t12-card">
          <span className="t12-stage" aria-hidden="true">
            <i className="t12-motif" />
            <i className="t12-orb a" /><i className="t12-orb b" />
            <i className="t12-floor" />
            <i className="t12-ped" />
            <span className="t12-hero">{art ? <img src={art} alt="" width="84" height="84" loading="lazy" decoding="async" /> : null}</span>
            {sats?.length ? (
              <>
                <span className="t12-oy o0"><img className="t12-sat" src={E(sats[0])} alt="" width="30" height="30" loading="lazy" decoding="async" /></span>
                <span className="t12-oy o1"><img className="t12-sat" src={E(sats[1])} alt="" width="26" height="26" loading="lazy" decoding="async" /></span>
              </>
            ) : null}
            <i className="t12-spark p1" /><i className="t12-spark p2" /><i className="t12-spark p3" />
            {tag ? <span className="t12-chip"><Icon name={ic} size={13} /><span>{tag}</span></span> : null}
            {v.pts ? <span className={`t12-xp ${v.done ? "won" : ""}`}><i className="t12-gem" /><b>{v.pts}</b><em>{v.rewardLabel}</em></span> : null}
            {v.done ? <span className="c10-stamp t12-stamp"><Icon name="check" size={14} /></span> : null}
            {v.locked ? (
              <span className="c10-lock">
                <i className="c10-chain a" /><i className="c10-chain b" />
                <span className="c10-pad"><img src={E("lock")} alt="" width="54" height="54" loading="lazy" decoding="async" /></span>
              </span>
            ) : null}
          </span>
          <span className="t12-body">
            <span className="t12-kick">
              <span className="t12-ic"><Icon name={ic} size={14} /></span>
              <span className="t12-kt">{kicker}{v.num != null ? ` · #${String(v.num).padStart(2, "0")}` : ""}</span>
              {v.ribbon ? <span className="t12-new">{v.ribbon}</span> : null}
            </span>
            <b className="c10-name t12-name">{v.name}</b>
            {line ? <span className="t12-line"><Icon name="spark" size={13} /><span>{line}</span></span> : null}
            {v.meta?.length ? <span className="c10-meta t12-meta">{v.meta.map((m, j) => <span key={j}><Icon name={m.icon} size={12} /> {m.text}</span>)}</span> : null}
            <span className="t12-q"><img src={E("lightning")} alt="" width="16" height="16" loading="lazy" />{v.quality}</span>
            {v.showBar ? <span className="c10-bar t12-bar"><i style={{ "--w": `${v.p}%` }} /><b>{v.p}%</b></span> : null}
            {v.locked && v.lockText ? <span className="c10-locktx t12-locktx"><Icon name="lock" size={12} /> {v.lockText}</span> : null}
          </span>
          <span className="c10-foot t12-foot">
            <span className="c10-state">{v.stateLabel}</span>
            {v.cta ? <span className="c10-go">{v.cta}{v.disabled ? null : <Icon name={v.locked ? "lock" : "arrow"} size={13} />}</span> : null}
          </span>
        </span>
        <i className="c10-shine" aria-hidden="true" />
      </button>
    </li>
  );
}
