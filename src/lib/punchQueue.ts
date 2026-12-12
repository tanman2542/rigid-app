// Offline punch queue. Pure logic with injected storage and sender, so it's unit tested.
export interface Loc { lat: number; lng: number; accuracy_m: number | null }
export type Punch =
  | { kind: 'in'; shift_id: string; user_id: string; job_id: string; at: string; loc: Loc | null; on_site: boolean | null }
  | { kind: 'out'; shift_id: string; at: string; note: string | null; loc: Loc | null; on_site: boolean | null };

export interface QueueStore { get(): Promise<Punch[]>; set(p: Punch[]): Promise<void> }
export interface SendResult { error?: { message: string; code?: string } | null }
export interface Sender {
  insertShift(row: Record<string, unknown>): Promise<SendResult>;
  closeShift(id: string, row: Record<string, unknown>): Promise<SendResult>;
  /** Optional: how the server has the shift now, to tell a lost answer from a real refusal. */
  shiftState?(id: string): Promise<{ clock_out_at: string | null; offline_out?: boolean | null; edit_reason?: string | null } | null>;
}

export function isNetworkError(e: { message?: string } | null | undefined): boolean {
  const m = (e?.message ?? '').toLowerCase();
  return /network request failed|failed to fetch|fetch failed|network error|load failed|timed? ?out|offline|internet connection/.test(m);
}

/** RFC 4122 v4 id, so an offline shift has its id before the server sees it. */
export function uuid(): string {
  const b = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export async function enqueue(store: QueueStore, p: Punch): Promise<void> {
  const q = await store.get();
  q.push(p);
  await store.set(q);
}

/** The open shift as the phone sees it: a queued clock-in with no queued clock-out. */
export function pendingOpen(q: Punch[]): Extract<Punch, { kind: 'in' }> | null {
  const outs = new Set(q.filter((p) => p.kind === 'out').map((p) => p.shift_id));
  const ins = q.filter((p): p is Extract<Punch, { kind: 'in' }> => p.kind === 'in' && !outs.has(p.shift_id));
  return ins[ins.length - 1] ?? null;
}

const inRow = (p: Extract<Punch, { kind: 'in' }>) => ({
  id: p.shift_id, user_id: p.user_id, job_id: p.job_id, clock_in_at: p.at, offline_in: true,
  in_lat: p.loc?.lat ?? null, in_lng: p.loc?.lng ?? null, in_accuracy_m: p.loc?.accuracy_m ?? null, in_on_site: p.on_site,
});
const outRow = (p: Extract<Punch, { kind: 'out' }>) => ({
  clock_out_at: p.at, offline_out: true, note: p.note,
  out_lat: p.loc?.lat ?? null, out_lng: p.loc?.lng ?? null, out_accuracy_m: p.loc?.accuracy_m ?? null, out_on_site: p.on_site,
});

export interface FlushResult { sent: number; left: number; dropped: { punch: Punch; reason: string }[] }

/**
 * Sends queued punches in order. Stops at the first network error and keeps the rest.
 * A queued in+out pair for the same shift goes as one closed shift.
 * Punches the server refuses for good (not a network problem) are dropped and reported.
 */
export async function flush(store: QueueStore, sender: Sender): Promise<FlushResult> {
  const q = await store.get();
  const res: FlushResult = { sent: 0, left: 0, dropped: [] };
  let i = 0;
  for (; i < q.length; i++) {
    const p = q[i];
    let r: SendResult;
    let consumed = 1;
    if (p.kind === 'in') {
      const outIdx = q.findIndex((x, j) => j > i && x.kind === 'out' && x.shift_id === p.shift_id);
      if (outIdx === i + 1) {
        r = await sender.insertShift({ ...inRow(p), ...outRow(q[outIdx] as Extract<Punch, { kind: 'out' }>) });
        consumed = 2;
      } else {
        r = await sender.insertShift(inRow(p));
      }
    } else {
      r = await sender.closeShift(p.shift_id, outRow(p));
    }
    if (r.error) {
      if (isNetworkError(r.error)) break;
      // Same shift id already on the server: an earlier send got through but its answer was lost.
      // (A clash with another open shift, shifts_one_open_per_user, is a real refusal.)
      if (r.error.code === '23505' && p.kind === 'in' && !/one_open/.test(r.error.message)) {
        if (consumed === 2) {
          // The clock-in was saved before; the clock-out still needs to go.
          const out = q[i + 1] as Extract<Punch, { kind: 'out' }>;
          const r2 = await sender.closeShift(out.shift_id, outRow(out));
          if (r2.error && isNetworkError(r2.error)) { res.sent += 1; i += 1; break; }
          if (r2.error) { res.sent += 1; res.dropped.push({ punch: out, reason: r2.error.message }); i += 1; continue; }
        }
        res.sent += consumed; i += consumed - 1; continue;
      }
      if (p.kind === 'out' && sender.shiftState) {
        // The shift is already closed. If it was closed by this same offline clock-out (answer lost), it's sent.
        // A failed lookup (no signal) must keep the punch. Treating it as "not found" used to drop the clock-out.
        let st: { clock_out_at: string | null; offline_out?: boolean | null; edit_reason?: string | null } | null;
        try {
          st = await sender.shiftState(p.shift_id);
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          if (isNetworkError({ message })) break;
          st = null;
        }
        if (st?.clock_out_at && st.offline_out && !st.edit_reason) { res.sent += 1; continue; }
        if (st?.clock_out_at) { res.dropped.push({ punch: p, reason: `the shift was already closed${st.edit_reason ? ` (${st.edit_reason})` : ''} before your clock-out arrived` }); continue; }
      }
      res.dropped.push({ punch: p, reason: r.error.message });
      // A paired clock-out was part of the same refused save. Don't skip its time.
      if (consumed === 2) res.dropped.push({ punch: q[i + 1], reason: r.error.message });
      i += consumed - 1;
      continue;
    }
    res.sent += consumed;
    i += consumed - 1;
  }
  const rest = q.slice(i);
  res.left = rest.length;
  await store.set(rest);
  return res;
}

/** One plain line per refused punch, with its phone time, kept until the crew member says they told Noah. */
export function droppedLines(dropped: FlushResult['dropped'], timeZone: string): string[] {
  const when = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
  return dropped.map(({ punch, reason }) => `${punch.kind === 'in' ? 'Clock-in' : 'Clock-out'} at ${when(punch.at)} was not saved: ${reason}.`);
}

