"use client";
// Last line of defence for the whole site: an error in the root layout itself. Next.js shows this instead of the bare
// "Application error" page. It must render its own <html> and <body>.
import React from "react";
import { ErrorScreen } from "./(memberpages)/member/components/NetworkGuard";

export default function GlobalError({ error, reset }) {
  React.useEffect(() => { console.error("[site] error", error); }, [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>
        <ErrorScreen onRetry={() => reset()} home="/" />
      </body>
    </html>
  );
}
