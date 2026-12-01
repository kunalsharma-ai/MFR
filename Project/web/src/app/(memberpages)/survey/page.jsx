"use client";
import React from "react";
import { useRouter, usePathname } from "next/navigation";
import { useQuery as useQueryParameters, useMember } from "@/Context";
import { useQuery, useMutation } from "@tanstack/react-query";

import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { enGB } from "date-fns/locale";

import { Grid } from "@mui/material";
import LoadingOverlay from "@/componentsMHO/LoadingOverlay";
import { api, Page } from "@/util";

import SecurityCheck from "./components/SecurityCheck";
import SurveyAlreadyTaken from "./components/SurveyAlreadyTaken";
import Survey from "./components/Survey";
import useProfileGate from "@/hooks/useProfileGate";
import { bumpRewards } from "@/hooks/useRewardsRefresh";
import { isCore } from "@/app/(memberpages)/member/(member pages)/profiles/ps/profileRules";
import { useParentStatus } from "@/app/(memberpages)/member/hub/v9/parentStore";

export default function page() {
  const [user, router, query, pathName] = [
    useMember(),
    useRouter(),
    useQueryParameters(),
    usePathname(),
  ];
  const [surveyCompleted, setSurveyCompleted] = React.useState(false);
  const [errorPopup, setErrorPopup] = React.useState({
    title: "Security Check",
    message: null,
    btns: {
      ok: "Try Again",
      cancel: "Go Back",
    },
    onOk: (e) => {
      setErrorPopup({ ...prev, message: null });
    },
    onCancel: (e) => {
      router.push("/");
    },
  });
  const consentPages = {
    b2b: "/auth/consent/b2b",
    "b2b-minor": "/auth/consent/b2b",
    b2c: "/auth/consent/consumer",
    "b2c-minor": "/auth/consent/consumer",
    consumer: "/auth/consent/consumer",
    "consumer-minor": "/auth/consent/consumer",
  };

  React.useEffect(() => {
    if (!user) return;
    if (
      user.terms === null ||
      user.terms === undefined ||
      user.terms.length === 0
    ) {
      router.replace(consentPages[user?.category] || "/auth/consent/consumer");
    }
  }, [user]);
  // Round 9 (Kunal): no survey opens before the basic profiles are done (and, for a Teen, the parent steps). A direct
  // link goes back to the Surveys page, which shows what to finish. The server checks the same rule.
  const gate = useProfileGate();
  const parent = useParentStatus();
  const slug = String(query?.name || "").toLowerCase();
  const isProfile = isCore(slug) || Boolean(gate.profileSlugs?.has(slug));
  const gateReady = !gate.loading && !parent.loading;
  const blocked = Boolean(slug) && gateReady && !isProfile && (!gate.coreDone || !parent.done);
  // Profiles and surveys are kept apart (Kunal, 30 Nov 2026): a profile is never filled in the survey runner. An old link
  // to a profile opens it on the Profiles page, where its answers are saved as profile answers.
  const asProfile = Boolean(slug) && gateReady && isProfile;
  React.useEffect(() => {
    if (asProfile) router.replace(`/member/profiles?profile=${encodeURIComponent(slug)}`);
    else if (blocked) router.replace("/member/surveys?locked=1");
  }, [blocked, asProfile]); // eslint-disable-line react-hooks/exhaustive-deps
  const {
    data: survey,
    isLoading: surveyLoading,
    isError: surveyError,
  } = useQuery({
    queryKey: ["survey", query?.name],
    queryFn: async ({ queryKey }) => {
      const [_key, slug] = queryKey;
      const resp = await api.put("/api/v1/me/survey", { slug });
      if (resp.status === "error") throw new Error(resp.message);
      return resp.data;
    },
    enabled: Boolean(query?.name && user?.category) && gateReady && !blocked && !asProfile,
    retry: false,
  });
  const isLoading = surveyLoading || (!survey && !surveyError);

  return (
    <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={enGB}>
      <Grid
        size={12}
        container
        sx={{
          bgcolor: "primary.main",
          backgroundImage: "url(/imagesmfr/facts-bg-last.png)",
          backgroundSize: "cover",
          backgroundRepeat: "no-repeat",
          backgroundPosition: "center",
          minHeight: "100vh",
          minWidth: "100vw",
        }}
        justifyContent="center"
        alignItems="center"
        py={2}
      >
        <Grid
          container
          direction="column"
          alignItems="center"
          spacing={0}
          sx={{
            width: { xs: "90vw", lg: "80vw", xl: "70vw" },
            minHeight: "90vh",
            overflow: "hidden",
            bgcolor: "white",
            borderRadius: 4,
            boxShadow: 24,
            border: 1.5,
            borderColor: "#33aaca",
            py: 3,
            px: { xs: 1, md: 4 },
            textAlign: "justify",
          }}
        >
          {isLoading ? (
            <LoadingOverlay />
          ) : surveyCompleted ? (
            <Grid
              size={12}
              container
              alignItems="space-between"
              sx={{ minHeight: "calc(90vh - 125px)" }}
            >
              <Grid
                container
                size={12}
                alignItems="center"
                justifyContent={"center"}
                mb={4}
              >
                <img src="/images/logo/mfr-logo.png" alt="logo" width={220} />
              </Grid>
              <Page.Box
                component="div"
                sx={{
                  textAlign: "justify",
                  p: 3,
                  width: "100%",
                  minHeight: "calc(90vh - 215px)",
                  bgcolor: (theme) => theme.palette.cardbg.main,
                  border: (theme) => `1px solid ${theme.palette.divider}`,
                  color: (theme) => theme.palette.cardtext.main,
                  textShadow: "1px 1px 1px rgba(0, 0, 0, 0.1)",
                }}
                dangerouslySetInnerHTML={{ __html: survey?.thankyou }}
              />
              <Grid size={12} container justifyContent="center" mt={2}>
                <Page.MuiButton
                  variant="contained"
                  color="primary"
                  sx={{
                    height: "36px",
                    fontWeight: 600,
                  }}
                  onClick={() => {
                    router.push("/member/dashboard");
                  }}
                >
                  Go to Dashboard
                </Page.MuiButton>
              </Grid>
            </Grid>
          ) : (
            <>
              <Grid
                container
                size={12}
                alignItems="center"
                justifyContent={{ xs: "center", md: "space-between" }}
                pb={2}
                mb={1}
                spacing={{ xs: 1, md: 2 }}
                direction={{ xs: "column", md: "row" }}
                sx={{ borderBottom: "1px solid #f4f4f4" }}
              >
                <Page.Box sx={{ position: "relative" }}>
                  <Page.Box
                    sx={
                      {
                        // width:220,
                        // height: { xs: "60px", md: "80px" },
                        // width: { xs: "180px", md: "300px" },
                      }
                    }
                  >
                    <img
                      src="/images/logo/mfr-logo.png"
                      alt="logo"
                      width={220}
                    />
                  </Page.Box>{" "}
                  {/* <Page.Box
                      component="img"
                      src="/imagesmfr/dol-sign.gif"
                      alt="logo"
                      width={ { xs: 15, md: 20 } }
                      sx={ {
                        position: "absolute",
                        right: -4.5,
                        top: { xs: 0, md: 5 },
                      } }
                    /> */}
                </Page.Box>

                <Page.Text
                  sx={{
                    flex: 1,
                    textAlign: "right",
                    // ml: { xs: 0, md: "-220px" },
                    fontSize: { xs: "18px", lg: "24px" },
                    fontWeight: 600,
                    color: "primary.main",
                  }}
                >
                  {survey?.slug === "welcome"
                    ? `Welcome ${user?.name.first.Capitalize()}`
                    : survey?.name}
                </Page.Text>
              </Grid>
              {Boolean(surveyError) ? (
                <SurveyAlreadyTaken
                  onExit={(e) => {
                    router.push("/member/dashboard");
                  }}
                  timeout={10}
                />
              ) : (
                <Survey
                  survey={survey}
                  user={user}
                  onError={(err) => {
                    setErrorPopup((prev) => ({
                      ...prev,
                      ...err,
                    }));
                  }}
                  onComplete={(status) => {
                    setSurveyCompleted(status);
                    // Issue #154: saving the survey as complete settled it on the server (points + Quality Score), so the
                    // screens only read the new numbers again
                    if (status) user?.Reload?.();
                    bumpRewards(); // issue #108: Activity and the survey counts read the finished survey right away
                    setTimeout(() => {
                      router.replace("/member/dashboard");
                    }, 30000);
                  }}
                />
              )}
            </>
          )}
        </Grid>
        <SecurityCheck
          title={errorPopup.title}
          errorMessage={errorPopup.message}
          onOk={errorPopup.onOk}
          onCancel={errorPopup.onCancel}
          btns={errorPopup.btns}
        />
      </Grid>
    </LocalizationProvider>
  );
}
