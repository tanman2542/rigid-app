import { describe, expect, it } from 'vitest';
import { cooldownLeft, isEmail, validateInvite, parseEmails, parseMoney, validateJob, validateShiftEdit, unknownEmailMessage, missingProfileMessage, pausedAccountMessage, notConnectedMessage, signInCode, signInEmail } from '@core/index.ts';

describe('validate', () => {
  it('emails', () => {
    expect(isEmail('noah@rigid.test')).toBe(true);
    expect(isEmail('nope')).toBe(false);
    expect(parseEmails('a@b.co, bad, c@d.io')).toEqual(['a@b.co', 'c@d.io']);
  });
  it('shift edits', () => {
    const now = new Date('2026-12-10T20:00:00Z');
    expect(validateShiftEdit({ clock_in_at: '2026-12-10T14:00:00Z', clock_out_at: '2026-12-10T18:00:00Z', edit_reason: 'forgot' }, now)).toEqual([]);
    expect(validateShiftEdit({ clock_in_at: '2026-12-10T14:00:00Z', clock_out_at: '2026-12-10T13:00:00Z', edit_reason: '' }, now)).toEqual(['Clock-out must be after clock-in.', 'Add a reason for the change.']);
    expect(validateShiftEdit({ clock_in_at: '2026-12-10T14:00:00Z', clock_out_at: '2026-12-10T15:00:00Z', break_minutes: 90, edit_reason: 'x' }, now)).toContain('Break is longer than the shift.');
  });
  it('jobs and money', () => {
    expect(validateJob({ name: 'A' })).toEqual([]);
    expect(validateJob({ name: ' ', contract_value: -1, lat: 1 })).toHaveLength(3);
    expect(parseMoney('$12,500.50')).toBe(12500.5);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('abc')).toBeNaN();
  });
  it('counts down the resend wait', () => {
    expect(cooldownLeft(0, 5000)).toBe(0);
    expect(cooldownLeft(1000, 1000)).toBe(60);
    expect(cooldownLeft(1000, 31_500)).toBe(30);
    expect(cooldownLeft(1000, 61_000)).toBe(0);
    expect(cooldownLeft(1000, 999_999)).toBe(0);
  });
  it('sign-in codes keep the digits from a pasted email', () => {
    expect(signInCode('123 456')).toBe('123456');
    expect(signInCode('code: 12345678 extra')).toBe('12345678');
    expect(signInCode('123456789')).toBe('12345678');
    expect(signInCode('abc')).toBe('');
    expect(signInCode(null)).toBe('');
  });
  it('sign-in email drops a pasted space and ignores caps', () => {
    expect(signInEmail('  Sam@X.Test ')).toBe('sam@x.test');
    expect(signInEmail(null)).toBe('');
  });
  it('owner sign-in never tells Noah to ask Noah', () => {
    expect(unknownEmailMessage('crew')).toMatch(/Ask Noah/);
    expect(unknownEmailMessage('owner')).not.toMatch(/Ask Noah/);
    expect(missingProfileMessage('owner')).toMatch(/owner profile/);
    expect(missingProfileMessage('crew')).toMatch(/crew list/);
    expect(pausedAccountMessage('owner')).toMatch(/Another owner/);
    expect(pausedAccountMessage('crew')).toMatch(/Ask Noah/);
    const plain = notConnectedMessage();
    expect(plain).toMatch(/not connected/);
    expect(plain).toContain('EXPO_PUBLIC_SUPABASE_URL');
    expect(plain).toContain('EXPO_PUBLIC_SUPABASE_ANON_KEY');
  });
  it('checks the add crew form the same way in app and server', () => {
    expect(validateInvite({ full_name: '  Alex   Rivera ', email: ' ALEX@X.co ', hourly_rate: 30.456 })).toEqual({ ok: true, value: { full_name: 'Alex Rivera', email: 'alex@x.co', hourly_rate: 30.46 } });
    expect(validateInvite({ full_name: 'A', email: 'a@x.co', hourly_rate: null })).toMatchObject({ ok: true });
    expect(validateInvite({ full_name: 42, email: 'a@x.co' })).toMatchObject({ ok: false, error: 'Add their name.' });
    expect(validateInvite({ full_name: 'A', email: 'nope' })).toMatchObject({ ok: false });
    expect(validateInvite({ full_name: 'A', email: 'a@x.co', hourly_rate: '25' })).toMatchObject({ ok: false });
    expect(validateInvite({ full_name: 'A', email: 'a@x.co', hourly_rate: 900 })).toMatchObject({ ok: false });
    expect(validateInvite({ full_name: 'x'.repeat(81), email: 'a@x.co' })).toMatchObject({ ok: false });
    expect(validateInvite(null)).toMatchObject({ ok: false });
  });
});

