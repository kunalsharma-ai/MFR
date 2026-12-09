import { ACTIONS } from '../config/actions.js';
import { ApiError } from './httpApi.js';

// The page's requests, modelled on MyHealthOpinions' Account Care page (account-actions-src/src/services/memberApi.js there):
//   POST /api/v1/auth/delete/verify  { password }                the Verify step checks the password on the server
//   POST /api/v1/auth/delete         { id, action, password }    files the request for the Support Team (MADP Data requests)
//   DELETE /api/v1/me                                            then signs the member out, as MHO does
export const DELETE_ENDPOINT = '/api/v1/auth/delete';
const VERIFY_ENDPOINT = '/api/v1/auth/delete/verify';
const MAX_ATTEMPTS = 5;
const LOCK_SECONDS = 30;

function headers() {
  // the member site keeps its token in localStorage ("token") and in the authorization cookie; send both ways
  let token = '';
  try { token = localStorage.getItem('token') || ''; } catch { /* storage blocked */ }
  return { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

async function send(url, method, body) {
  let res;
  try {
    res = await fetch(url, { method, credentials: 'same-origin', headers: headers(), body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    throw new ApiError('We could not reach the server. Check your connection and try again.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  return { ok: res.ok && data?.status !== 'error', status: res.status, data };
}

async function signOut() {
  try { await send('/api/v1/me', 'DELETE'); } catch { /* the browser copy is cleared below anyway */ }
  try { localStorage.clear(); } catch { /* ignore */ } // same as the site's own Log out (Context/member.js)
}

export function createMfrApi({ memberId = '', onSignedOut } = {}) {
  let password = '';
  let attempts = 0;

  return {
    mode: 'http',
    getAccountStatus: async () => ({ status: 'active' }),
    getCurrentRequest: async () => null,

    async verifyPassword(typed) {
      const { ok, status, data } = await send(VERIFY_ENDPOINT, 'POST', { password: typed });
      if (ok) { attempts = 0; password = typed; return { ok: true, token: 'verified' }; }
      if (status === 429) return { ok: false, error: 'too_many_attempts', retryAfter: LOCK_SECONDS };
      if (status === 403) throw new ApiError(data?.message || 'This can’t be done from this session.');
      if (status !== 401 && status !== 400) throw new ApiError('We couldn’t verify your password. Please try again.');
      if (/no password yet/i.test(data?.message || '')) throw new ApiError(data.message);
      attempts += 1;
      if (attempts >= MAX_ATTEMPTS) { attempts = 0; return { ok: false, error: 'too_many_attempts', retryAfter: LOCK_SECONDS }; }
      return { ok: false, attemptsRemaining: MAX_ATTEMPTS - attempts };
    },

    async createRequest(apiAction) {
      const action = Object.values(ACTIONS).find((a) => a.apiAction === apiAction)?.code;
      if (action === undefined) throw new ApiError('This action is not available.');
      const { ok, status, data } = await send(DELETE_ENDPOINT, 'POST', { id: memberId, action, password });
      if (!ok) {
        const message = data?.message || 'Something went wrong. Please try again.';
        // a wrong password: back to the Verify step with the server's message
        if (/password/i.test(message)) throw new ApiError(message, { status: 401, code: 'verification_expired' });
        throw new ApiError(message, { status, code: data?.error || 'server_error', data });
      }
      password = ''; // done: do not keep it
      const d = data?.data || {};
      await signOut();
      onSignedOut?.();
      return { id: d.requestId || d.id || '', action: apiAction, status: 'submitted', submittedAt: new Date().toISOString(), history: [], signedOut: true };
    },

    cancelRequest: async () => { throw new ApiError('A request cannot be cancelled from here.'); },
  };
}
