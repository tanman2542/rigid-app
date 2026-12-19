import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { Button, Card, ErrorText, Field, Label, Loading, Muted } from '@/components/ui';
import { US_ZONES, parseEmails, validateCompanySettings, validateKeepDays } from '@core/validate.ts';
import { nextScheduledAt } from '@core/schedule.ts';
import { formatLocal, formatLocalDate, lastCompletePeriod } from '@core/time.ts';
import { buildReport } from '@core/report.ts';
import type { Job, Person, Settings, Shift } from '@core/types.ts';
import { allJobs, getSettings, profiles, shiftsSince } from '@/lib/data';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { functionError } from '@/lib/functionError';
import { colors } from '@/lib/theme';
import { versionLabel } from '@/lib/version';
import { isStandalone } from '@/lib/env';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
type S = { timezone: string; report_email: string | null; report_frequency: 'daily' | 'weekly'; report_weekday: number; report_hour: number; default_hourly_rate: number; overtime_weekly_hours: number; labor_burden_pct?: number; company_name: string; auto_close_hours: number; location_keep_days?: number };

export default function Reports() {
  const { signOut } = useAuth();
  const [s, setS] = useState<S | null>(null);
  const [email, setEmail] = useState('');
  const [rate, setRate] = useState('');
  const [burden, setBurden] = useState('');
  const [co, setCo] = useState({ company_name: '', overtime_weekly_hours: '', auto_close_hours: '' });
  const [keep, setKeep] = useState('90');
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState('');
  const [testing, setTesting] = useState(false);
  async function sendTest() {
    setTesting(true); setErr(''); setSaved('');
    if (isStandalone) {
      await showPreview();
      setTesting(false);
      setSaved('Email is not connected on this phone. The report is shown below. Copy or share it if you want to send it yourself.');
      return;
    }
    const { data, error } = await supabase.functions.invoke('send-report', { body: { test: true } });
    setTesting(false);
    if (error || data?.error) setErr(`Test failed: ${data?.error ?? await functionError(error)}`);
    else if (data?.skipped) setErr(`Not sent: ${data.skipped}`);
    else setSaved(`Test sent (last period, ${data?.hours ?? 0} h). Check the inbox.`);
  }
  const [preview, setPreview] = useState<string | null>(null);
  async function showPreview() {
    if (!s) return;
    setErr(''); setPreview('Building preview...');
    try {
      const now = new Date();
      const period = lastCompletePeriod(s.report_frequency, now, s.timezone);
      const since = new Date(period.start.getTime() - 86_400_000).toISOString();
      const [shifts, people, jobs, del] = await Promise.all([shiftsSince(since), profiles(), allJobs(),
        supabase.from('deleted_shifts').select('user_id, clock_in_at, reason, deleted_at').gte('deleted_at', period.start.toISOString()).lt('deleted_at', period.end.toISOString())]);
      const r = buildReport({ company: s.company_name || 'RIGID', period, settings: s as unknown as Settings, people: people as Person[], jobs: jobs as Job[],
        shifts: shifts as Shift[], photos: [], defaultRate: Number(s.default_hourly_rate) || 0, now, deletedShifts: del.data ?? [] });
      setPreview(`${r.subject}\n\n${r.text}`);
    } catch (e) { setPreview(null); setErr(friendlyError(e)); }
  }
  const [runs, setRuns] = useState<{ period_start: string; status: string; error: string | null; sent_to: string | null }[]>([]);

  useEffect(() => {
    getSettings().then((x) => { setS(x as S); setEmail(x.report_email ?? ''); setRate(String(x.default_hourly_rate)); setBurden(String(x.labor_burden_pct ?? 0)); setCo({ company_name: x.company_name, overtime_weekly_hours: String(x.overtime_weekly_hours), auto_close_hours: String(x.auto_close_hours) }); setKeep(String((x as S).location_keep_days ?? 90)); }).catch((e) => setErr(friendlyError(e)));
    supabase.from('report_runs').select('period_start, status, error, sent_to').order('created_at', { ascending: false }).limit(5).then(({ data }) => setRuns(data ?? []), () => undefined);
  }, []);
  if (!s) return err ? <ErrorText>{err}</ErrorText> : <Loading />;

  async function save(patch: Partial<S>) {
    setErr(''); setSaved('');
    const next = { ...s!, ...patch };
    const { error } = await supabase.from('settings').update(patch).eq('id', true);
    if (error) { setErr(friendlyError(error)); return; }
    setS(next); setSaved('Saved.');
  }
  async function saveCompany() {
    const v = validateCompanySettings(co);
    if (!v.ok) { setErr(v.error); return; }
    await save(v.value);
  }
  async function saveKeep() {
    const v = validateKeepDays(keep);
    if (!v.ok) { setErr(v.error); return; }
    await save({ location_keep_days: v.value });
  }
  async function saveEmail() {
    const list = parseEmails(email);
    if (email.trim() && list.length === 0) { setErr('Enter a valid email.'); return; }
    await save({ report_email: list.length ? list.join(', ') : null });
  }
  const when = s.report_frequency === 'daily'
    ? `every day at ${s.report_hour % 12 || 12} ${s.report_hour < 12 ? 'AM' : 'PM'}, covering the day before`
    : `every ${DAYS[s.report_weekday]} at ${s.report_hour % 12 || 12} ${s.report_hour < 12 ? 'AM' : 'PM'}, covering last Monday to Sunday`;

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }}>
      <Card>
        <Field label="Send the hours report to" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Noah's report email" onEndEditing={saveEmail} />
        <Label>Send time</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {[5, 6, 7, 17, 18, 20].map((h) => (
            <Pressable key={h} onPress={() => save({ report_hour: h })} accessibilityRole="radio" accessibilityState={{ selected: s.report_hour === h }}
              style={{ paddingVertical: 8, paddingHorizontal: 10, borderRadius: 16, backgroundColor: s.report_hour === h ? colors.ink : colors.bg }}>
              <Text style={{ color: s.report_hour === h ? colors.white : colors.ink }}>{h % 12 || 12} {h < 12 ? 'AM' : 'PM'}</Text>
            </Pressable>
          ))}
        </View>
        <Label>How often</Label>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
          {(['daily', 'weekly'] as const).map((f) => (
            <Pressable key={f} onPress={() => save({ report_frequency: f })} accessibilityRole="radio" accessibilityState={{ selected: s.report_frequency === f }}
              style={{ flex: 1, padding: 12, borderRadius: 10, alignItems: 'center', backgroundColor: s.report_frequency === f ? colors.red : colors.bg }}>
              <Text style={{ color: s.report_frequency === f ? colors.white : colors.ink, fontWeight: '700' }}>{f === 'daily' ? 'Daily' : 'Weekly'}</Text>
            </Pressable>
          ))}
        </View>
        {s.report_frequency === 'weekly' && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {DAYS.map((d, i) => (
              <Pressable key={d} onPress={() => save({ report_weekday: i })} accessibilityRole="radio" accessibilityState={{ selected: s.report_weekday === i }}
                style={{ paddingVertical: 8, paddingHorizontal: 10, borderRadius: 16, backgroundColor: s.report_weekday === i ? colors.ink : colors.bg }}>
                <Text style={{ color: s.report_weekday === i ? colors.white : colors.ink }}>{d}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <Muted>{isStandalone ? 'This phone is not sending email. Preview the report here, then copy or share it.' : s.report_email ? `Goes to ${s.report_email} ${when}. Next one: ${formatLocal(nextScheduledAt(s, new Date()), s.timezone)}.` : 'No email set, so no report is sent yet.'}</Muted>
        <Button title={preview ? 'Hide preview' : 'Preview the last report here'} kind="secondary" onPress={() => (preview ? setPreview(null) : showPreview())} accessibilityHint="Shows the email text on this phone without sending anything" />
        {preview ? <Card><Text selectable style={{ fontFamily: 'Menlo', fontSize: 12 }}>{preview}</Text><Muted>Photo links are left out of the preview.</Muted>
          {isStandalone ? <Button title="Share this preview" kind="secondary" onPress={() => Share.share({ message: preview, title: 'RIGID hours report' }).catch(() => undefined)} /> : null}
        </Card> : null}
        {s.report_email || isStandalone ? <Button title={testing ? (isStandalone ? 'Building preview...' : 'Sending test...') : (isStandalone ? 'Preview a test report' : 'Send a test report now')} kind="secondary" disabled={testing} onPress={sendTest} /> : null}
        <ErrorText>{err}</ErrorText>
        {saved ? <Text style={{ color: colors.green }}>{saved}</Text> : null}
      </Card>
      <Card>
        <Field label="Default pay rate $/h (used when a person has no rate)" value={rate} onChangeText={setRate} keyboardType="decimal-pad" onEndEditing={() => { const n = Number(rate); if (Number.isFinite(n) && n >= 0) save({ default_hourly_rate: n }); else setErr('Rate must be a number.'); }} />
        <Field label="Labor burden % (payroll taxes, workers' comp) added to job labor cost" value={burden} onChangeText={setBurden} keyboardType="decimal-pad" onEndEditing={() => { const n = Number(burden); if (Number.isFinite(n) && n >= 0 && n <= 100) save({ labor_burden_pct: n }); else setErr('Burden must be 0 to 100.'); }} />
        <Muted>Pay estimates stay at the plain wage. Ask your accountant for the right percent.</Muted>
      </Card>
      <Card>
        <Label>Company</Label>
        <Field label="Company name (shown in reports)" value={co.company_name} onChangeText={(t) => setCo({ ...co, company_name: t })} onEndEditing={saveCompany} maxLength={80} />
        <Field label="Overtime after this many hours a week" value={co.overtime_weekly_hours} onChangeText={(t) => setCo({ ...co, overtime_weekly_hours: t })} keyboardType="decimal-pad" onEndEditing={saveCompany} />
        <Field label="Clock out anyone still in after this many hours" value={co.auto_close_hours} onChangeText={(t) => setCo({ ...co, auto_close_hours: t })} keyboardType="decimal-pad" onEndEditing={saveCompany} />
        <Field label="Erase exact clock-in locations after (days)" value={keep} onChangeText={setKeep} keyboardType="number-pad" onEndEditing={saveKeep} />
        <Label>Time zone</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {US_ZONES.map((z) => (
            <Pressable key={z.id} onPress={() => z.id === s.timezone ? undefined : Alert.alert(`Switch to ${z.label} time?`, 'Days, pay weeks, overtime and report times will all follow the new zone from now on.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Switch', onPress: () => save({ timezone: z.id }) }])} accessibilityRole="radio" accessibilityState={{ selected: s.timezone === z.id }}
              style={{ paddingVertical: 8, paddingHorizontal: 10, borderRadius: 16, backgroundColor: s.timezone === z.id ? colors.ink : colors.bg }}>
              <Text style={{ color: s.timezone === z.id ? colors.white : colors.ink }}>{z.label}</Text>
            </Pressable>
          ))}
        </View>
        <Muted>Days, weeks and report times follow this zone. Check your state's overtime rule with your accountant.</Muted>
      </Card>
      <Card>
        <Label>Recent reports</Label>
        {runs.length === 0 ? <Muted>None sent yet.</Muted> : runs.map((r) => (
          <Text key={r.period_start} style={{ color: r.status === 'failed' ? colors.red : colors.ink }}>{formatLocalDate(r.period_start, s.timezone)}: {r.status === 'sent' ? `sent${r.sent_to ? ` to ${r.sent_to}` : ''}` : r.status}{r.error ? ` (${r.error.slice(0, 80)})` : ''}</Text>
        ))}
      </Card>
      <Button title="Sign out" kind="secondary" onPress={() => Alert.alert('Sign out?', isStandalone ? 'You can tap your name to sign back in. Data stays on this phone.' : 'You will need a new email code to sign back in.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => { signOut(); } }])} />
      <Button title="Delete my account" kind="secondary" onPress={() => Alert.alert('Delete your account?', 'Your login and name are removed. If you are the only owner, make someone else the owner first.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: async () => {
          const { error } = await supabase.functions.invoke('delete-account', { body: {} });
          if (error) Alert.alert('Could not delete', await functionError(error)); else await signOut();
        } },
      ])} />
      <Muted style={{ textAlign: 'center', marginTop: 12 }}>{versionLabel()}</Muted>
    </ScrollView>
  );
}
