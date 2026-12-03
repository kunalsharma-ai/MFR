"use client"
import React from "react";
import LoadingOverlay from "@/componentsMHO/LoadingOverlay";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { MemberProvider } from "./member";
import { TelemetryProvider } from "./telemetry";
import { QueryProvider } from "./query";

export { useQuery, QueryProvider } from "./query";
export { useTelemetry, TelemetryProvider } from "./telemetry"
export { useMember, useMemberNetwork, MemberProvider } from "./member";



export function ContextProviders({ children }) {

  // Made once per page load. A new QueryClient on every render threw the whole cache away whenever this provider
  // re-rendered, so every screen fetched again and showed its loading state (Kunal, 3 Dec 2026: repeated requests).
  const [queryClient] = React.useState(() => new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
  }));

  return <React.Suspense fallback={ <></> }>
    <QueryClientProvider client={ queryClient }>
      <MemberProvider>
        <TelemetryProvider>
          <QueryProvider>
            { children }
          </QueryProvider>
        </TelemetryProvider>
      </MemberProvider>
    </QueryClientProvider>
  </React.Suspense>
}