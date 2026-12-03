"use client";
// Any page that crashed while drawing: the MFR "Something went wrong" screen with a retry, instead of the bare
// "Application error: a client-side exception has occurred" page. (The member area has its own, member/error.jsx.)
import React from "react";
import { ErrorScreen } from "./(memberpages)/member/components/NetworkGuard";

export default function SiteError({ error, reset }) {
  React.useEffect(() => { console.error("[site] page error", error); }, [error]);
  return <ErrorScreen onRetry={() => reset()} home="/" />;
}
