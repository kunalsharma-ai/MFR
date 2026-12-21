// Teen sign-up: what the server refused, shown on the step where it can be fixed (ticket MFR00082, Dec 2026).
// Before this, a refusal such as the parent's phone (checked on the server with the phone's country code) sent the
// member back to step 3 with no message, and Continue → Complete registration looped back to step 3 for ever.

// which fields each step checks (TeenSignup.jsx uses the same list)
export const STEP_KEYS = {
  1: ['firstName', 'middleName', 'lastName', 'dob', 'gender', 'genderSelf'],
  2: ['email', 'phone', 'country', 'state', 'city', 'zip'],
  3: ['relation', 'g.firstName', 'g.middleName', 'g.lastName', 'g.dob', 'g.email', 'g.phone', 'g.gender'],
  4: ['consent', 'captcha'],
};

// the server's field names → the form's: guardian.email → g.email, guardian.relation → relation, consent.x → consent
export function formKey(k) {
  const s = String(k || '');
  if (s === 'guardian.relation') return 'relation';
  if (s.startsWith('guardian.')) return `g.${s.slice('guardian.'.length)}`;
  if (s.startsWith('consent.')) return 'consent';
  if (s.startsWith('location.')) return s.slice('location.'.length);
  return s;
}

// { "guardian.phone": "phone" } → { "g.phone": "phone" }
export function serverErrors(fields = {}) {
  const out = {};
  Object.entries(fields || {}).forEach(([k, code]) => { const f = formKey(k); if (!out[f]) out[f] = String(code || 'invalid'); });
  return out;
}

// the first step that has one of these fields; 0 when none of them is on the form
export function stepOf(keys = []) {
  for (const n of [1, 2, 3, 4]) if (keys.some((k) => STEP_KEYS[n].includes(k))) return n;
  return 0;
}

// A phone number is only valid with its country code. The Teen's code comes from the IP or time zone, and the parent's
// was never filled in, so a number typed without picking a code was refused by the server. Fill each empty code from
// the Teen's own code or country of residence. A code already chosen is never changed.
export function phoneCodes(teen = {}, guardian = {}) {
  const tPhone = teen.phone || {};
  const gPhone = guardian.phone || {};
  const home = String(teen.location?.country || '').toUpperCase();
  const tCode = tPhone.country || home;
  const gCode = gPhone.country || tCode;
  return {
    teen: (tPhone.country || '') === tCode ? null : { ...tPhone, country: tCode },
    guardian: (gPhone.country || '') === gCode ? null : { ...gPhone, country: gCode },
  };
}
