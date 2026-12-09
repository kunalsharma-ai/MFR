import { teenNames } from "./teenWord.js";
// Issue (3 Dec 2026, live: net::ERR_NETWORK_CHANGED / Failed to fetch): a call that got no answer
export function networkFailure(error) {
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const result = {
    status: "error",
    code: "network",
    offline,
    message: offline ? "You are offline. Check your connection and try again." : "We could not reach the server. Please try again.",
    data: null,
    error: String(error?.message || error || ""),
  };
  if (typeof document !== "undefined" && typeof CustomEvent !== "undefined") {
    document.dispatchEvent(new CustomEvent("network-error", { detail: result }));
  }
  return result;
}
export const isNetworkFailure = (r) => Boolean(r && r.status === "error" && r.code === "network");

export class API {
  #tokenPath
  #token
  constructor(baseUrl = "", tokenPath = "token", credentials = "same-origin") {
    this.#tokenPath = tokenPath;
    this.baseUrl = baseUrl;
    this.credentials = credentials;
  }
  set Token(token) {
    this.#token = token
  }
  async request(method, endpoint, { body, headers = {} } = {}) {

    try {
      const url = `${this.baseUrl}${endpoint}`;
      const token = typeof window === 'undefined'
        ? null
        : (!this.#tokenPath)
          ? null
          : localStorage.getItem(this.#tokenPath)
      const defaultHeaders = {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${this.#token ?? token}` }),
      };
      const mergedHeaders = {
        ...defaultHeaders,
        ...headers,
      };
      if (body instanceof FormData) {
        delete mergedHeaders['Content-Type'];
      }
      const config = {
        method,
        headers: mergedHeaders,
        credentials: this.credentials
      };

      if (body && method !== 'GET') {
        config.body = body instanceof FormData ? body : JSON.stringify(body);
      }
      const response = await fetch(url, config);

      if (!response.ok) {
        let errorData;
        try {
          errorData = await response.json();
        } catch {
          errorData = { message: response.statusText };
        }
        // A 502/503 page from the proxy (HTML, not JSON) came back as { message } with no status, and every caller
        // that checks status !== "error" took it for a success (the dashboard showed "Your profile is complete").
        if (!errorData || typeof errorData !== "object" || Array.isArray(errorData)) errorData = { message: response.statusText };
        if (errorData.status !== "error") errorData = { ...errorData, status: "error", httpStatus: response.status };
        if (!errorData.message) errorData.message = response.status >= 500 ? "Our server is busy. Please try again in a moment." : "The request could not be completed.";
        // the gateway could not reach the API (502/503/504): the member area shows its "connection problem" bar too
        if (response.status >= 502 && response.status <= 504 && typeof CustomEvent !== "undefined") {
          document.dispatchEvent(new CustomEvent("network-error", { detail: errorData }));
        }

        // deleted, held or deactivated from MADP: signed out, back to the sign-in page, which says why
        if (['account_deleted', 'account_inactive'].includes(errorData?.code) && typeof window !== 'undefined') {
          try { localStorage.removeItem('token'); } catch {}
          window.location.assign(errorData.code === 'account_deleted' ? '/login?deleted=1' : '/login?inactive=1');
          return errorData;
        }
        // Teen turning 18: the account is paused until the adult terms are accepted on the move screen
        if (errorData?.code === 'adult_terms_required' && typeof window !== 'undefined' && !window.location.pathname.startsWith('/member/adult')) {
          window.location.assign('/member/adult');
          return errorData;
        }
        document.dispatchEvent(
          new CustomEvent('error-received', {
            detail: {
              status: response.status,
              message: errorData.message
            },
          })
        )
        return errorData;
      }
      try {
        return teenNames(endpoint, await response.json()); // issue #192: "Teen", never "Minor", in profile/survey names
      } catch {
        // a 200 that is not JSON (a proxy page while the API restarts): same shape as any other failed call
        const bad = { status: "error", code: "bad_response", message: "The server sent an answer we could not read. Please try again.", data: null };
        if (typeof CustomEvent !== "undefined") document.dispatchEvent(new CustomEvent("network-error", { detail: bad }));
        return bad;
      }

    } catch (error) {
      // No answer at all (offline, network changed, server unreachable, request blocked). This used to be thrown:
      // every caller without a catch left an "Uncaught (in promise)" behind, and a screen that read the result while
      // drawing took the whole page down ("Application error"). It is now answered like an HTTP error, which every
      // caller already handles ({ status: "error" }), and the member area shows a "connection lost" notice.
      return networkFailure(error);
    }

  }
  async getHtml(url, config = { mode: "no-cors" }) {
    let response;
    try {
      response = await fetch(url, config);
    } catch (error) {
      return networkFailure(error);
    }
    if (!response.ok) {
      let errorData;
      try {
        errorData = await response.json();
        console.log(errorData)
      } catch {

        errorData = { message: response.statusText };
      }

      document.dispatchEvent(
        new CustomEvent('error-received', {
          detail: {
            status: response.status,
            message: errorData.message
          },
        })
      )
      return errorData;
    }
    return await response.text();
  }
  get(endpoint, options = {}) {
    return shareRead(this, 'GET', endpoint, options);
  }

  post(endpoint, body, options = {}) {
    if (isReadPost(endpoint, body)) return shareRead(this, 'POST', endpoint, { ...options, body });
    // many other POSTs here are reads too (survey lists, history filters), so a POST does not forget the kept answers;
    // the POSTs that earn points (quality settle, a finished survey) end in bumpRewards(), which does
    return this.request('POST', endpoint, { ...options, body });
  }

  put(endpoint, body, options = {}) {
    forgetReads();
    return this.request('PUT', endpoint, { ...options, body });
  }

  patch(endpoint, body, options = {}) {
    forgetReads();
    return this.request('PATCH', endpoint, { ...options, body });
  }

  delete(endpoint, body, options = {}) {
    forgetReads();
    return this.request('DELETE', endpoint, { ...options, body });
  }
  copy(endpoint, body = {}, options = {}) {
    return this.request('COPY', endpoint, { ...options, body });
  }
}
// ── one request for the same read (Kunal, 7 Dec 2026) ──────────────────────────────────────────────────────────────
// Several parts of a member page ask for the same thing at the same moment (the header, the sidebar, the page and the
// prize machine each read the points, the profile list or the rewards). The same read sent while one is on its way,
// or within READ_SHARE_MS of its answer, gets that answer instead of a new request. Every caller gets its own copy, so
// one screen changing the result never changes another's. A save (PUT, PATCH, DELETE) or bumpRewards()
// forgets every kept answer, so a read after a save or after earning points always goes to the server.
const READ_SHARE_MS = 2000;
const reads = new Map(); // key -> { p: Promise, at: number | 0 while in flight }
const copy = (v) => {
  if (v === null || typeof v !== "object") return v;
  try { return structuredClone(v); } catch { return JSON.parse(JSON.stringify(v)); }
};
const onlyKeys = (body, keys) => Boolean(body) && typeof body === "object" && !(body instanceof FormData) && Object.keys(body).every((k) => keys.includes(k));
// POSTs that only read: the profile list, the member's own rewards, and answers to named questions
function isReadPost(endpoint, body) {
  const path = String(endpoint).split("?")[0].replace(/\/+$/, "");
  if (path === "/api/v1/profile") return onlyKeys(body, ["category"]);
  if (path === "/api/v1/rewards") return onlyKeys(body, ["user"]);
  if (path === "/api/v1/me") return onlyKeys(body, ["questions"]) && Array.isArray(body.questions);
  return false;
}
export function forgetReads() {
  reads.clear();
}
function shareRead(client, method, endpoint, options) {
  const { headers, body } = options || {};
  if (typeof window === "undefined" || (headers && Object.keys(headers).length)) return client.request(method, endpoint, options);
  const key = `${method} ${client.baseUrl}${endpoint} ${body ? JSON.stringify(body) : ""}`;
  const hit = reads.get(key);
  if (hit && (!hit.at || Date.now() - hit.at < READ_SHARE_MS)) return hit.p.then(copy);
  const entry = { at: 0, p: null };
  entry.p = client.request(method, endpoint, options).then((r) => {
    // only a good answer is kept for others; a failed one is not handed on, the next caller asks again
    if (reads.get(key) === entry) {
      if (r && r.status !== "error") entry.at = Date.now();
      else reads.delete(key);
    }
    return r;
  });
  reads.set(key, entry);
  return entry.p.then(copy);
}

export default API
export const api = new API("", null)