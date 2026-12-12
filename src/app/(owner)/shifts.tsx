import { useMemo, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { isShiftLocked, reviewReasons } from '@core/payroll.ts';
import { Button, Card, ErrorText, Field, Loading, Muted, StaleBanner } from '@/components/ui';
import { formatHours, formatLocal, parseLocalInput, shiftHours, toLocalInput } from '@core/time.ts';
import { validateShiftEdit } from '@core/validate.ts';
import { distanceFeet, formatDistance, mapsUrl } from '@core/geo.ts';
import { useOwnerData } from '@/lib/useOwnerData';
import type { ShiftRow } from '@/lib/data';
import { AddShift } from '@/components/AddShift';
import { ShiftHistory } from '@/components/ShiftHistory';
import { supabase } from '@/lib/supabase';
import { DeletedShifts } from '@/components/DeletedShifts';
import { colors } from '@/lib/theme';

// Computed when the screen opens, not when the app starts, so it never goes stale.
const sinceDays = () => new Date(Date.now() - 31 * 86_400_000).toISOString();

/** Owner reviews and corrects shifts. Flags off-site, auto-closed and long shifts. */
export default function Shifts() {
  const [since] = useState(sinceDays);
  const { data, error, loading, reload } = useOwnerData(since);
  const [editing, setEditing] = useState<ShiftRow | null>(null);
  const [form, setForm] = useState({ in: '', out: '', brk: '0', reason: '' });
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<'all' | 'flagged'>('flagged');
  const [who, setWho] = useState<string | null>(null);
  const [onJob, setOnJob] = useState<string | null>(null);

  const rows = useMemo(() => {
    if (!data) return [];
    const now = new Date();
    return data.shifts.filter((s) => (filter === 'all' || reviewReasons(s, now).length > 0) && (!who || s.user_id === who) && (!onJob || s.job_id === onJob));
  }, [data, filter, who, onJob]);
  const workedJobs = useMemo(() => data ? data.jobs.filter((j) => data.shifts.some((s) => s.job_id === j.id)) : [], [data]);
  const workers = useMemo(() => data ? data.people.filter((p) => data.shifts.some((s) => s.user_id === p.id)) : [], [data]);

  if (!data) return error ? <ErrorText>{error}</ErrorText> : <Loading />;
  const tz = data.settings.timezone;
  const name = (uid: string) => data.people.find((p) => p.id === uid)?.full_name ?? 'Someone';
  const job = (id: string) => data.jobs.find((j) => j.id === id)?.name ?? 'Job';

  function startEdit(s: ShiftRow) {
    if (isShiftLocked(s, data?.settings.payroll_locked_before)) { setErr('That pay week is approved and locked. Unlock it on the Crew screen to correct this shift.'); return; }
    setEditing(s); setErr('');
    setForm({ in: toLocalInput(s.clock_in_at, tz), out: s.clock_out_at ? toLocalInput(s.clock_out_at, tz) : '', brk: String(s.break_minutes ?? 0), reason: '' });
  }
  function deleteShift() {
    if (!editing) return;
    if (!form.reason.trim()) { setErr('Type a reason first, like Test punch or Duplicate.'); return; }
    const target = editing;
    Alert.alert('Delete this shift?', `${name(target.user_id)} at ${job(target.job_id)}. A copy is kept with your reason.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        const { error: e } = await supabase.rpc('delete_shift', { p_id: target.id, p_reason: form.reason.trim() });
        if (e) setErr(friendlyError(e)); else { setEditing(null); reload(); }
      } },
    ]);
  }

  async function saveEdit() {
    if (!editing) return;
    const inIso = parseLocalInput(form.in, tz);
    const outIso = form.out.trim() ? parseLocalInput(form.out, tz) : null;
    if (!inIso || (form.out.trim() && !outIso)) { setErr('Use a time like 2026-12-09 7:05 AM.'); return; }
    const edit = { clock_in_at: inIso, clock_out_at: outIso, break_minutes: Number(form.brk) || 0, edit_reason: form.reason.trim() };
    const errs = validateShiftEdit(edit);
    if (errs.length) { setErr(errs.join(' ')); return; }
    const { error: e } = await supabase.from('shifts').update(edit).eq('id', editing.id);
    if (e) { setErr(friendlyError(e)); return; }
    setEditing(null); reload();
  }

  return (
    <FlatList style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }} data={rows} keyExtractor={(s) => s.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}
      ListFooterComponent={<DeletedShifts tz={tz} name={name} job={job} />}
      ListHeaderComponent={<>
        <StaleBanner error={error} />
        <AddShift people={data.people} jobs={data.jobs} tz={tz} onDone={reload} />
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
          {(['flagged', 'all'] as const).map((f) => (
            <Pressable key={f} onPress={() => setFilter(f)} accessibilityRole="tab" accessibilityState={{ selected: filter === f }}
              style={{ padding: 10, borderRadius: 20, backgroundColor: filter === f ? colors.ink : colors.white }}>
              <Text style={{ color: filter === f ? colors.white : colors.ink, fontWeight: '600' }}>{f === 'flagged' ? 'Needs a look' : 'All (31 days)'}</Text>
            </Pressable>
          ))}
        </View>
        {workers.length > 1 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            {[{ id: null as string | null, full_name: 'Everyone' }, ...workers].map((p) => (
              <Pressable key={p.id ?? 'all'} onPress={() => setWho(p.id)} accessibilityRole="tab" accessibilityState={{ selected: who === p.id }}
                style={{ paddingVertical: 5, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: who === p.id ? colors.red : colors.line, backgroundColor: who === p.id ? colors.red : 'transparent' }}>
                <Text style={{ color: who === p.id ? '#fff' : colors.ink, fontWeight: '600' }}>{p.full_name ?? 'Someone'}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {workedJobs.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }} contentContainerStyle={{ gap: 8 }}>
            {[{ id: null as string | null, name: 'All jobs' }, ...workedJobs].map((j) => (
              <Pressable key={j.id ?? 'all'} onPress={() => setOnJob(j.id)} accessibilityRole="tab" accessibilityState={{ selected: onJob === j.id }}
                style={{ paddingVertical: 5, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: onJob === j.id ? colors.ink : colors.line, backgroundColor: onJob === j.id ? colors.ink : 'transparent' }}>
                <Text style={{ color: onJob === j.id ? '#fff' : colors.ink, fontWeight: '600' }}>{j.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <Muted style={{ marginBottom: 6 }}>{rows.length} shift{rows.length === 1 ? '' : 's'} · {formatHours(rows.reduce((acc, r) => acc + shiftHours(r), 0))} h{who || onJob || filter !== 'all' ? ' (filtered)' : ''}</Muted>
        {!editing ? <ErrorText>{err}</ErrorText> : null}
      </>}
      ListEmptyComponent={<Muted>{filter === 'flagged' ? 'Nothing needs a look.' : 'No shifts.'}</Muted>}
      renderItem={({ item: s }) => editing?.id === s.id ? (
        <Card>
          <Text style={{ fontWeight: '800' }}>{name(s.user_id)} at {job(s.job_id)}</Text>
          <Field label="Clock in (like 2026-12-09 7:05 AM)" value={form.in} onChangeText={(v) => setForm({ ...form, in: v })} autoCapitalize="none" />
          <Field label="Clock out (blank if still on)" value={form.out} onChangeText={(v) => setForm({ ...form, out: v })} autoCapitalize="none" />
          <Field label="Break minutes" value={form.brk} onChangeText={(v) => setForm({ ...form, brk: v })} keyboardType="number-pad" />
          <Field label="Reason for change" value={form.reason} onChangeText={(v) => setForm({ ...form, reason: v })} placeholder="Forgot to clock out" maxLength={480} />
          <ErrorText>{err}</ErrorText>
          <Button title="Save correction" onPress={saveEdit} />
          <Button title="Cancel" kind="secondary" onPress={() => setEditing(null)} />
          <Button title="Delete this shift" kind="danger" onPress={deleteShift} accessibilityHint="For test punches or duplicates. Needs a reason." />
        </Card>
      ) : (
        <Pressable onPress={() => startEdit(s)} accessibilityRole="button" accessibilityHint="Opens the correction form">
          <Card>
            <Text style={{ fontWeight: '700' }}>{name(s.user_id)} · {job(s.job_id)} · {formatHours(shiftHours(s))} h{(s.break_minutes ?? 0) > 0 ? ` (${s.break_minutes} min break)` : ''}{s.break_started_at ? ' · on break now' : ''}</Text>
            <Muted>{formatLocal(s.clock_in_at, tz)} to {s.clock_out_at ? formatLocal(s.clock_out_at, tz) : 'still on'}</Muted>
            {(s.in_on_site === false || s.out_on_site === false) && <Text style={{ color: colors.red }}>Away from the job site at {s.in_on_site === false ? 'clock in' : ''}{s.in_on_site === false && s.out_on_site === false ? ' and ' : ''}{s.out_on_site === false ? 'clock out' : ''}</Text>}
            {(s.offline_in || s.offline_out) && <Text style={{ color: colors.amber }}>Saved on the phone without signal ({s.offline_in && s.offline_out ? 'in and out' : s.offline_in ? 'clock in' : 'clock out'}), sent later</Text>}
            <PunchLinks s={s} who={name(s.user_id)} site={data.jobs.find((j) => j.id === s.job_id)} />
            {s.edit_reason ? <Text style={{ color: colors.amber }}>{s.edit_reason}</Text> : null}
            {s.edit_reason ? <ShiftHistory shiftId={s.id} tz={tz} jobName={job} nameOf={name} /> : null}
            {s.note ? <Text>{s.note}</Text> : null}
            {isShiftLocked(s, data.settings.payroll_locked_before) ? <Muted>Approved pay week (locked)</Muted> : null}
            {filter === 'flagged' && reviewReasons(s).length ? <Muted>Needs a look: {reviewReasons(s).join(', ')}</Muted> : null}
          </Card>
        </Pressable>
      )}
    />
  );
}

/** Tap to see where someone clocked in or out, with distance from the job pin. */
function PunchLinks({ s, who, site }: { s: ShiftRow; who: string; site?: { lat?: number | null; lng?: number | null } }) {
  const pts = [
    { key: 'in', label: 'clock in', lat: s.in_lat, lng: s.in_lng },
    { key: 'out', label: 'clock out', lat: s.out_lat, lng: s.out_lng },
  ].filter((p): p is { key: string; label: string; lat: number; lng: number } => p.lat != null && p.lng != null);
  if (pts.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 16, marginTop: 4 }}>
      {pts.map((p) => {
        const far = site?.lat != null && site?.lng != null ? formatDistance(distanceFeet({ lat: site.lat, lng: site.lng }, p)) : null;
        return (
          <Text key={p.key} style={{ color: colors.red, textDecorationLine: 'underline' }} accessibilityRole="link"
            onPress={() => Linking.openURL(mapsUrl(p.lat, p.lng, `${who} ${p.label}`))}>
            Map {p.label}{far ? ` (${far} from site)` : ''}
          </Text>
        );
      })}
    </View>
  );
}
