import { describe, expect, it } from 'vitest';
import { friendlyError } from '@core/index.ts';

describe('friendly errors', () => {
  it('maps network and session problems', () => {
    expect(friendlyError(new Error('TypeError: Network request failed'))).toMatch(/No signal/);
    expect(friendlyError({ message: 'JWT expired' })).toBe('You were signed out. Sign in again.');
  });
  it('names length limits', () => {
    expect(friendlyError({ code: '23514', message: 'new row for relation "jobs" violates check constraint "jobs_name_len"' })).toBe('Job name is too long (120 characters at most).');
  });
  it('maps database codes', () => {
    expect(friendlyError({ code: '23P01', message: 'conflicting key value violates exclusion constraint "shifts_no_overlap"' })).toMatch(/overlaps another shift/);
    expect(friendlyError({ code: '42501', message: 'new row violates row-level security policy for table "jobs"' })).toMatch(/don't have access/);
    expect(friendlyError({ code: '23505', message: 'duplicate key value' })).toBe('That already exists.');
    expect(friendlyError({ code: '23514', message: 'violates check constraint "jobs_contract_value_check"' })).toMatch(/out of range/);
  });
  it('passes our own plain messages through', () => {
    expect(friendlyError({ code: 'P0001', message: 'Make someone else the owner first. The company needs at least one active owner.' })).toMatch(/^Make someone else/);
    expect(friendlyError(null)).toBe('Something went wrong. Try again.');
    expect(friendlyError('plain text')).toBe('plain text');
  });
});

describe('database rule messages reach people as written', () => {
  it('passes the pay-week lock, closed-shift and owner messages through', () => {
    for (const message of [
      'That pay week is locked (approved). Unlock it in the owner app to change it.',
      'This shift is closed. Ask the owner to correct it.',
      'Make someone else the owner first. The company needs at least one active owner.',
      'You can only lock weeks that have ended.',
    ]) expect(friendlyError({ code: 'P0001', message })).toBe(message);
  });
});

describe('friendlyError rate limits', () => {
  it('turns sign-in rate limits into plain words', () => {
    expect(friendlyError({ message: 'email rate limit exceeded', status: 429 })).toBe('Too many tries in a row. Wait a minute, then try again.');
    expect(friendlyError({ message: 'For security purposes, you can only request this after 37 seconds.' })).toBe('Too many tries in a row. Wait a minute, then try again.');
  });
});

