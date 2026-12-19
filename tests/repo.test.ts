import { describe, expect, it } from 'vitest';
import { crewDaySteps } from '@core/jobs.ts';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const walk = (d: string): string[] => readdirSync(d).flatMap((f: string) => statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]);

describe('repo hygiene', () => {
  it('migrations are numbered in order with no gaps', () => {
    const files = readdirSync(join(root, 'supabase/migrations')).filter((f: string) => f.endsWith('.sql')).sort();
    files.forEach((f: string, i: number) => expect(f.slice(0, 4)).toBe(String(i + 1).padStart(4, '0')));
  });
  it('README deploys every edge function', () => {
    const dir = join(root, 'supabase/functions');
    const fns = readdirSync(dir).filter((f: string) => !f.startsWith('_') && f !== 'types' && statSync(join(dir, f)).isDirectory());
    const deploy = readFileSync(join(root, 'README.md'), 'utf8').match(/supabase functions deploy ([^`]+)`/)?.[1].split(/\s+/) ?? [];
    expect(fns.sort()).toEqual(deploy.sort());
  });
  it('README names every scheduled job, so none is missed at go-live', () => {
    const dir = join(root, 'supabase/migrations');
    const sql = readdirSync(dir).filter((f: string) => f.endsWith('.sql')).map((f: string) => readFileSync(join(dir, f), 'utf8')).join('\n');
    const jobs = [...sql.matchAll(/cron\.schedule\('([^']+)'/g)].map((m) => m[1]);
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    expect(jobs.length).toBeGreaterThanOrEqual(3);
    for (const j of jobs) expect(readme).toContain(j);
  });
  it('every table turns on row level security', () => {
    const dir = join(root, 'supabase/migrations');
    const sql = readdirSync(dir).filter((f: string) => f.endsWith('.sql')).map((f: string) => readFileSync(join(dir, f), 'utf8')).join('\n').toLowerCase();
    const tables = [...sql.matchAll(/create table (?:if not exists )?(?:public\.)?([a-z_]+)/g)].map((m) => m[1]);
    expect(tables.length).toBeGreaterThanOrEqual(10);
    for (const t of tables) expect(sql, `${t} has no RLS`).toMatch(new RegExp(`alter table (public\\.)?${t} enable row level security`));
  });
  it('screens use the company time zone, never the phone\'s', () => {
    for (const f of walk(join(root, 'src')).filter((x) => /\.tsx?$/.test(x))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/resolvedOptions\(\)\.timeZone/);
    for (const f of walk(join(root, 'src')).filter((x) => /\.tsx?$/.test(x))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/toLocale(Time|Date)?String\((?![^)]*timeZone)/);
  });
  it('every view is closed to signed-out visitors', () => {
    const dir = join(root, 'supabase/migrations');
    const sql = readdirSync(dir).filter((f: string) => f.endsWith('.sql')).map((f: string) => readFileSync(join(dir, f), 'utf8')).join('\n').toLowerCase();
    const views = [...new Set([...sql.matchAll(/create (?:or replace )?view (?:public\.)?([a-z_]+)/g)].map((m) => m[1]))];
    expect(views.length).toBeGreaterThanOrEqual(4);
    for (const v of views) expect(sql, `${v} is open to anon`).toMatch(new RegExp(`revoke all on (public\\.)?${v} from anon`));
  });
  it('screens never call a hook after an early return (React would crash when data loads)', () => {
    const bad: string[] = [];
    for (const f of walk(join(root, 'src')).filter((x) => x.endsWith('.tsx'))) {
      let early = 0;
      readFileSync(f, 'utf8').split('\n').forEach((line: string, i: number) => {
        if (/^(export )?(default )?function /.test(line)) early = 0;
        else if (!early && /^  if \(.*\) return/.test(line)) early = i + 1;
        else if (early && /^  (const|let) .*= use[A-Z][A-Za-z]*(<.*>)?\(|^  use[A-Z][A-Za-z]*\(/.test(line)) bad.push(`${f}:${i + 1} (return at ${early})`);
      });
    }
    expect(bad).toEqual([]);
  });
  it('no console logging in the apps or server code (keeps locations and emails out of logs)', () => {
    const files = [...walk(join(root, 'src')), ...walk(join(root, 'supabase/functions'))].filter((x) => /\.tsx?$/.test(x));
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/console\.(log|info|debug|warn|error)\(/);
  });
  it('no secrets or a real report address are committed', () => {
    const env = readFileSync(join(root, '.env.example'), 'utf8');
    expect(env).not.toMatch(/eyJ[a-zA-Z0-9_-]{20,}/); // no real JWT keys
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toMatch(/^\.env$/m);
  });
  it('eas.json builds both apps with the right variant', () => {
    const eas = JSON.parse(readFileSync(join(root, 'eas.json'), 'utf8')) as { build: Record<string, { env?: { APP_VARIANT?: string }; developmentClient?: boolean }> };
    for (const v of ['crew', 'owner']) {
      expect(eas.build[v]?.env?.APP_VARIANT).toBe(v);
      expect(eas.build[`${v}-dev`]?.env?.APP_VARIANT).toBe(v);
      expect(eas.build[`${v}-dev`]?.developmentClient).toBe(true);
    }
  });
  it('development builds include the dev client, or the phone build cannot load', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(pkg.dependencies['expo-dev-client']).toBeTruthy();
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    expect(readme).toContain('EAS environment variables');
    expect(readme).toContain('expo-dev-client');
  });
  it('iOS config does not ask for the microphone or remote push', () => {
    const cfg = readFileSync(join(root, 'app.config.ts'), 'utf8');
    expect(cfg).toContain('microphonePermission: false');
    expect(cfg).toContain('enableRemoteNotifications: false');
    expect(cfg).not.toContain('NSMicrophoneUsageDescription');
  });
  it('HOW-TO.md matches the crew day steps and names TestFlight, with no install link', () => {
    const guide = readFileSync(join(root, 'HOW-TO.md'), 'utf8');
    for (const line of crewDaySteps()) expect(guide).toContain(line);
    expect(guide).toContain('TestFlight');
    expect(guide).toContain('RIGID Owner');
    expect(guide).toContain('RIGID Crew');
    expect(guide).not.toMatch(/https?:\/\//);
  });
  it('web builds stay two separate Crew and Owner folders', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(pkg.scripts['build:web:crew']).toContain('build-web.mjs crew');
    expect(pkg.scripts['build:web:owner']).toContain('build-web.mjs owner');
    const script = readFileSync(join(root, 'scripts/build-web.mjs'), 'utf8');
    expect(script).toContain("dist-crew");
    expect(script).toContain("dist-owner");
    expect(readFileSync(join(root, 'public/_redirects'), 'utf8')).toMatch(/\/index\.html\s+200/);
    const env = readFileSync(join(root, 'src/lib/env.ts'), 'utf8');
    expect(env).not.toMatch(/setAppVariant|localStorage/);
    const loc = readFileSync(join(root, 'src/lib/location.ts'), 'utf8');
    expect(loc).toContain('locationOptionalOnWeb');
    expect(loc).not.toMatch(/navigator\.geolocation/);
    expect(loc).toMatch(/if \(locationOptionalOnWeb\(\)\) return null/);
  });
  it('app version matches package.json', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
    const cfg = readFileSync(join(root, 'app.config.ts'), 'utf8');
    expect(cfg).toContain(`version: '${pkg.version}'`);
    expect(readFileSync(join(root, 'src/lib/version.ts'), 'utf8')).toContain(`APP_VERSION = '${pkg.version}'`);
  });
  it('every tappable area tells VoiceOver what it is', () => {
    for (const f of walk(join(root, 'src')).filter((x) => x.endsWith('.tsx'))) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/<Pressable\b[^<]*/g)) expect(/accessibilityRole|deleteAction\(/.test(m[0]), `${f}: ${m[0].slice(0, 80)}`).toBe(true);
    }
  });
  it('server-only database functions are locked away from the app', () => {
    const dir = join(root, 'supabase/migrations');
    const sql = readdirSync(dir).filter((f: string) => f.endsWith('.sql')).map((f: string) => readFileSync(join(dir, f), 'utf8')).join('\n');
    // Safe for anyone signed in: rule helpers the row checks need, and the company date.
    const appCallable = new Set(['is_owner', 'job_is_active', 'is_active_crew', 'company_today']);
    const defs = [...sql.matchAll(/create or replace function public\.(\w+)\([^)]*\) returns (\w+)([^$]*)\$\$/g)]
      .filter((m) => m[2] !== 'trigger' && /security definer/.test(m[3]) && !appCallable.has(m[1])).map((m) => m[1]);
    expect(defs.length).toBeGreaterThan(0);
    for (const f of new Set(defs)) expect(sql, f).toMatch(new RegExp(`revoke all on function public\\.${f}\\(\\) from public, anon, authenticated`));
  });
});

describe('edge function errors', () => {
  it('every app call to an edge function shows the server\'s own reason on failure', () => {
    for (const f of walk(join(root, 'src')).filter((x) => /\.tsx?$/.test(x))) {
      const src = readFileSync(f, 'utf8');
      if (src.includes('functions.invoke(')) expect(src, f).toContain('functionError(');
    }
  });
});
