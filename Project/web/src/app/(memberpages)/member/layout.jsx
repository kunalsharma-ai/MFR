"use client";
import React from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import RewardSync from "./components/RewardSync";
import AdminSessionBanner from "./components/AdminSessionBanner";
import { useMember, useMemberNetwork } from "@/Context";
import LoadingOverlay from "@/componentsMHO/LoadingOverlay";
import HubShell from "./hub/Shell.jsx";
import { PwaRegister } from "./hub/engage/pwa.jsx";
import { refreshSynced } from "./hub/sync";
import { ConnectionLost, NetworkBanner, AreaBoundary } from "./components/NetworkGuard";

// Member hub redesign (Nov 2026): HubShell replaces MemberHeader + MemberSidebar + MemberFooter
// (those files stay in components/ untouched). The profile studio and survey pages render inside it unchanged.
// No answer from the API (3 Dec 2026): a first load that cannot reach the API shows "connection lost, try again"
// instead of loading forever; afterwards a banner says so while the screens keep their last data, and a screen that
// fails to draw shows "Something went wrong, try again" instead of taking the whole site down.
function layout({ children }) {
  const user = useMember();
  const network = useMemberNetwork();
  const pathname = usePathname();
  const qc = useQueryClient();
  const retry = React.useCallback(() => {
    refreshSynced("");
    qc.invalidateQueries();
  }, [qc]);
  if (!user) return network.down ? <ConnectionLost onRetry={network.retry} /> : <LoadingOverlay />;
  return (
    <>
      {user.adminSession ? <AdminSessionBanner session={user.adminSession} /> : null}
      <RewardSync />
      <PwaRegister />
      <NetworkBanner onRetry={retry} />
      <HubShell>
        <AreaBoundary resetKey={pathname} onRetry={retry}>{children}</AreaBoundary>
      </HubShell>
    </>
  );
}

export default layout;
