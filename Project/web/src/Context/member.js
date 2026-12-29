"use client";
import { leaveConnect } from "@/app/(memberpages)/member/hub/connect/push.js";
import React, { createContext, useContext, useEffect, useLayoutEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { api } from "@/util";
import LoadingOverlay from "@/componentsMHO/LoadingOverlay";
import { clearSynced } from "@/app/(memberpages)/member/hub/sync";
const MemberContext = createContext();
function notLoggedIn(pathname, router) {
  if (typeof pathname !== "string") return;
  return;
  if (pathname.startsWith("/member")) router.replace("/");
  if (pathname.startsWith("/admin")) router.replace("/");
}

async function loadUserInfo() {
  try {
    let temp = await api.get(`/api/v1/me`);
    if (temp.status === "error") {
      const e = new Error(temp.message);
      e.network = temp.code === "network" || temp.code === "bad_response";
      throw e;
    }
    if ("data" in temp)
      return {
        ...temp.data,
        fullname: temp.data.fullName,
        firstname: temp?.data?.name?.first,
        lastname: temp?.data?.name?.last,
      };
  } catch (error) {
    const e = new Error(error.message);
    e.network = Boolean(error.network);
    throw e;
  }
}
class ValidUser {
  constructor(userinfo, router) {
    this.userinfo = userinfo;
    this.router = router;
  }
  termsAccepted() {
    // Teens never see the adult consent pages: their parent or guardian accepted the Teen terms (MINOR-2026.10)
    // before the teen could set a password, and the API records that as parent.consent === true.
    const cat = String(this.userinfo?.category || "");
    if (/minor/.test(cat) && this.userinfo?.parent?.consent === true) return true;
    return (
      "terms" in this.userinfo &&
      this.userinfo.terms instanceof Array &&
      this.userinfo.terms.length !== 0
    );
  }
  emailVerified() {
    return (
      "isVerified" in this.userinfo &&
      "email" in this.userinfo.isVerified &&
      this.userinfo.isVerified.email === "verified"
    );
  }
  async hasCompletedWelcomeSurvey() {
    return true;
    try {
      let temp = await api.post(`/api/v1/response`, {
        ["survey.slug"]: "welcome",
        status: "complete",
      });
      if (temp.status === "error") {
        return false;
      }
      return (
        "data" in temp && Array.isArray(temp.data) && temp.data.length === 1
      );
    } catch (error) {
      console.error(error);
      return false;
    }
  }
  isAdmin() {
    return (
      "role" in this.userinfo && ["root", "admin"].includes(this.userinfo.role)
    );
  }
  // true: the member may stay on this page. false: they were sent somewhere else (the page must not show meanwhile)
  async allowAccess(pathname) {
    if (pathname.startsWith("/admin")) {
      if (!this.isAdmin()) { this.router.replace("/"); return false; }
    }
    if (pathname.startsWith("/member")) {
      if (!this.emailVerified()) {
        this.router.replace(`/?verifyemail=${this.userinfo.mail}`);
        return false;
      }

      if (!this.termsAccepted()) {
        const category = this.userinfo?.category?.trim().toLowerCase();

        const consentPages = {
          b2b: "/auth/consent/b2b",
          "b2b-minor": "/auth/consent/b2b",
          b2c: "/auth/consent/consumer",
          "b2c-minor": "/auth/consent/consumer",
          consumer: "/auth/consent/consumer",
          "consumer-minor": "/auth/consent/consumer",
        };

        // a Professional category under another name (business, professional) still gets the B2B terms
        this.router.replace(consentPages[category] || (/b2b|business|professional/.test(category || "") ? "/auth/consent/b2b" : "/auth/consent/consumer"));
        return false;
      }

      if (!(await this.hasCompletedWelcomeSurvey())) {
        this.router.replace("/survey?name=welcome");
        return false;
      }
    }
    return true;
  }
}
const LOAD_FRESH_MS = 60_000; // see the GET /me effect below

export function MemberProvider({ children }) {
  const [isLoading, setIsLoading] = React.useState(true);
  const [reload, setReload] = useState(1);
  const [networkDown, setNetworkDown] = useState(false);
  const [me, setMe] = useState(null);
  // false until the first check of the member is done: a member page is not shown before that, so a first-time member never sees the
  // dashboard for a moment before being sent to the consent page. Later checks (Reload, another page) never hide a page.
  const [ready, setReady] = useState(false);
  // The page is prerendered (static export), so the server and the first browser render must be the same: both show the page. The gate
  // switches on right after hydration, before the browser paints (a layout effect), so the page is never seen and React finds no mismatch.
  const [hydrated, setHydrated] = useState(false);
  useLayoutEffect(() => setHydrated(true), []);
  const [categories, setCategories] = useState([]);
  const [router, pathname] = [useRouter(), usePathname()];
  // the same function on every render (setReload never changes), so the network value below stays the same object
  const Reload = React.useCallback(() => {
    setReload((n) => n + 1);
  }, []);
  function update(data) {
    if (!Boolean(data)) updateMe(null);
    else updateMe(data);
  }
  async function Logout() {
    await leaveConnect(); // SampConnect's notifications in this browser end here
    await api.delete("/api/v1/me");

    if (typeof window === "undefined") return;
    clearSynced(); // the member hub's stored dashboard data (hub/sync.js)
    localStorage.clear();
    Reload();
    router.replace("/");
  }

  function updateMe(data) {
    setMe({
      ...data,
      Reload,
      Logout,
      update,
    });
  }

  useEffect(() => {
    api
      .get(`/api/v1/category/`)
      .then((resp) => {
        if (resp.status === "success") {
          setCategories(resp.data || []);
        }
      })
      .catch((err) => {
        console.error("Failed to load categories", err);
      });
  }, []);

  // GET /me ran again on every page change (and every ?profile= change), and each run also read /me/profile: moving
  // around the member area sent both again and again (Kunal, 7 Dec 2026). Now a page change within LOAD_FRESH_MS of the
  // last read only checks the access rules again with the member already loaded; Reload() always reads again.
  const lastLoad = React.useRef({ at: 0, reload: 0, resp: null });
  useEffect(() => {
    const last = lastLoad.current;
    if (last.resp && last.reload === reload && Date.now() - last.at < LOAD_FRESH_MS) {
      const user = new ValidUser(last.resp, router);
      user.allowAccess(pathname).then((stay) => { if (stay) setReady(true); }).catch(() => {});
      return;
    }
    setIsLoading(true);
    loadUserInfo()
      .then(async (resp) => {
        let user = new ValidUser(resp, router);

        const stay = await user.allowAccess(pathname);
        setNetworkDown(false);
        lastLoad.current = { at: Date.now(), reload, resp };
        updateMe(resp);
        if (stay) setReady(true);
      })
      .catch((err) => {
        if (err?.network) {
          // No answer from the API (offline, network changed): that is not "signed out". A member already loaded
          // stays on screen; on a first load the member area shows "connection lost, try again" instead of an
          // endless loading screen (member/layout.jsx).
          setNetworkDown(true);
          setReady(true);
          return;
        }
        setNetworkDown(false);
        setMe(null);
        setReady(true); // not signed in: the page shows as before and handles it itself
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [reload, pathname]);
  useEffect(() => {
    if (isLoading) return () => {};

    api.get(`/api/v1/me/profile`).then((resp) => {
      // a failed read (no answer, an error) keeps what is on screen; it never turns a signed-out visitor into a member
      if (!me || !resp || resp.status === "error" || !resp.data) return;
      update({
        ...me,
        ...resp.data,
      });
    });
  }, [isLoading]);

  const qualityScoreTotal =
    categories.find(
      (item) =>
        item?.name?.trim().toLowerCase() === me?.category?.trim().toLowerCase(),
    )?.qualityScoreScale ?? 0;

  // Memoized (Dec 2026 performance audit): this provider renders again on every page change (usePathname), and a new
  // member object each time made every screen that reads useMember() (header, menu, the page) draw again for nothing.
  const member = React.useMemo(() => (me ? { ...me, qualityScoreTotal } : null), [me, qualityScoreTotal]);
  // for the member area's "connection lost" screen: down when /me got no answer and no member is loaded yet
  const networkIsDown = networkDown && !member;
  const network = React.useMemo(() => ({ down: networkIsDown, retry: Reload }), [networkIsDown, Reload]);

  const waiting = hydrated && !ready && typeof pathname === "string" && pathname.startsWith("/member");
  return (
    <NetworkContext.Provider value={network}>
      <MemberContext.Provider value={member}>
        {waiting ? <LoadingOverlay /> : children}
      </MemberContext.Provider>
    </NetworkContext.Provider>
  );
}

// Read by member/layout.jsx (useMember() stays the member object or null, as every screen expects).
const NetworkContext = createContext({ down: false, retry: () => {} });
export const useMemberNetwork = () => useContext(NetworkContext);

export function useMember() {
  return useContext(MemberContext);
}
