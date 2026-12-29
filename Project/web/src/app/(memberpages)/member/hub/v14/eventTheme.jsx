"use client";
// Special-day themes of the member hub (Dec 2026). MADP holds the calendar of festivals, national days and awareness
// days; the API gives this member the days of their own country (GET /api/v1/me/event-themes) and the hub dresses
// itself: background, bars, icons, cards and a greeting line. Nothing here knows a single event: a new one in MADP just appears.
// The engine in ../events is a copy from MADP (see the first line of its files).
import React from "react";
import { api } from "@/util";
import { useEventThemes } from "../events/useEventThemes.js";
import { onColor, shade } from "../prefs";
import { t } from "../strings";
import { PARTS } from "./eventParts.js";
import "./eventTheme.css";

const Ctx = React.createContext(null);
const data = async (call) => {
  const r = await call;
  if (r?.status !== "success") throw new Error(r?.message || "event themes");
  return r.data;
};

/** hub: useHub(); dark, still: the member's own display choices. children(vars) gets the colours of the day, or null. */
export function EventThemeProvider({ hub, dark, still, onColours, section, children }) {
  const themes = useEventThemes({
    load: () => data(api.get("/api/v1/me/event-themes")),
    save: (prefs) => data(api.put("/api/v1/me/event-themes", prefs)),
    audience: hub.type,
    name: hub.member?.firstname,
    dark,
    still,
    onColours,
    skin: { target: () => document.querySelector(".hub.v8"), parts: PARTS },
    section,
  });
  return (
    <Ctx.Provider value={themes}>
      <div ref={themes.page} className="evx-page" aria-hidden="true" />
      {children}
    </Ctx.Provider>
  );
}

/** The colours of the day as the hub's own variables; they lie over the member's palette and are never saved. */
export const eventVars = (c, dark) =>
  c && {
    "--primary": c.accent, "--secondary": c.accent2, "--accent": c.accent2, "--primary-hover": shade(c.accent, dark ? 0.12 : -0.12), "--on-primary": onColor(c.accent),
    "--a1": c.accent, "--a2": c.accent2, "--cta-bg": `linear-gradient(100deg, ${c.fill} 0%, ${c.fill2} 100%)`,
  };

/** The greeting of the day, on top of the dashboard. No box and no gap on an ordinary day. */
export function EventBanner() {
  const { banner } = React.useContext(Ctx);
  return <div ref={banner} className="evx-card" />;
}

/** The member's choice, for Settings. Hiding one day from its card and picking "All days" here brings it back. */
export function useEventChoice() {
  const { prefs, choose, still, setStill } = React.useContext(Ctx);
  return { mode: prefs.mode, set: (mode) => choose({ mode, hidden: [] }), label: t("st.events"), still, setStill };
}
export const EVENT_MODES = ["all", "essential", "off"];