import { US_ZONES, validateCompanySettings } from '@core/validate.ts';
describe('company settings', () => {
  it('cleans good values', () => {
    expect(validateCompanySettings({ company_name: '  RIGID   Steel & Glass ', overtime_weekly_hours: '40', auto_close_hours: '14' }))
      .toEqual({ ok: true, value: { company_name: 'RIGID Steel & Glass', overtime_weekly_hours: 40, auto_close_hours: 14 } });
  });
  it('rejects bad values in plain words', () => {
    expect(validateCompanySettings({ company_name: '', overtime_weekly_hours: 40, auto_close_hours: 14 })).toMatchObject({ ok: false, error: expect.stringMatching(/Company name/) });
    expect(validateCompanySettings({ company_name: 'R', overtime_weekly_hours: 90, auto_close_hours: 14 })).toMatchObject({ ok: false, error: expect.stringMatching(/Overtime/) });
    expect(validateCompanySettings({ company_name: 'R', overtime_weekly_hours: '', auto_close_hours: 14 })).toMatchObject({ ok: false });
    expect(validateCompanySettings({ company_name: 'R', overtime_weekly_hours: 40, auto_close_hours: 0 })).toMatchObject({ ok: false, error: expect.stringMatching(/Auto clock-out/) });
  });
  it('offers Mountain time first and only real zones', () => {
    expect(US_ZONES[0].id).toBe('America/Denver');
    for (const z of US_ZONES) expect(() => new Intl.DateTimeFormat('en-US', { timeZone: z.id })).not.toThrow();
  });
});

import { isDay } from '@core/validate.ts';
describe('job dates and notes', () => {
  it('checks real days and their order', () => {
    expect(isDay('2027-02-28')).toBe(true);
    expect(isDay('2027-02-30')).toBe(false);
    expect(isDay('3/15/2027')).toBe(false);
    expect(validateJob({ name: 'A', start_date: '2027-03-15', due_date: '2027-03-01' })).toEqual(['Due date is before the start date.']);
    expect(validateJob({ name: 'A', start_date: '2027-03-01', due_date: '2027-03-15', crew_notes: 'Gate 1234' })).toEqual([]);
    expect(validateJob({ name: 'A', crew_notes: 'x'.repeat(1001) })[0]).toMatch(/Notes for crew/);
  });
});

import { validateKeepDays } from '@core/validate.ts';
describe('location keep days', () => {
  it('takes whole days from 30 to 730', () => {
    expect(validateKeepDays(' 90 ')).toEqual({ ok: true, value: 90 });
    expect(validateKeepDays(730)).toEqual({ ok: true, value: 730 });
    for (const bad of ['', '29', '731', '45.5', 'abc']) expect(validateKeepDays(bad).ok).toBe(false);
  });
});

describe('welcomeText', () => {
  it('greets by first name and names the sign-in email', async () => {
    const { welcomeText } = await import('@core/index.ts');
    const t = welcomeText('  Sam Lee ', 'sam@x.test', 'RIGID Steel & Glass');
    expect(t.startsWith('Hi Sam,')).toBe(true);
    expect(t).toContain('sign in with sam@x.test');
    expect(t).toContain('TestFlight');
    expect(t).not.toMatch(/https?:/);
    expect(welcomeText('', 'a@b.test', 'X').startsWith('Hi there,')).toBe(true);
  });
});

import { moneyDay } from '@core/validate.ts';
describe('moneyDay', () => {
  it('blank is today in company time, future and bad dates are refused', () => {
    expect(moneyDay('', '2026-12-09')).toEqual({ ok: true, value: '2026-12-09' });
    expect(moneyDay('2026-12-01', '2026-12-09')).toEqual({ ok: true, value: '2026-12-01' });
    expect(moneyDay('2026-12-10', '2026-12-09').ok).toBe(false);
    expect(moneyDay('12/1', '2026-12-09').ok).toBe(false);
  });
});


describe('correction reason length', () => {
  it('refuses a reason the database would reject', () => {
    const now = new Date('2026-12-11T00:00:00Z');
    const base = { clock_in_at: '2026-12-10T14:00:00Z', clock_out_at: '2026-12-10T22:00:00Z' };
    expect(validateShiftEdit({ ...base, edit_reason: 'x'.repeat(481) }, now)).toEqual(['Keep the reason under 480 characters.']);
    expect(validateShiftEdit({ ...base, edit_reason: 'x'.repeat(480) }, now)).toEqual([]);
  });
});
