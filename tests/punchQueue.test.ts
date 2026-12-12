import { describe, expect, it } from 'vitest';
import { enqueue, flush, isNetworkError, pendingOpen, uuid, type Punch, type QueueStore, type Sender } from '@/lib/punchQueue';

const mem = (): QueueStore & { q: Punch[] } => { const s = { q: [] as Punch[], get: async () => [...s.q], set: async (p: Punch[]) => { s.q = p; } }; return s; };
const pin = (id: string, at = '2026-12-10T15:00:00Z'): Punch => ({ kind: 'in', shift_id: id, user_id: 'u', job_id: 'j', at, loc: null, on_site: null });
const pout = (id: string, at = '2026-12-10T23:00:00Z'): Punch => ({ kind: 'out', shift_id: id, at, note: 'done', loc: null, on_site: null });

function sender(fail: (call: number) => { message: string; code?: string } | null = () => null) {
  const calls: { op: string; row: Record<string, unknown> }[] = [];
  const s: Sender = {
    insertShift: async (row) => { calls.push({ op: 'insert', row }); return { error: fail(calls.length) }; },
    closeShift: async (_id, row) => { calls.push({ op: 'close', row }); return { error: fail(calls.length) }; },
  };
  return { s, calls };
}

describe('punch queue', () => {
  it('uuid looks like v4', () => {
    expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuid()).not.toBe(uuid());
  });
  it('detects network errors', () => {
    expect(isNetworkError({ message: 'TypeError: Network request failed' })).toBe(true);
    expect(isNetworkError({ message: 'Load failed' })).toBe(true);
    expect(isNetworkError({ message: 'new row violates row-level security policy' })).toBe(false);
  });
  it('pendingOpen tracks the queued open shift', async () => {
    const st = mem();
    await enqueue(st, pin('a'));
    expect(pendingOpen(st.q)?.shift_id).toBe('a');
    await enqueue(st, pout('a'));
    expect(pendingOpen(st.q)).toBeNull();
  });
  it('sends an in+out pair as one closed shift', async () => {
    const st = mem(); await enqueue(st, pin('a')); await enqueue(st, pout('a'));
    const { s, calls } = sender();
    const r = await flush(st, s);
    expect(r).toMatchObject({ sent: 2, left: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0].row).toMatchObject({ id: 'a', offline_in: true, offline_out: true, clock_out_at: '2026-12-10T23:00:00Z', note: 'done' });
  });
  it('keeps everything after a network error, in order', async () => {
    const st = mem(); await enqueue(st, pin('a')); await enqueue(st, pout('b'));
    const { s } = sender(() => ({ message: 'Network request failed' }));
    const r = await flush(st, s);
    expect(r).toMatchObject({ sent: 0, left: 2 });
    expect(st.q.map((p) => p.kind)).toEqual(['in', 'out']);
  });
  it('a clock-in already saved counts as sent; refused punches are dropped and reported', async () => {
    const st = mem(); await enqueue(st, pin('a')); await enqueue(st, pout('x'));
    const { s } = sender((n) => (n === 1 ? { message: 'duplicate key', code: '23505' } : { message: 'This shift is closed' }));
    const r = await flush(st, s);
    expect(r.sent).toBe(1);
    expect(r.dropped).toHaveLength(1);
    expect(st.q).toHaveLength(0);
  });
  it('a lone clock-out closes the server shift', async () => {
    const st = mem(); await enqueue(st, pout('srv1'));
    const { s, calls } = sender();
    await flush(st, s);
    expect(calls[0]).toMatchObject({ op: 'close', row: { offline_out: true } });
  });
  it('a pair whose clock-in already went still sends the clock-out', async () => {
    const st = mem(); await enqueue(st, pin('a')); await enqueue(st, pout('a'));
    const { s, calls } = sender((n) => (n === 1 ? { message: 'duplicate key value violates unique constraint "shifts_pkey"', code: '23505' } : null));
    const r = await flush(st, s);
    expect(calls.map((c) => c.op)).toEqual(['insert', 'close']);
    expect(r).toMatchObject({ sent: 2, left: 0, dropped: [] });
  });
  it('keeps the clock-out if signal drops right after the duplicate', async () => {
    const st = mem(); await enqueue(st, pin('a')); await enqueue(st, pout('a'));
    const { s } = sender((n) => (n === 1 ? { message: 'shifts_pkey', code: '23505' } : { message: 'Network request failed' }));
    const r = await flush(st, s);
    expect(r).toMatchObject({ sent: 1, left: 1 });
    expect(st.q[0]).toMatchObject({ kind: 'out', shift_id: 'a' });
  });
  it('a clock-in that clashes with another open shift is reported, not hidden', async () => {
    const st = mem(); await enqueue(st, pin('b'));
    const { s } = sender(() => ({ message: 'duplicate key value violates unique constraint "shifts_one_open_per_user"', code: '23505' }));
    const r = await flush(st, s);
    expect(r.sent).toBe(0);
    expect(r.dropped[0].reason).toMatch(/one_open/);
  });
  it('a refused in-and-out pair reports both times, not just the clock-in', async () => {
    const st = mem(); await enqueue(st, pin('b')); await enqueue(st, pout('b'));
    const { s } = sender(() => ({ message: 'duplicate key value violates unique constraint "shifts_one_open_per_user"', code: '23505' }));
    const r = await flush(st, s);
    expect(r.sent).toBe(0);
    expect(r.dropped.map((d) => d.punch.kind)).toEqual(['in', 'out']);
    expect(st.q).toHaveLength(0);
  });
});

describe('punch queue: clock-out the server already has', () => {
  const closed = { message: 'This shift is closed. Ask the owner to correct it.' };
  it('a repeat of our own offline clock-out counts as sent, not a problem', async () => {
    const st = mem(); await enqueue(st, pout('a'));
    const s: Sender = { insertShift: async () => ({}), closeShift: async () => ({ error: closed }), shiftState: async () => ({ clock_out_at: '2026-12-10T23:00:00Z', offline_out: true, edit_reason: null }) };
    expect(await flush(st, s)).toMatchObject({ sent: 1, left: 0, dropped: [] });
  });
  it('a clock-out after auto-close is reported with the reason', async () => {
    const st = mem(); await enqueue(st, pout('a'));
    const s: Sender = { insertShift: async () => ({}), closeShift: async () => ({ error: closed }), shiftState: async () => ({ clock_out_at: '2026-12-11T05:00:00Z', offline_out: false, edit_reason: 'Auto-closed after 14 h' }) };
    const r = await flush(st, s);
    expect(r.sent).toBe(0);
    expect(r.dropped[0].reason).toBe('the shift was already closed (Auto-closed after 14 h) before your clock-out arrived');
  });
  it('a lookup with no signal keeps the clock-out queued', async () => {
    const st = mem(); await enqueue(st, pout('a'));
    const s: Sender = { insertShift: async () => ({}), closeShift: async () => ({ error: closed }), shiftState: async () => { throw new Error('Network request failed'); } };
    const r = await flush(st, s);
    expect(r).toMatchObject({ sent: 0, left: 1, dropped: [] });
    expect(await st.get()).toHaveLength(1);
  });
});

import { droppedLines } from '@/lib/punchQueue';
describe('droppedLines', () => {
  it('says which punch, its local time and why', () => {
    expect(droppedLines([{ punch: pout('a', '2026-12-10T23:00:00Z'), reason: 'the shift was already closed' }], 'America/Denver'))
      .toEqual(['Clock-out at Thu, Dec 10, 4:00 PM was not saved: the shift was already closed.']);
  });
});

