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
        return await response.json();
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
    return this.request('GET', endpoint, options);
  }

  post(endpoint, body, options = {}) {
    return this.request('POST', endpoint, { ...options, body });
  }

  put(endpoint, body, options = {}) {
    return this.request('PUT', endpoint, { ...options, body });
  }

  patch(endpoint, body, options = {}) {
    return this.request('PATCH', endpoint, { ...options, body });
  }

  delete(endpoint, body, options = {}) {
    return this.request('DELETE', endpoint, { ...options, body });
  }
  copy(endpoint, body = {}, options = {}) {
    return this.request('COPY', endpoint, { ...options, body });
  }
}
export default API
export const api = new API("", null)