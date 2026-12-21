// Teen sign-up: a server refusal is shown on the step that can fix it, and empty phone codes are filled (MFR00082).
import { describe, it, expect } from 'vitest';
import { serverErrors, stepOf, phoneCodes, formKey } from '../src/teen/signupErrors.js';

describe('server errors map to the form', () => {
  it('renames guardian and consent fields', () => {
    expect(formKey('guardian.phone')).toBe('g.phone');
    expect(formKey('guardian.relation')).toBe('relation');
    expect(formKey('consent.privacy')).toBe('consent');
    expect(serverErrors({ 'guardian.phone': 'phone', 'guardian.email': 'guardian_is_teen' })).toEqual({ 'g.phone': 'phone', 'g.email': 'guardian_is_teen' });
  });
  it('goes to the first step that has a refused field', () => {
    expect(stepOf(['g.phone'])).toBe(3);
    expect(stepOf(['g.phone', 'phone'])).toBe(2);
    expect(stepOf(['dob', 'g.email'])).toBe(1);
    expect(stepOf(['consent'])).toBe(4);
    expect(stepOf(['something_else'])).toBe(0);
  });
});

describe('phone codes', () => {
  const teen = (phone, country = 'CA') => ({ phone, location: { country } });
  it("fills the parent's empty code from the Teen's", () => {
    expect(phoneCodes(teen({ country: 'CA', number: '' }), { phone: { country: '', number: '6479876543' } }).guardian).toEqual({ country: 'CA', number: '6479876543' });
  });
  it("fills the Teen's empty code from the country of residence, and the parent's with it", () => {
    const p = phoneCodes(teen({ country: '', number: '' }, 'ca'), { phone: { country: '', number: '' } });
    expect(p.teen.country).toBe('CA');
    expect(p.guardian.country).toBe('CA');
  });
  it('never changes a code already chosen', () => {
    const p = phoneCodes(teen({ country: 'US', number: '' }), { phone: { country: 'IN', number: '98' } });
    expect(p).toEqual({ teen: null, guardian: null });
  });
  it('does nothing while no country is known', () => {
    expect(phoneCodes(teen({ country: '', number: '' }, ''), { phone: { country: '', number: '' } })).toEqual({ teen: null, guardian: null });
  });
});
