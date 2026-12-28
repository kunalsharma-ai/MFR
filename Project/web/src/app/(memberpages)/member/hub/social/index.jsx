"use client";
// Social Media Rewards on MyFrequentRewards: gives the shared screens (SocialRewards.jsx, the same file on the T2O and MHO
// sites) this site's API, router and messages.
import React from "react";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/util";
import { useToast } from "@/hooks";
import { useHub } from "../store";
import { SocialRewardsBanner, SocialRewardsPage, SocialRewardsPopup, useSocialRewards } from "./SocialRewards.jsx";
import "./social-rewards.css";

const PATH = "/api/v1/me/social-rewards";
// no pop-up while the member answers questions, or is on the page already
const BUSY = /^\/member\/(profiles|surveys|social-rewards)(\/|$)/;
async function call(answer) {
  const r = await answer;
  if (r?.status !== "success") throw new Error(r?.message || "Something went wrong. Please try again.");
  return r.data;
}

function useSite() {
  const router = useRouter();
  return {
    name: "MyFrequentRewards",
    load: () => call(api.get(PATH)),
    send: (form) => call(api.post(PATH, form)),
    popup: () => call(api.get(`${PATH}/popup`)),
    tell: (event) => Promise.resolve(api.post(`${PATH}/popup`, { event })).catch(() => {}),
    toast: (message) => useToast({ status: "success", message }), // eslint-disable-line react-hooks/rules-of-hooks -- a plain function
    go: () => router.push("/member/social-rewards"),
  };
}
const useMemberKey = () => useHub().member?._id || null;

/** { section, open, ... }: whether the menu shows the section and the dashboard its banner. */
export const useSocial = () => useSocialRewards(useSite(), useMemberKey());
export const SocialPage = () => <SocialRewardsPage site={useSite()} />;
export const SocialBanner = () => <SocialRewardsBanner site={useSite()} member={useMemberKey()} />;
export const SocialPopup = () => <SocialRewardsPopup site={useSite()} member={useMemberKey()} quiet={BUSY.test(usePathname() || "")} />;
