"use client";
// Issue #201: one ticket (conversation + reply) in the member hub's look; the screen lives in ../../../hub/tickets.jsx.
// It used to mount the admin ticket page, which let a member pick a ticket status the API ignored.
import React from "react";
import { TicketPage } from "../../../hub/tickets.jsx";

export default function page() {
  return (
    <React.Suspense fallback={null}>
      <TicketPage />
    </React.Suspense>
  );
}
