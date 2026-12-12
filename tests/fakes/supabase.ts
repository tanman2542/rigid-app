// In-memory stand-in for @supabase/supabase-js, enough for the edge function tests.
type Row = Record<string, any>;
export const fake = {
  tables: {} as Record<string, Row[]>,
  isOwner: true,
  signedUrls: true,
  createdUsers: [] as Row[],
  deletedUsers: [] as { id: string; soft: boolean }[],
  currentUser: 'u1' as string | null,
  failUpdates: false,
  unique: { report_runs: ['period_start', 'period_end'] } as Record<string, string[]>,
  reset(tables: Record<string, Row[]> = {}) {
    this.tables = structuredClone(tables); this.isOwner = true; this.signedUrls = true; this.createdUsers = []; this.deletedUsers = []; this.currentUser = 'u1'; this.failUpdates = false;
  },
};

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'insert' | 'update' = 'select';
  private payload: Row | Row[] | null = null;
  private one: 'single' | 'maybe' | null = null;
  constructor(private table: string) {}
  select() { return this; }
  insert(p: Row | Row[]) { this.op = 'insert'; this.payload = p; return this; }
  update(p: Row) { this.op = 'update'; this.payload = p; return this; }
  eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
  lt(c: string, v: any) { this.filters.push((r) => r[c] < v); return this; }
  gte(c: string, v: any) { this.filters.push((r) => r[c] >= v); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  in(c: string, vs: any[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
  or(expr: string) {
    const parts = expr.split(',').map((p) => { const [c, op, ...rest] = p.split('.'); return { c, op, v: rest.join('.') }; });
    this.filters.push((r) => parts.some(({ c, op, v }) => op === 'is' ? (r[c] ?? null) === null : op === 'gte' ? r[c] != null && r[c] >= v : op === 'lt' ? r[c] < v : false));
    return this;
  }
  order() { return this; }
  limit() { return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  then(res: (v: any) => any, rej?: (e: any) => any) { return Promise.resolve(this.run()).then(res, rej); }
  private run() {
    const t = (fake.tables[this.table] ??= []);
    if (this.op === 'update' && fake.failUpdates) return { data: null, error: { message: 'update failed' } };
    let rows: Row[];
    if (this.op === 'insert') {
      const items = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map((x) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...x }));
      const keys = fake.unique[this.table];
      for (const it of items) if (keys && t.some((r) => keys.every((k) => r[k] === it[k]))) return { data: null, error: { message: 'duplicate key', code: '23505' } };
      t.push(...items); rows = items;
    } else {
      rows = t.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === 'update') rows.forEach((r) => Object.assign(r, this.payload));
    }
    if (this.one) {
      if (rows.length === 0) return this.one === 'maybe' ? { data: null, error: null } : { data: null, error: { message: 'no rows' } };
      return { data: rows[0], error: null };
    }
    return { data: rows, error: null };
  }
}

export function createClient(_url: string, _key: string, _opts?: unknown) {
  return {
    from: (t: string) => new Query(t),
    rpc: async (fn: string) => fn === 'is_owner' ? { data: fake.isOwner, error: null } : { data: null, error: { message: 'unknown rpc' } },
    storage: {
      from: (_b: string) => ({
        createSignedUrl: async (p: string) => fake.signedUrls ? { data: { signedUrl: `https://files.test/${p}?sig=1` }, error: null } : { data: null, error: { message: 'no' } },
        createSignedUrls: async (ps: string[]) => ({ data: ps.map((p) => ({ path: p, signedUrl: fake.signedUrls ? `https://files.test/${p}?sig=1` : null, error: null })), error: null }),
      }),
    },
    auth: {
      getUser: async () => fake.currentUser ? { data: { user: { id: fake.currentUser } }, error: null } : { data: { user: null }, error: { message: 'no session' } },
      admin: {
        deleteUser: async (id: string, soft = false) => { fake.deletedUsers.push({ id, soft }); return { data: {}, error: null }; },
        createUser: async (u: Row) => {
          if (fake.createdUsers.some((x) => x.email === u.email)) return { data: null, error: { message: 'User already registered' } };
          const user = { id: crypto.randomUUID(), ...u };
          fake.createdUsers.push(user);
          (fake.tables.profiles ??= []).push({ id: user.id, full_name: '', role: 'crew', hourly_rate: null, active: true });
          return { data: { user }, error: null };
        },
      },
    },
  };
}
