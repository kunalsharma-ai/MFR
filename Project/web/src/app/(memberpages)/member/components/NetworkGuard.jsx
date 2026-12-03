"use client";
// What the member area shows when the API does not answer (3 Dec 2026, live: net::ERR_NETWORK_CHANGED / Failed to fetch
// took the page down to "Application error").
//
//   <ConnectionLost onRetry>  full screen, for when there is nothing to show yet (the member could not be loaded)
//   <NetworkBanner />         a slim bar over the hub while calls fail or the browser is offline: the screens keep the
//                             last data they had (react-api-state copies, see hub/sync.js) and the bar offers a retry
//   <ErrorScreen>             the "Something went wrong" screen error.jsx and global-error.jsx show after a crash
//
// The look follows the hub (Fira Sans, MFR blue #2f6bff on #0b1e5b) but is self-contained, because these screens can
// show before or without the hub's own styles.
import React from "react";

const css = `
.mfr-nd{min-height:100vh;display:grid;place-items:center;padding:24px;background:linear-gradient(160deg,#f4f6fb 0%,#e8eefc 100%);font-family:"Fira Sans",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:#0e1530}
.mfr-nd-card{max-width:440px;width:100%;background:#fff;border-radius:20px;padding:32px 28px;text-align:center;box-shadow:0 12px 40px rgba(11,30,91,.12)}
.mfr-nd-ic{width:64px;height:64px;margin:0 auto 16px;border-radius:18px;display:grid;place-items:center;background:rgba(47,107,255,.1);color:#2f6bff}
.mfr-nd h1{font-size:1.35rem;margin:0 0 8px;font-weight:700;color:#0b1e5b}
.mfr-nd p{margin:0 0 22px;color:#56607d;line-height:1.5}
.mfr-nd-btn{appearance:none;border:0;border-radius:12px;padding:12px 22px;font:inherit;font-weight:600;cursor:pointer;background:#2f6bff;color:#fff}
.mfr-nd-btn:hover{background:#1f55df}
.mfr-nd-btn[disabled]{opacity:.6;cursor:default}
.mfr-nd-link{display:inline-block;margin-left:12px;color:#2f6bff;font-weight:600;text-decoration:none}
.mfr-nb{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2000;display:flex;align-items:center;gap:12px;max-width:calc(100% - 32px);padding:10px 12px 10px 16px;border-radius:14px;background:#0b1e5b;color:#fff;font-family:"Fira Sans",ui-sans-serif,system-ui,sans-serif;font-size:.92rem;box-shadow:0 10px 30px rgba(11,30,91,.3)}
.mfr-nb button{appearance:none;border:0;border-radius:10px;padding:7px 12px;font:inherit;font-weight:600;cursor:pointer;background:#ffb020;color:#0b1e5b;flex:none}
.mfr-nb-x{background:transparent!important;color:#fff!important;padding:4px 6px!important;font-size:1.1rem!important}
`;
const Style = () => <style dangerouslySetInnerHTML={{ __html: css }} />;

const WifiOff = () => (
  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 2l20 20" /><path d="M8.5 16.5a5 5 0 0 1 7 0" /><path d="M2 8.82a15 15 0 0 1 4.17-2.65" /><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76" /><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68" /><path d="M5 13a10 10 0 0 1 5.24-2.76" /><path d="M12 20h.01" />
  </svg>
);
const Bolt = () => (
  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
);

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

export function ConnectionLost({ onRetry }) {
  const [busy, setBusy] = React.useState(false);
  const offline = useOffline();
  const retry = () => { setBusy(true); onRetry?.(); setTimeout(() => setBusy(false), 1500); };
  // back online: try again by itself
  React.useEffect(() => {
    const on = () => onRetry?.();
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  }, [onRetry]);
  return (
    <div className="mfr-nd" role="alert">
      <Style />
      <div className="mfr-nd-card">
        <div className="mfr-nd-ic"><WifiOff /></div>
        <h1>{offline ? "You're offline" : "We can't reach MyFrequentRewards"}</h1>
        <p>{offline ? "Check your internet connection. We'll load your account as soon as you're back online." : "Your connection dropped or our server is busy. Your points and answers are safe."}</p>
        <button type="button" className="mfr-nd-btn" onClick={retry} disabled={busy}>{busy ? "Trying…" : "Try again"}</button>
      </div>
    </div>
  );
}

export function ErrorScreen({ onRetry, home = "/member/dashboard" }) {
  return (
    <div className="mfr-nd" role="alert">
      <Style />
      <div className="mfr-nd-card">
        <div className="mfr-nd-ic"><Bolt /></div>
        <h1>Something went wrong</h1>
        <p>This page hit a problem while loading. Your points and answers are safe. Please try again.</p>
        <button type="button" className="mfr-nd-btn" onClick={onRetry}>Try again</button>
        <a className="mfr-nd-link" href={home}>Go to dashboard</a>
      </div>
    </div>
  );
}

function useOffline() {
  const [offline, setOffline] = React.useState(false);
  React.useEffect(() => {
    const sync = () => setOffline(isOffline());
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => { window.removeEventListener("online", sync); window.removeEventListener("offline", sync); };
  }, []);
  return offline;
}

// Shown while calls fail (the "network-error" event from util/api.js) or the browser is offline. It goes away by
// itself once the browser is back online or a minute after the last failure; "Retry" reloads the page's data.
export function NetworkBanner({ onRetry }) {
  const offline = useOffline();
  const [failedAt, setFailedAt] = React.useState(0);
  const [dismissedAt, setDismissedAt] = React.useState(0);
  React.useEffect(() => {
    const onFail = () => setFailedAt(Date.now());
    const onOnline = () => { setFailedAt(0); onRetry?.(); };
    document.addEventListener("network-error", onFail);
    window.addEventListener("online", onOnline);
    return () => { document.removeEventListener("network-error", onFail); window.removeEventListener("online", onOnline); };
  }, [onRetry]);
  React.useEffect(() => {
    if (!failedAt) return undefined;
    const id = setTimeout(() => setFailedAt(0), 60_000);
    return () => clearTimeout(id);
  }, [failedAt]);
  // closed by the member: stays closed until the next failure
  const show = (offline || failedAt > 0) && !(dismissedAt && dismissedAt >= failedAt);
  if (!show) return null;
  return (
    <div className="mfr-nb" role="status" aria-live="polite">
      <Style />
      <span>{offline ? "You're offline. Showing your last saved data." : "Connection problem. Some data may be out of date."}</span>
      {!offline ? <button type="button" onClick={() => { setFailedAt(0); onRetry?.(); }}>Retry</button> : null}
      <button type="button" className="mfr-nb-x" aria-label="Close" onClick={() => setDismissedAt(Date.now())}>×</button>
    </div>
  );
}

// Keeps a crash inside one part of the member area (the "Application error" white page): the part shows the error
// screen with a retry instead. resetKey (the path) clears it when the member moves to another page.
export class AreaBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error, info) { console.error("[member] a screen failed to draw", error, info?.componentStack); }
  componentDidUpdate(prev) { if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false }); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <ErrorScreen onRetry={() => { this.props.onRetry?.(); this.setState({ failed: false }); }} />;
  }
}
