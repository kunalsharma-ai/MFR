"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/util";
import { useMember } from "@/Context";
import { bumpRewards, useRewardsTick, readPaidProfiles, creditQualityScore } from "@/hooks/useRewardsRefresh";
import { isCore, basicsDone, questionCountOf, learnPrimary, profilePointsOf } from "@/app/(memberpages)/member/(member pages)/profiles/ps/profileRules";

const slugOf = (x) => String(x?.slug || "").toLowerCase();
const fetchProfiles = (category) => api.post("/api/v1/profile", { category }).then((r) => learnPrimary(Array.isArray(r?.data) ? r.data : []));
const fetchMySurveys = () => api.post("/api/v1/me/survey", {}).then((r) => (Array.isArray(r?.data) ? r.data : []));

export default function useProfileGate() {
  const user = useMember();
  const tick = useRewardsTick(); // read again right after something was paid
  const enabled = Boolean(user?._id && user?.category);
  // same key as the Profiles page, so both share one request
  const profilesQ = useQuery({ queryKey: ["profiles", user?.category, "false"], queryFn: () => fetchProfiles(user.category), enabled });
  const paidQ = useQuery({ queryKey: ["ps-paid", user?._id, tick], queryFn: () => readPaidProfiles(user), enabled, retry: false });

  return useMemo(() => {
    const loading = !enabled || profilesQ.isLoading || paidQ.isLoading;
    const profiles = profilesQ.data || [];
    const paid = paidQ.data || {};
    const coreDone = basicsDone(profiles);
    // the four basics (the ones that exist for this category) in the database order, with their progress: the lock pop-up lists them
    const core = profiles.filter((p) => isCore(p.slug)).map((p) => ({ slug: p.slug, name: p.name, done: Number(p.status) >= 100 || paid[p.slug] !== undefined }));
    // Profiles and surveys are kept apart (Kunal, 30 Nov 2026): a profile is done when its own answers are complete (or its
    // reward was paid), never because a survey with the same slug was completed
    const isDone = (p) => paid[p.slug] !== undefined || Number(p.status) >= 100;
    // every other profile of the member's category, as the database has it
    const extras = profiles
      .filter((p) => !isCore(p.slug))
      .map((p) => {
        const questions = questionCountOf(p);
        // points: the ones set on the profile in the admin (the same value is paid when it is completed)
        return { ...p, done: isDone(p), questions, points: profilePointsOf(p), loi: Math.max(1, Math.round((questions * 8) / 60)) };
      });
    const pending = extras.filter((p) => !p.done);
    return {
      loading,
      coreDone,
      core,
      extras,
      pending,
      allDone: coreDone, // the surveys open with the four basics; the other profiles stay optional (see `pending`)
      paid, // { slug: points paid } from the rewards in the database
      profileSlugs: new Set(extras.map((p) => slugOf(p))), // a survey with one of these slugs is the profile itself, not a normal survey
    };
  }, [enabled, profilesQ.isLoading, profilesQ.data, paidQ.isLoading, paidQ.data]);
}

let syncing = null;

export function syncSurveyRewards(user) {
  if (!user?._id || !user?.category) return Promise.resolve();
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      // a completed survey never pays a profile any more (profiles and surveys are separate); the server settles the
      // Quality Score for completed surveys and profiles
      const surveys = await fetchMySurveys();
      const done = surveys.filter((s) => s?.participationStatus === "complete" && s?.slug);
      if (!done.length) return;
      const quality = await creditQualityScore(user, done.map((s) => `survey:${slugOf(s)}`));
      if (quality) {
        bumpRewards(); // sidebar, header, dashboard and My Account read the new balance
        await user?.Reload?.(); // the header reads the new Quality Score
      }
    } catch (e) {
      console.log(e);
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}