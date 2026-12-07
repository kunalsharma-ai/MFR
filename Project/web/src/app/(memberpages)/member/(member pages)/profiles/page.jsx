"use client";
import React from "react";
import { useRouter, usePathname } from "next/navigation";
import { useForm } from "react-hook-form";
// import Question from "@/app/(memberpages)/survey/components/Question";
import { api, Page } from "@/util";
import { useMember, useQuery as useQueryParameters } from "@/Context";
import LoadingOverlay from "@/componentsMHO/LoadingOverlay";
import { useToast } from "@/hooks";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { bumpRewards } from "@/hooks/useRewardsRefresh";
import useProfileGate from "@/hooks/useProfileGate";
import GateDialog from "./ps/GateDialog";
import useProfileDark from "@/hooks/useProfileDark";
import "./ps/ps.css";
import PsFlow from "./ps/PsFlow";
import useClickSounds from "./ps/useClickSounds";
import { ui } from "./ps/sound";
import { setRewardData } from "./ps/rules";
import { setProfileNames } from "./ps/i18n";
import { visibleProfiles, normalizeInterests, basicsDone, isCore, learnPrimary } from "./ps/profileRules";
import ProfileStudio from "../../hub/profile.jsx";
import { useParentStatus } from "../../hub/v9/parentStore.js";

// the previous design (?classic=1) is downloaded only when it is asked for
const ClassicProfiles = React.lazy(() => import("./ClassicProfiles.jsx"));

/* ---------------------------------------------------------------------------------------------------------
   Profiles page, "Rewards Club" design. Same data and logic as ClassicProfiles above (same profile API call,
   same ?profile=<slug> link); only the look changed. Add ?classic=1 to the address to open the previous design.

   What the member sees (ps/profileRules.js): Basic, Education, Professional and Financial first, then the other profiles
   below them. Those others cannot be opened until the basics are complete: clicking one shows a short message instead.
   Points and quality score: the API pays them when a profile is completed and stores them in the database; this page only
   reads them (GET /api/v1/me/points) and tells the other screens to read them again (bumpRewards, user.Reload).
   --------------------------------------------------------------------------------------------------------- */
// kept for visibleProfiles(): the hub lists only the four basics, whatever the interests are
const MIN_STATUS = 1;
const fetchProfileList = (category) => api.post("/api/v1/profile", { category }).then((r) => learnPrimary(r.data));

