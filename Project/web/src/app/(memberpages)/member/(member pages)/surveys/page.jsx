"use client";
// Member hub v3 (Nov 2026): the survey discovery screen lives in ../../hub/surveys.jsx; this file only mounts it.
// It no longer imports the old dashboard's history table: the page never showed it, but importing it put the old
// dashboard, its data table and date picker into this page's download (Dec 2026 performance audit).
// The data, the lock until the four basic profiles are complete, and Start (/survey?name=<slug>) are unchanged.
import SurveysPage from "../../hub/surveys.jsx";

export default function page() {
  return <SurveysPage />;
}
