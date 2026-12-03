"use client";
// A member page that crashed while drawing (Next.js route error boundary): the MFR "Something went wrong" screen with a
// retry, instead of the bare "Application error: a client-side exception has occurred" page.
import React from "react";
import { ErrorScreen } from "./components/NetworkGuard";

export default function MemberError({ error, reset }) {
  React.useEffect(() => { console.error("[member] page error", error); }, [error]);
  return <ErrorScreen onRetry={() => reset()} />;
}