function SkinProfiles() {
  const [user, query, router, pathname, qc] = [useMember(), useQueryParameters(), useRouter(), usePathname(), useQueryClient()];
  // Adults / Under 18 is decided at sign-up (date of birth -> user.category) and the profile API returns that set.
  const cat = user?.category === "minor" ? "minor" : "b2c";
  const profileKey = ["profiles", user?.category, "false"];
  const fetchProfiles = React.useCallback(() => fetchProfileList(user.category), [user?.category]);
  const { data: profiles = [], isLoading } = useQuery({ queryKey: profileKey, queryFn: fetchProfiles });
  // the interests the member ticked at sign-up (saved as the answer "interests"); decide which other profiles are listed
  const { data: interests = [], isLoading: interestsLoading } = useQuery({
    queryKey: ["ps-interests", user?._id],
    queryFn: () => api.post("/api/v1/me", { questions: ["interests"] }).then((r) => normalizeInterests(r?.data?.interests)),
    enabled: Boolean(user?._id),
  });
  // the member's rewards as the database holds them: profileRewards, profilePoints, pointsPerProfile (null when the call fails)
  const pointsKey = ["ps-points", user?._id];
  const fetchPoints = React.useCallback(() => api.get("/api/v1/me/points").then((r) => (r?.status === "error" ? null : r?.data ?? null)), []);
  const { data: points, isFetched: pointsFetched } = useQuery({ queryKey: pointsKey, queryFn: fetchPoints, enabled: Boolean(user?._id), retry: false });
  // the Profiles page lists only Basic, Education, Professional and Financial
  const visible = React.useCallback((list) => visibleProfiles(Array.isArray(list) ? list : [], interests, MIN_STATUS).filter((p) => isCore(p.slug)), [interests]);
  const shown = React.useMemo(() => visible(profiles), [profiles, visible]);
  const [dark] = useProfileDark(); // day / night button in the header
  useClickSounds(); // v4.1: every button, link, tab and chip plays a note

  // ---- The hub lists Basic, Education, Professional and Financial first, then every other (topic) profile, filled with this same
  // form (?profile=<slug>) once those four are complete (issue #109: no profile is listed in the Survey section).
  const [notice] = React.useState(null);

  // ---- Prize Machine: capsules = the profiles listed; which of them are won = the rewards the database holds
  // The other profiles have a capsule too (worth the points of the profile). They are listed on this page only under "Completed"; the
  // Survey section lists the ones still to do (see hooks/useProfileGate.js).
  const parent = useParentStatus(); // Teens: parent onboarding and consent come before the topic profiles
  const gate = useProfileGate();
  const gateRef = React.useRef(gate);
  gateRef.current = gate;
  const applyRewards = React.useCallback((all, pts) => {
    const list = Array.isArray(all) ? all : [];
    const { extras, paid } = gateRef.current;
    const wonExtra = new Set(extras.filter((e) => e.done).map((e) => e.slug));
    // a profile taken as a survey is worth the points of its card (what was paid, once it is done)
    const pointsOf = {};
    extras.forEach((e) => { pointsOf[e.slug] = (e.done && paid?.[e.slug]) || Number(e.points) || 0; });
    setProfileNames(list);
    setRewardData({
      uid: user?._id,
      cat,
      profiles: [...visible(list), ...list.filter((p) => !isCore(p.slug))], // a capsule for EVERY profile of the member's category: the four first, then all the others
      completed: list.map((p) => (wonExtra.has(p.slug) ? { ...p, status: 100 } : p)),
      points: pts,
      pointsOf,
    });
  }, [user?._id, cat, visible]);
  // Issue #154: the server pays a completed profile and adds its Quality Score point when the answers are saved
  // (PATCH /api/v1/me/profile) and again checks on every read of the points (GET /api/v1/me/points), so this page only
  // shows what the database holds. It used to pay from the browser too (PUT /api/v1/rewards, POST /me/quality/settle),
  // a second path for the same completion.
  React.useEffect(() => {
    if (!Array.isArray(profiles) || isLoading || interestsLoading || !pointsFetched || gate.loading) return;
    applyRewards(profiles, points);
  }, [applyRewards, profiles, points, isLoading, interestsLoading, pointsFetched, gate.loading, gate.extras]); // eslint-disable-line react-hooks/exhaustive-deps
  // called by the flow right after a profile was saved: the API has just paid its points and raised the quality score
  const afterSave = React.useCallback(async () => {
    const fresh = await qc.fetchQuery({ queryKey: profileKey, queryFn: fetchProfiles, staleTime: 0 });
    const pts = await qc.fetchQuery({ queryKey: pointsKey, queryFn: fetchPoints, staleTime: 0 });
    applyRewards(fresh, pts);
    user?.Reload?.(); // the header reads the new Quality Score
  }, [qc, fetchProfiles, fetchPoints, applyRewards, user?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  const doneExtras = React.useMemo(() => gate.extras.filter((e) => e.done).map((e) => ({ ...e, status: 100 })), [gate.extras]);
  // the other profiles open after the four basics; for a Teen also after the parent onboarding and consent (round 10)
  const canOpen = (slug) => isCore(slug) || (gate.coreDone && parent.done);
  const [gateOpen, setGateOpen] = React.useState(false); // the pop-up of a locked capsule: what to finish first
  const open = (p) => {
    if (canOpen(p.slug)) { ui("open"); return router.push(`?profile=${p.slug}`, { scroll: false }); }
    if (gate.coreDone && !parent.done) { ui("open"); return document.getElementById("parent-section")?.scrollIntoView({ behavior: "smooth", block: "start" }); }
    setGateOpen(true); // not open yet: the pop-up lists the four basics to start
  };
  const hub = () => router.push(pathname, { scroll: false });
  // a link to a profile that is not open yet goes back to the hub
  const blockedLink = Boolean(query.profile) && !isLoading && !gate.loading && !canOpen(query.profile);
  React.useEffect(() => {
    if (blockedLink) router.replace(pathname, { scroll: false });
  }, [blockedLink]); // eslint-disable-line react-hooks/exhaustive-deps
  if (isLoading || interestsLoading) return <></>;
  const current = query.profile && canOpen(query.profile) ? profiles.find((p) => p.slug === query.profile) : null;
  const at = current ? shown.indexOf(current) : -1;
  const next = at >= 0 ? shown[at + 1] : null;
  // Issue #109: every profile, the four basics and the topic profiles, is a profile on this page (none is listed under Surveys any
  // more). After a topic profile, "next" is the next topic profile still to do, and "back" returns to this page.
  const isExtra = Boolean(current) && !isCore(current.slug);
  const nextExtra = isExtra ? gate.pending.find((p) => p.slug !== current.slug) : null;
  // a profile still to do is a survey card (opened from Surveys); a finished one is listed here under Completed profiles
  const fromSurveys = isExtra && !gate.extras.find((e) => e.slug === current.slug)?.done;
  return (
    <>
    {/* Member hub v3 (Nov 2026): the profile studio (hero + profile cards) replaces the v4.1 world cards; the question flow
        (PsFlow) is unchanged. The Prize Machine moved to the Rewards page (/member/rewards#prize-machine). */}
    {current ? null : (
      <ProfileStudio
        profiles={shown}
        more={gate.extras.filter((e) => e.done)} // Kunal, 30 Nov 2026: the other profiles are survey cards; finished ones come back here
        gate={gate}
        extrasDone={doneExtras}
        onOpen={open}
        isLocked={(slug) => !canOpen(slug)}
        isDone={(p) => gate.paid?.[p.slug] !== undefined}
        morePending={gate.coreDone ? gate.pending.length : 0}
        ready={!gate.loading}
      />
    )}
    <div className="ps" data-theme={dark ? "dark" : "light"} style={current ? { minHeight: "calc(100vh - 70px)", overflowX: "hidden" } : { minHeight: 0, background: "transparent" }}>
      {current ? (
        <PsFlow
          key={current.slug}
          survey={current}
          user={user}
          endpage="/api/v1/me/profile"
          asSurvey={fromSurveys} // the other profiles are survey cards on the Surveys page (Kunal, 30 Nov 2026): back goes there
          onHub={fromSurveys ? () => router.push("/member/surveys") : hub}
          onSaved={afterSave}
          hasNext={isExtra ? Boolean(nextExtra) : Boolean(next)}
          onNextProfile={() => { const target = isExtra ? nextExtra : next; if (target) open(target); }}
        />
      ) : null}
      <GateDialog
        open={gateOpen}
        gate={gate}
        onClose={() => setGateOpen(false)}
        onStart={(slug) => { setGateOpen(false); router.push(`?profile=${slug}`, { scroll: false }); }}
      />
      {notice ? (
        <div className="toasts" role="status" aria-live="polite">
          <div className="toast" key={notice.id}>{notice.text}</div>
        </div>
      ) : null}
    </div>
    </>
  );
}

export default function ProfilesPage() {
  const query = useQueryParameters();
  // ?classic=1 opens the previous design and stays on it (the old page changes the address itself, which would
  // otherwise drop the flag); ?classic=0 goes back to the new design.
  const [classic, setClassic] = React.useState(false);
  React.useEffect(() => {
    try {
      if (query.classic === "1") sessionStorage.setItem("profiles-classic", "1");
      if (query.classic === "0") sessionStorage.removeItem("profiles-classic");
      setClassic(sessionStorage.getItem("profiles-classic") === "1");
    } catch {
      setClassic(query.classic === "1");
    }
  }, [query.classic]);
  return classic ? <React.Suspense fallback={null}><ClassicProfiles /></React.Suspense> : <SkinProfiles />;
}
