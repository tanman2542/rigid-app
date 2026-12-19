import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { functionError } from '@/lib/functionError';
import { Button, Card, Muted, Stat } from '@/components/ui';
import { currentWeek, formatHours, formatLocal, formatLocalDate, hoursInPeriod, lastCompletePeriod, shiftHours } from '@core/time.ts';
import { hoursByPerson, isPeriodLocked } from '@core/payroll.ts';
import { formatMoney } from '@core/costing.ts';
import { queueStore } from '@/lib/offline';
import { photoStore } from '@/lib/photos';
import { versionLabel } from '@/lib/version';
import { isStandalone } from '@/lib/env';
import { useAuth } from '@/lib/auth';
import { ShiftHistory } from '@/components/ShiftHistory';
import { appSettings, crewJobs, myJobNames, myShifts, type ShiftRow } from '@/lib/data';
import { colors } from '@/lib/theme';

export default function Week() {
  const { profile, signOut } = useAuth();
  async function confirmSignOut() {
    const waiting = profile ? (await queueStore(profile.id).get()).length : 0;
    const pics = profile ? (await photoStore(profile.id).get()).length : 0;
    const parts = [waiting ? `${waiting} punch${waiting === 1 ? '' : 'es'}` : '', pics ? `${pics} photo${pics === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
    const msg = parts
      ? `${parts} saved on this phone and not sent yet. They send the next time you sign in on this phone. Sign out anyway?`
      : isStandalone ? 'You can tap your name to sign back in. Hours stay on this phone.' : 'You will need a new email code to sign back in.';
    Alert.alert('Sign out?', msg, [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => { signOut(); } }]);
  }
  const [rows, setRows] = useState<ShiftRow[]>([]);
  const [jobs, setJobs] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [tz, setTz] = useState('America/Denver');
  const [otAfter, setOtAfter] = useState(40);
  const [lockedBefore, setLockedBefore] = useState<string | null>(null);
  const [which, setWhich] = useState<'this' | 'last'>('this');

  const load = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    const { timezone, overtime_weekly_hours, payroll_locked_before } = await appSettings();
    setTz(timezone); setOtAfter(Number(overtime_weekly_hours) || 40); setLockedBefore(payroll_locked_before ?? null);
    const last = lastCompletePeriod('weekly', new Date(), timezone);
    const [s, j] = await Promise.all([myShifts(profile.id, new Date(last.start.getTime() - 86_400_000).toISOString()), myJobNames().catch(() => crewJobs())]);
    setRows(s); setJobs(j); setLoading(false);
  }, [profile]);
  useEffect(() => { load(); }, [load]);

  // Only the part of each shift inside this week counts (a shift over Sunday midnight splits).
  const wk = which === 'this' ? currentWeek(new Date(), tz) : lastCompletePeriod('weekly', new Date(), tz);
  const weekRows = rows.filter((s) => (which === 'this' && !s.clock_out_at) || hoursInPeriod(s, wk) > 0);
  const approved = which === 'last' && isPeriodLocked(wk, lockedBefore);
  const mine = profile ? hoursByPerson(weekRows, [{ id: profile.id, full_name: profile.full_name, role: profile.role, hourly_rate: profile.hourly_rate, active: profile.active }], wk, tz, otAfter)[0] : undefined;
  const total = mine?.total ?? 0;
  const name = (id: string) => jobs.find((j) => j.id === id)?.name ?? 'Job';

  return (
    <FlatList style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }} data={weekRows} keyExtractor={(s) => s.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
      ListHeaderComponent={<Card>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }} accessibilityRole="tablist">
          {(['this', 'last'] as const).map((k) => (
            <Pressable key={k} onPress={() => setWhich(k)} accessibilityRole="tab" accessibilityState={{ selected: which === k }}
              style={{ paddingVertical: 5, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: which === k ? colors.red : colors.line, backgroundColor: which === k ? colors.red : 'transparent' }}>
              <Text style={{ color: which === k ? '#fff' : colors.ink, fontWeight: '600' }}>{k === 'this' ? 'This week' : 'Last week'}</Text>
            </Pressable>
          ))}
        </View>
        {which === 'last' ? <Muted>{formatLocalDate(wk.start, tz)} to {formatLocalDate(new Date(wk.end.getTime() - 1), tz)}{approved ? '  ·  Approved by Noah' : '  ·  Not approved yet'}</Muted> : null}
        <View style={{ flexDirection: 'row' }}><Stat label={which === 'this' ? 'This week' : 'Last week'} value={`${formatHours(total)} h`} /><Stat label="Shifts" value={String(weekRows.length)} /></View>
        {mine && mine.overtime > 0 ? <Muted>{formatHours(mine.regular)} regular + {formatHours(mine.overtime)} overtime (after {otAfter} h)</Muted> : null}
        {mine?.pay != null ? <Muted>Estimated pay so far: {formatMoney(mine.pay)} before taxes. Noah's payroll is the final word.</Muted> : null}
      </Card>}
      ListEmptyComponent={<Muted>{which === 'this' ? 'No shifts yet this week.' : 'No shifts last week.'}</Muted>}
      renderItem={({ item }) => (
        <Card>
          <Text style={{ fontWeight: '700', fontSize: 16 }}>{name(item.job_id)}</Text>
          <Muted>{formatLocal(item.clock_in_at, tz)} to {item.clock_out_at ? formatLocal(item.clock_out_at, tz) : 'now'}</Muted>
          <Text style={{ marginTop: 4, fontWeight: '700' }}>{formatHours(shiftHours(item))} h{(item.break_minutes ?? 0) > 0 ? `  ·  ${item.break_minutes} min break` : ''}{item.edit_reason ? '  ·  corrected by Noah' : ''}</Text>
          {item.note ? <Muted numberOfLines={2}>Your note: {item.note}</Muted> : null}
          {item.edit_reason ? <ShiftHistory shiftId={item.id} tz={tz} jobName={name} nameOf={(uid) => (uid === profile?.id ? 'you' : 'Noah')} /> : null}
        </Card>
      )}
      ListFooterComponent={<>
        <Button title="Sign out" kind="secondary" onPress={confirmSignOut} />
        <Button title="Delete my account" kind="secondary" onPress={() => Alert.alert('Delete your account?', 'Your login is removed and your name is erased. Hours you already worked stay in Noah\'s payroll records without your name. If you are clocked in, you are clocked out now. This cannot be undone.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: async () => {
            const { error } = await supabase.functions.invoke('delete-account', { body: {} });
            if (error) Alert.alert('Could not delete', await functionError(error)); else await signOut();
          } },
        ])} />
        <Muted style={{ textAlign: 'center', marginTop: 12 }}>{versionLabel()}</Muted>
      </>}
    />
  );
}
