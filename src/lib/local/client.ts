import { ownerClockOutPatch } from '@core/payroll.ts';
import { validateInvite } from '@core/validate.ts';
import { newId } from './ids';
import {
  applyDelete, applyInsert, applyUpdate, bytesToDataUrl, canRead, deleteShiftRpc, isOwner, LocalStore, profileById, tableRows, viewRows,
} from './store';
import { LOCAL_SESSION_KEY, type LocalDb, type LocalKv, type LocalSession, type Row } from './types';

type Filter = (r: Row) => boolean;
type AuthEvent = 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED' | 'INITIAL_SESSION';
type AuthCb = (event: AuthEvent, session: LocalSession | null) => void;

function err(message: string, code?: string) { return { data: null, error: { message, code } }; }

function pick(row: Row, cols: string): Row {
  if (!cols || cols.trim() === '*') return { ...row };
  const out: Row = {};
  for (const part of cols.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (part.includes('(')) continue;
    out[part] = row[part];
  }
  return out;
}

function nestProfiles(db: LocalDb, rows: Row[], cols: string): Row[] {
  if (!/profiles\s*\(/.test(cols)) return rows;
  return rows.map((r) => {
    const p = profileById(db, String(r.user_id ?? ''));
    return { ...r, profiles: p ? { full_name: p.full_name, active: p.active } : null };
  });
}

class Query {
  private filters: Filter[] = [];
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private payload: Row | Row[] | null = null;
  private cols = '*';
  private wantReturn = false;
  private one: 'single' | 'maybe' | null = null;
  private sort: { col: string; asc: boolean } | null = null;
  private max: number | null = null;

  constructor(private client: LocalClient, private table: string) {}

  select(cols = '*') { this.cols = cols; this.wantReturn = true; if (this.op === 'select') this.op = 'select'; return this; }
  insert(p: Row | Row[]) { this.op = 'insert'; this.payload = p; return this; }
  update(p: Row) { this.op = 'update'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this; }
  neq(c: string, v: unknown) { this.filters.push((r) => r[c] !== v); return this; }
  is(c: string, v: unknown) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gte(c: string, v: unknown) { this.filters.push((r) => r[c] != null && String(r[c]) >= String(v)); return this; }
  lt(c: string, v: unknown) { this.filters.push((r) => r[c] != null && String(r[c]) < String(v)); return this; }
  in(c: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
  or(expr: string) {
    const parts = expr.split(',').map((p) => { const [c, op, ...rest] = p.split('.'); return { c, op, v: rest.join('.') }; });
    this.filters.push((r) => parts.some(({ c, op, v }) => op === 'is' ? (v === 'null' ? (r[c] ?? null) === null : r[c] === v) : op === 'gte' ? r[c] != null && String(r[c]) >= v : op === 'lt' ? r[c] != null && String(r[c]) < v : false));
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) { this.sort = { col, asc: opts?.ascending !== false }; return this; }
  limit(n: number) { this.max = n; return this; }
  single() { this.one = 'single'; this.wantReturn = true; return this; }
  maybeSingle() { this.one = 'maybe'; this.wantReturn = true; return this; }
  then<T>(res: (v: { data: unknown; error: { message: string; code?: string } | null }) => T, rej?: (e: unknown) => T) {
    return this.run().then(res, rej);
  }

  private matched(rows: Row[]): Row[] {
    let out = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.sort) {
      const { col, asc } = this.sort;
      out = [...out].sort((a, b) => {
        const av = a[col]; const bv = b[col];
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        return (String(av) < String(bv) ? -1 : String(av) > String(bv) ? 1 : 0) * (asc ? 1 : -1);
      });
    }
    if (this.max != null) out = out.slice(0, this.max);
    return out;
  }

  private finish(rows: Row[]) {
    const shaped = nestProfiles(this.client.db(), rows.map((r) => pick(r, this.cols)), this.cols);
    if (this.one) {
      if (shaped.length === 0) return this.one === 'maybe' ? { data: null, error: null } : err('no rows');
      return { data: shaped[0], error: null };
    }
    return { data: shaped, error: null };
  }

  private async run() {
    await this.client.ready();
    const db = this.client.db();
    const uid = this.client.userId();
    try {
      if (this.op === 'insert') {
        const r = applyInsert(db, this.table, uid, this.payload ?? {});
        if (r.error) return { data: null, error: r.error };
        await this.client.persist();
        return this.wantReturn || this.one ? this.finish(r.rows) : { data: r.rows, error: null };
      }
      const source = ['crew_jobs', 'crew_shift_jobs', 'app_settings', 'job_costs'].includes(this.table)
        ? viewRows(db, this.table, uid)
        : tableRows(db, this.table).filter((row) => canRead(db, this.table, uid, row));
      const match = this.matched(source);
      if (this.op === 'update') {
        const r = applyUpdate(db, this.table, uid, match, (this.payload ?? {}) as Row);
        if (r.error) return { data: null, error: r.error };
        await this.client.persist();
        return this.wantReturn || this.one ? this.finish(r.rows) : { data: r.rows, error: null };
      }
      if (this.op === 'delete') {
        const r = applyDelete(db, this.table, uid, match);
        if (r.error) return { data: null, error: r.error };
        await this.client.persist();
        return this.wantReturn || this.one ? this.finish(r.rows) : { data: r.rows, error: null };
      }
      return this.finish(match);
    } catch (e) {
      return err(e instanceof Error ? e.message : 'Local save failed.');
    }
  }
}

export class LocalClient {
  private store: LocalStore;
  private session: LocalSession | null = null;
  private loaded = false;
  private listeners = new Set<AuthCb>();
  private boot: Promise<void> | null = null;

  constructor(private kv: LocalKv) { this.store = new LocalStore(kv); }

  db(): LocalDb { return this.store.snapshot(); }
  userId(): string | null { return this.session?.user.id ?? null; }

  async ready(): Promise<void> {
    if (this.loaded) return;
    if (!this.boot) {
      this.boot = (async () => {
        await this.store.load();
        try {
          const raw = await this.kv.getItem(LOCAL_SESSION_KEY);
          this.session = raw ? JSON.parse(raw) as LocalSession : null;
        } catch { this.session = null; }
        this.loaded = true;
      })();
    }
    await this.boot;
  }

  async persist(): Promise<void> { await this.store.save(); }

  private emit(event: AuthEvent) {
    for (const cb of this.listeners) cb(event, this.session);
  }

  private async setSession(userId: string | null) {
    await this.ready();
    if (!userId) {
      this.session = null;
      await this.kv.removeItem(LOCAL_SESSION_KEY);
      this.emit('SIGNED_OUT');
      return;
    }
    const user = this.db().users.find((u) => u.id === userId);
    const profile = profileById(this.db(), userId);
    if (!user || !profile) throw new Error('That person is not on this phone.');
    this.session = { access_token: 'local', token_type: 'bearer', user: { id: user.id, email: user.email } };
    await this.kv.setItem(LOCAL_SESSION_KEY, JSON.stringify(this.session));
    this.emit('SIGNED_IN');
  }

  from(table: string) { return new Query(this, table); }

  async rpc(fn: string, args?: Record<string, unknown>) {
    await this.ready();
    if (fn === 'delete_shift') {
      const r = deleteShiftRpc(this.db(), this.userId(), String(args?.p_id ?? ''), String(args?.p_reason ?? ''));
      if (r.error) return { data: null, error: r.error };
      await this.persist();
      return { data: null, error: null };
    }
    if (fn === 'is_owner') return { data: isOwner(this.db(), this.userId()), error: null };
    return err('unknown rpc');
  }

  storage = {
    from: (_bucket: string) => ({
      upload: async (path: string, body: ArrayBuffer | Uint8Array | string) => {
        await this.ready();
        if (!this.userId()) return err('Sign in first.');
        this.db().photo_files[path] = bytesToDataUrl(body);
        await this.persist();
        return { data: { path }, error: null };
      },
      createSignedUrls: async (paths: string[]) => {
        await this.ready();
        return { data: paths.map((path) => ({ path, signedUrl: this.db().photo_files[path] ?? null, error: this.db().photo_files[path] ? null : 'missing' })), error: null };
      },
      createSignedUrl: async (path: string) => {
        await this.ready();
        const url = this.db().photo_files[path];
        return url ? { data: { signedUrl: url }, error: null } : err('missing');
      },
      remove: async (paths: string[]) => {
        await this.ready();
        for (const p of paths) delete this.db().photo_files[p];
        await this.persist();
        return { data: paths, error: null };
      },
    }),
  };

  functions = {
    invoke: async (name: string, opts?: { body?: Record<string, unknown> }) => {
      await this.ready();
      const uid = this.userId();
      if (!uid) return { data: { error: 'Sign in first.' }, error: { message: 'Sign in first.' } };
      if (name === 'invite-crew') {
        if (!isOwner(this.db(), uid)) return { data: { error: 'Only the owner can add crew.' }, error: { message: 'Only the owner can add crew.' } };
        const check = validateInvite(opts?.body ?? null);
        if (!check.ok) return { data: { error: check.error }, error: { message: check.error } };
        if (this.db().users.some((u) => u.email === check.value.email)) {
          const msg = 'That email already has an account. If they were switched off, switch them back on in the list below.';
          return { data: { error: msg }, error: { message: msg } };
        }
        const id = newId();
        const now = new Date().toISOString();
        this.db().users.push({ id, email: check.value.email });
        this.db().profiles.push({ id, full_name: check.value.full_name, role: 'crew', hourly_rate: check.value.hourly_rate, active: true, location_consent_at: null, created_at: now });
        await this.persist();
        return { data: { ok: true, user_id: id }, error: null };
      }
      if (name === 'delete-account') {
        const me = profileById(this.db(), uid);
        if (me?.role === 'owner') {
          const owners = this.db().profiles.filter((p) => p.role === 'owner' && p.active);
          if (owners.length <= 1) {
            const msg = 'You are the only owner. Make someone else the owner first.';
            return { data: { error: msg }, error: { message: msg } };
          }
        }
        const open = this.db().shifts.find((s) => s.user_id === uid && !s.clock_out_at);
        if (open) Object.assign(open, ownerClockOutPatch(open), { edit_reason: 'Clocked out when the account was deleted' });
        if (me) { me.full_name = 'Former crew member'; me.active = false; me.location_consent_at = null; }
        this.db().users = this.db().users.filter((u) => u.id !== uid);
        await this.persist();
        await this.setSession(null);
        return { data: { ok: true }, error: null };
      }
      if (name === 'send-report') {
        return { data: { skipped: 'This phone is running without email. Preview the report on this screen, then copy or share it.' }, error: null };
      }
      return { data: { error: 'Unknown function' }, error: { message: 'Unknown function' } };
    },
  };

  auth = {
    getSession: async () => { await this.ready(); return { data: { session: this.session }, error: null }; },
    onAuthStateChange: (cb: AuthCb) => {
      this.listeners.add(cb);
      return { data: { subscription: { unsubscribe: () => { this.listeners.delete(cb); } } } };
    },
    signOut: async () => { await this.setSession(null); return { error: null }; },
    startAutoRefresh: () => undefined,
    stopAutoRefresh: () => undefined,
    signInWithOtp: async ({ email }: { email: string }) => {
      await this.ready();
      const addr = email.trim().toLowerCase();
      if (!this.db().users.some((u) => u.email === addr)) return { data: { user: null, session: null }, error: { message: 'Signups not allowed for otp' } };
      return { data: { user: null, session: null }, error: null };
    },
    verifyOtp: async ({ email, token }: { email: string; token: string; type: string }) => {
      await this.ready();
      if (!token || token.replace(/\D/g, '').length < 6) return { data: { session: null }, error: { message: 'That code did not work.' } };
      const user = this.db().users.find((u) => u.email === email.trim().toLowerCase());
      if (!user) return { data: { session: null }, error: { message: 'That email is not on this phone.' } };
      await this.setSession(user.id);
      return { data: { session: this.session }, error: null };
    },
    signInWithPassword: async ({ email }: { email: string; password: string }) => {
      await this.ready();
      const user = this.db().users.find((u) => u.email === email.trim().toLowerCase());
      if (!user) return { data: { session: null }, error: { message: 'Email or password is wrong.' } };
      await this.setSession(user.id);
      return { data: { session: this.session }, error: null };
    },
    signInLocal: async (userId: string) => {
      try { await this.setSession(userId); return { error: null }; }
      catch (e) { return { error: { message: e instanceof Error ? e.message : 'Could not sign in.' } }; }
    },
    listPeople: async () => {
      await this.ready();
      return this.db().profiles.filter((p) => p.active).map((p) => ({
        id: p.id, full_name: p.full_name, role: p.role, email: this.db().users.find((u) => u.id === p.id)?.email ?? '',
      }));
    },
    resetSampleData: async () => {
      await this.ready();
      await this.store.reset();
      await this.setSession(null);
    },
  };
}

export function createLocalClient(kv: LocalKv): LocalClient {
  return new LocalClient(kv);
}
