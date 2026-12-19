import { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Share, Switch, Text, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { shareCsv } from '@/lib/share';
import { weekTimesheetCsv } from '@core/exports.ts';
import { Button, Card, ErrorText, Field, Loading, Muted, StaleBanner } from '@/components/ui';
import { currentWeek, formatHours, formatLocalDate, lastCompletePeriod } from '@core/time.ts';
import { crewOrder, hoursByPerson, isPeriodLocked, lastClockIn, payrollCsv, weeklyHistory } from '@core/payroll.ts';
import { formatMoney } from '@core/costing.ts';
import { parseMoney, validateInvite, validateNameRate, welcomeText } from '@core/validate.ts';
import { useOwnerData } from '@/lib/useOwnerData';
import { supabase } from '@/lib/supabase';
import { functionError } from '@/lib/functionError';
import { colors } from '@/lib/theme';
import { isStandalone } from '@/lib/env';

// Computed when the screen opens, not when the app starts, so it never goes stale.
// 36 days covers this week plus the last 4 full weeks of history.
const sinceDays = () => new Date(Date.now() - 36 * 86_400_000).toISOString();

/** Edge function errors carry the server's message in the response body. */
export default function Crew() {
  const [since] = useState(sinceDays);
  const { data, error, loading, reload } = useOwnerData(since);
  const [invite, setInvite] = useState({ name: '', email: '', rate: '' });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [welcome, setWelcome] = useState<string | null>(null);
  // All hooks stay above the 'still loading' return below, or React crashes when the data arrives.
  const [editId, setEditId] = useState<string | null>(null);
  const [edit, setEdit] = useState({ name: '', rate: '' });

  const [which, setWhich] = useState<'this' | 'last'>('this');
  const pay = useMemo(() => {
    if (!data) return null;
    const tz = data.settings.timezone;
    const period = which === 'this' ? currentWeek(new Date(), tz) : lastCompletePeriod('weekly', new Date(), tz);
    const rows = hoursByPerson(data.shifts, data.people, period, tz, data.settings.overtime_weekly_hours);
    const label = `${formatLocalDate(period.start, tz)} to ${formatLocalDate(new Date(period.end.getTime() - 1), tz)}`;
    return { rows, label, period, map: new Map(rows.map((r) => [r.user_id, r])) };
  }, [data, which]);
  const week = pay?.map ?? new Map<string, { total: number; overtime: number; pay: number | null }>();

  function toggleLock() {
    if (!data || !pay) return;
    const locked = isPeriodLocked(pay.period, data.settings.payroll_locked_before);
    Alert.alert(locked ? 'Unlock pay weeks?' : `Approve ${pay.label}?`,
      locked ? 'Shifts in approved weeks can be changed again until you lock them.' : 'Locks this week and every week before it. Nobody can add, change or delete those finished shifts until you unlock.', [
        { text: 'Cancel', style: 'cancel' },
        { text: locked ? 'Unlock' : 'Approve and lock', onPress: async () => {
          const { error: e } = await supabase.from('settings').update({ payroll_locked_before: locked ? null : pay.period.end.toISOString() }).eq('id', true);
          if (e) setErr(friendlyError(e)); else { setMsg(locked ? 'Unlocked.' : `Approved and locked through ${pay.label.split(' to ')[1]}.`); reload(); }
        } },
      ]);
  }

  async function sharePayroll() {
    if (!data || !pay) return;
    setErr('');
    try {
      await shareCsv(`payroll-${pay.period.start.toISOString().slice(0, 10)}`, payrollCsv(pay.rows, data.people, pay.label), `Payroll ${pay.label}`);
    } catch (e) { setErr(`Could not share the file: ${friendlyError(e)}`); }
  }

  async function shareTimesheet() {
    if (!data || !pay) return;
    setErr('');
    try {
      await shareCsv(`timesheet-${pay.period.start.toISOString().slice(0, 10)}`, weekTimesheetCsv(data.shifts, data.people, data.jobs, pay.period, data.settings.timezone), `Time detail ${pay.label}`);
    } catch (e) { setErr(`Could not share the file: ${friendlyError(e)}`); }
  }

  if (!data) return error ? <ErrorText>{error}</ErrorText> : <Loading />;

  async function sendInvite() {
    setErr(''); setMsg(''); setWelcome(null);
    const rate = parseMoney(invite.rate);
    if (rate != null && Number.isNaN(rate)) { setErr('Pay rate must be a number.'); return; }
    const check = validateInvite({ full_name: invite.name, email: invite.email, hourly_rate: rate });
    if (!check.ok) { setErr(check.error); return; }
    setBusy(true);
    const { data: res, error: e } = await supabase.functions.invoke('invite-crew', { body: check.value });
    setBusy(false);
    if (e || res?.error) { setErr(res?.error ?? (await functionError(e))); return; }
    setMsg(isStandalone
      ? `Added ${check.value.full_name}. They are on this Owner copy. Open RIGID Crew and tap Alex or Jordan to try clocking in. New names stay in this app until real accounts are connected.`
      : `Added ${check.value.full_name}. Tell them to install RIGID Crew and sign in with ${check.value.email}. The app emails them a code.`);
    setWelcome(welcomeText(check.value.full_name, check.value.email, 'RIGID Steel & Glass'));
    setInvite({ name: '', email: '', rate: '' }); reload();
  }
  function startEdit(id: string) {
    const p = data?.people.find((x) => x.id === id);
    setEditId(id); setErr(''); setMsg('');
    setEdit({ name: p?.full_name ?? '', rate: p?.hourly_rate != null ? String(p.hourly_rate) : '' });
  }
  async function saveEdit() {
    if (!editId) return;
    const rate = parseMoney(edit.rate);
    if (rate != null && Number.isNaN(rate)) { setErr('Pay rate must be a number.'); return; }
    const check = validateNameRate(edit.name, rate);
    if (!check.ok) { setErr(check.error); return; }
    const { error: e } = await supabase.from('profiles').update({ full_name: check.value.full_name, hourly_rate: check.value.hourly_rate }).eq('id', editId);
    if (e) { setErr(friendlyError(e)); return; }
    setEditId(null); setMsg('Saved. New pay rate applies to shifts from now on.'); reload();
  }

  async function setActive(id: string, active: boolean) {
    setErr('');
    const open = !active ? data?.shifts.find((s) => s.user_id === id && !s.clock_out_at) : undefined;
    if (open) {
      // Someone still on the clock: close their shift now so it doesn't run on, then switch them off.
      const who = data?.people.find((p) => p.id === id)?.full_name || 'They';
      const go = await new Promise<boolean>((resolve) => Alert.alert(`${who} is clocked in`, 'Switching them off clocks them out now. You can fix the time in Shifts.', [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Clock out and switch off', style: 'destructive', onPress: () => resolve(true) },
      ]));
      if (!go) return;
      const { error: se } = await supabase.from('shifts').update({ clock_out_at: new Date().toISOString(), break_started_at: null, edit_reason: 'Clocked out when switched off by owner' }).eq('id', open.id);
      if (se) { setErr(friendlyError(se)); return; }
    }
    const { error: e } = await supabase.from('profiles').update({ active }).eq('id', id);
    if (e) setErr(friendlyError(e)); else reload();
  }

  return (
    <FlatList style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }} data={crewOrder(data.people)} keyExtractor={(p) => p.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}
      ListHeaderComponent={<>
        <StaleBanner error={error} />
        <Card>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
            {(['this', 'last'] as const).map((k) => (
              <Pressable key={k} onPress={() => setWhich(k)} accessibilityRole="tab" accessibilityState={{ selected: which === k }}
                style={{ paddingVertical: 5, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: which === k ? colors.red : colors.line, backgroundColor: which === k ? colors.red : 'transparent' }}>
                <Text style={{ color: which === k ? '#fff' : colors.ink, fontWeight: '600' }}>{k === 'this' ? 'This week' : 'Last week'}</Text>
              </Pressable>
            ))}
          </View>
          <Muted>{pay?.label} · {formatHours(pay?.rows.reduce((a, r) => a + r.total, 0) ?? 0)} h · {formatMoney(pay?.rows.reduce((a, r) => a + (r.pay ?? 0), 0) ?? 0)} est. pay</Muted>
          <Button title="Share payroll CSV" kind="secondary" onPress={sharePayroll} disabled={!pay || pay.rows.length === 0} />
          <Button title="Share time detail CSV" kind="secondary" onPress={shareTimesheet} disabled={!pay || pay.rows.length === 0} accessibilityHint="Every shift this week by person and job" />
          {which === 'last' && pay ? (
            isPeriodLocked(pay.period, data.settings.payroll_locked_before)
              ? <><Text style={{ color: colors.green, fontWeight: '700', marginTop: 8 }}>Approved and locked</Text><Button title="Unlock" kind="secondary" onPress={toggleLock} /></>
              : <Button title="Approve and lock last week" kind="secondary" onPress={toggleLock} />
          ) : null}
        </Card>
        <Card>
          <Text style={{ fontWeight: '800', fontSize: 16, marginBottom: 8 }}>Add a crew member</Text>
          <Field label="Name" value={invite.name} onChangeText={(v) => setInvite({ ...invite, name: v })} maxLength={120} />
          <Field label="Email" value={invite.email} onChangeText={(v) => setInvite({ ...invite, email: v })} autoCapitalize="none" keyboardType="email-address" />
          <Field label="Pay rate $/h (optional)" value={invite.rate} onChangeText={(v) => setInvite({ ...invite, rate: v })} keyboardType="decimal-pad" />
          <ErrorText>{err}</ErrorText>
          {msg ? <Text style={{ color: colors.green, marginBottom: 6 }}>{msg}</Text> : null}
          {welcome ? <Button title="Text them how to sign in" kind="secondary" onPress={() => Share.share({ message: welcome }).catch(() => undefined)} /> : null}
          <Button title="Add to crew" onPress={sendInvite} busy={busy} />
        </Card>
      </>}
      renderItem={({ item: p }) => {
        const w = week.get(p.id);
        const hist = data ? weeklyHistory(data.shifts, p.id, 4, new Date(), data.settings.timezone) : [];
        if (editId === p.id) return (
          <Card>
            <Field label="Name" value={edit.name} onChangeText={(v) => setEdit({ ...edit, name: v })} maxLength={120} />
            <Field label="Pay rate $/h (blank uses the default rate)" value={edit.rate} onChangeText={(v) => setEdit({ ...edit, rate: v })} keyboardType="decimal-pad" />
            <ErrorText>{err}</ErrorText>
            <Button title="Save" onPress={saveEdit} />
            <Button title="Cancel" kind="secondary" onPress={() => { setEditId(null); setErr(''); }} />
          </Card>
        );
        return (
          <Pressable onPress={() => startEdit(p.id)} accessibilityRole="button" accessibilityHint="Edit name and pay rate">
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '800', fontSize: 16 }}>{p.full_name || 'No name'}{p.role === 'owner' ? ' (owner)' : ''}</Text>
                <Muted>{p.hourly_rate != null ? `${formatMoney(p.hourly_rate)}/h` : 'No rate set'} · {which === 'this' ? 'this week' : 'last week'} {formatHours(w?.total ?? 0)} h{w && w.overtime > 0 ? ` (${formatHours(w.overtime)} OT)` : ''}{w?.pay != null ? ` · ${formatMoney(w.pay)}` : ''}</Muted>
                {p.role !== 'owner' ? <Muted>{(() => { const last = lastClockIn(data.shifts, p.id); return last ? `Last clocked in ${formatLocalDate(last, data.settings.timezone)}` : 'No shifts in the last 5 weeks'; })()}</Muted> : null}
                {hist.some((h) => h > 0) && <Muted>Last 4 weeks: {hist.map((h) => formatHours(h)).join(', ')} h</Muted>}
              </View>
              {p.role !== 'owner' && <Switch value={p.active} onValueChange={(v) => setActive(p.id, v)} accessibilityLabel={`${p.full_name} can clock in`} trackColor={{ true: colors.red }} />}
            </View>
          </Card>
          </Pressable>
        );
      }}
    />
  );
}
