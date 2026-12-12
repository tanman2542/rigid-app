import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { Card, ErrorText, Label, Loading, Muted, Stat, StaleBanner } from '@/components/ui';
import { RANGE_LABELS, currentWeek, formatHours, hoursInPeriod, lastCompletePeriod, localDay, looksForgotten, rangeFor, todayHours, weekPace, workedMs, type RangeKind } from '@core/time.ts';
import { needsApproval, ownerClockOutPatch } from '@core/payroll.ts';
import { formatMoney, formatPct, jobCosting } from '@core/costing.ts';
import { byRisk, collectedPct, dueSoon, estimateAccuracy, pastDue, shortDate } from '@core/jobs.ts';
import { jobsSummaryCsv } from '@core/exports.ts';
import { friendlyError } from '@core/errors.ts';
import { shareCsv } from '@/lib/share';

import { useOwnerData } from '@/lib/useOwnerData';
import { setupIntro, setupSteps } from '@core/jobs.ts';
import { reportAlert } from '@core/schedule.ts';
import { colors } from '@/lib/theme';

// Shifts for the picked range (and this week, for alerts). Job totals come from the database.
// Load from 35 days back so every range works without a new fetch.
const loadSince = () => new Date(Date.now() - 35 * 86_400_000).toISOString();

export default function Dashboard() {
  const [since] = useState(loadSince);
  const [range, setRange] = useState<RangeKind>('week');
  const [shareErr, setShareErr] = useState('');
  const { data, error, loading, reload } = useOwnerData(since);
  const [mailAlert, setMailAlert] = useState<string | null>(null);
  useEffect(() => {
    supabase.from('report_runs').select('status, error, created_at').neq('status', 'skipped').order('created_at', { ascending: false }).limit(1)
      .then(({ data: runs }) => setMailAlert(reportAlert(runs ?? [])), () => undefined);
  }, [data]);

  const view = useMemo(() => {
    if (!data) return null;
    const tz = data.settings.timezone;
    const wk = currentWeek(new Date(), tz);
    const pick = rangeFor(range, new Date(), tz);
    const rate = (s: { user_id: string; pay_rate?: number | null }) => s.pay_rate ?? data.people.find((p) => p.id === s.user_id)?.hourly_rate ?? data.settings.default_hourly_rate;
    const weekHours = data.shifts.reduce((a, s) => a + hoursInPeriod(s, pick), 0);
    const weekCost = data.shifts.reduce((a, s) => a + hoursInPeriod(s, pick) * rate(s), 0);
    const open = data.jobs.filter((j) => j.status === 'active' || j.status === 'bid');
    const costings = data.jobs.map((j) => ({ job: j, c: jobCosting(j, data.shifts, data.people, data.settings.default_hourly_rate, new Date(),
      { expenses: data.expensesByJob.get(j.id) ?? 0, collected: data.paymentsByJob.get(j.id) ?? 0, labor: data.laborByJob.get(j.id), burdenPct: data.settings.labor_burden_pct }) }));
    const owed = costings.filter((x) => x.job.status === 'done' || x.job.status === 'invoiced').reduce((a, x) => a + Math.max(x.c.balanceDue ?? 0, 0), 0);
    const contracts = costings.reduce((a, x) => a + (x.job.contract_value ?? 0), 0);
    const profit = costings.reduce((a, x) => a + (x.c.projectedProfit ?? 0), 0);
    const onClock = data.shifts.filter((s) => !s.clock_out_at);
    const alerts: string[] = [];
    const now = new Date();
    const long = onClock.filter((s) => looksForgotten(s, now, 12));
    for (const s of long) alerts.push(`${data.people.find((p) => p.id === s.user_id)?.full_name ?? 'Someone'} has been on the clock ${formatHours(workedMs(s, now) / 3_600_000)} h. Forgot to clock out?`);
    for (const { job, c } of costings) if (c.overEstimate && (job.status === 'active')) alerts.push(`${job.name} is ${formatHours(c.hoursOver)} h over its estimate.`);
    for (const { job, daysLate } of pastDue(data.jobs, localDay(now, tz))) alerts.push(`${job.name} was due ${daysLate} day${daysLate === 1 ? '' : 's'} ago.`);
    const offsite = data.shifts.filter((s) => (s.in_on_site === false || s.out_on_site === false) && hoursInPeriod(s, wk) > 0).length;
    if (offsite) alerts.push(`${offsite} punch${offsite === 1 ? '' : 'es'} away from the job site this week.`);
    const auto = data.shifts.filter((s) => s.edit_reason?.startsWith('Auto-closed') && hoursInPeriod(s, wk) > 0).length;
    if (auto) alerts.push(`${auto} shift${auto === 1 ? ' was' : 's were'} auto-closed. Check the times.`);
    if (needsApproval(lastCompletePeriod('weekly', now, tz), data.shifts, data.settings.payroll_locked_before)) alerts.push('Last pay week is not approved yet. Check it on the Crew screen.');
    const otAfter = Number(data.settings.overtime_weekly_hours) || 40;
    for (const person of data.people.filter((x) => x.active && x.role !== 'owner')) {
      const h = data.shifts.filter((x) => x.user_id === person.id).reduce((acc, x) => acc + hoursInPeriod(x, wk), 0);
      if (h >= otAfter) alerts.push(`${person.full_name || 'Someone'} is in overtime this week (${formatHours(h)} h).`);
      else if (otAfter - h <= 4 && h > 0) alerts.push(`${person.full_name || 'Someone'} is ${formatHours(otAfter - h)} h from overtime this week.`);
    }
    const accuracy = estimateAccuracy(costings);
    const pace = weekPace(data.shifts, tz, now);
    const today = data.people.map((p) => ({ p, h: todayHours(data.shifts.filter((x) => x.user_id === p.id), tz, now) })).filter((x) => x.h > 0).sort((a, b) => b.h - a.h);
    const soon = dueSoon(data.jobs, localDay(now, tz)).map((j) => `${j.name} (${shortDate(j.due_date!)})`);
    return { soon, today, pace, weekHours, weekCost, open, costings, contracts, profit, onClock, alerts, owed, accuracy };
  }, [data, range]);

  if (!data || !view) return error ? <ErrorText>{error}</ErrorText> : <Loading />;
  const name = (uid: string) => data.people.find((p) => p.id === uid)?.full_name ?? 'Someone';
  const jobName = (id: string) => data.jobs.find((j) => j.id === id)?.name ?? 'Job';

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}>
      <StaleBanner error={error} />
      {(() => {
        const steps = setupSteps({ reportEmail: data.settings.report_email, jobs: data.jobs, people: data.people });
        if (steps.every((x) => x.done)) return null;
        return (
          <Card>
            <Label>Getting started</Label>
            <Muted>{setupIntro()}</Muted>
            {steps.map((x) => x.done ? (
              <Text key={x.label} style={{ marginBottom: 4, color: colors.green }}>✓ {x.label}</Text>
            ) : (
              <Pressable key={x.label} accessibilityRole="button" accessibilityHint={x.where} onPress={() => router.push(x.href as '/reports')} style={{ marginBottom: 8 }}>
                <Text style={{ color: colors.ink }}>○ {x.label}</Text>
                <Text style={{ color: colors.muted, fontSize: 13 }}>{x.where}</Text>
              </Pressable>
            ))}
          </Card>
        );
      })()}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }} accessibilityRole="tablist">
        {(Object.keys(RANGE_LABELS) as RangeKind[]).map((k) => (
          <Pressable key={k} onPress={() => setRange(k)} accessibilityRole="tab" accessibilityState={{ selected: range === k }}
            style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: range === k ? colors.red : colors.line, backgroundColor: range === k ? colors.red : 'transparent' }}>
            <Text style={{ color: range === k ? '#fff' : colors.ink, fontWeight: '600' }}>{RANGE_LABELS[k]}</Text>
          </Pressable>
        ))}
      </View>
      <Card>
        <View style={{ flexDirection: 'row', marginBottom: 12 }}>
          <Stat label={`Crew hours, ${RANGE_LABELS[range].toLowerCase()}`} value={formatHours(view.weekHours)} />
          <Stat label={`Labor, ${RANGE_LABELS[range].toLowerCase()}`} value={formatMoney(view.weekCost)} />
        </View>
        {range === 'week' && view.pace.lastWeekSoFar > 0 && (
          <Muted style={{ marginTop: -6, marginBottom: 12 }}>
            {formatHours(view.pace.lastWeekSoFar)} h at this point last week ({view.pace.thisWeek >= view.pace.lastWeekSoFar ? 'up' : 'down'} {formatHours(Math.abs(view.pace.thisWeek - view.pace.lastWeekSoFar))} h)
          </Muted>
        )}
        <View style={{ flexDirection: 'row' }}>
          <Stat label="Projected profit" value={formatMoney(view.profit)} tone={view.profit < 0 ? 'bad' : 'good'} />
          <Stat label="Margin" value={formatPct(view.contracts ? view.profit / view.contracts : null)} />
        </View>
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <Stat label="Owed on finished jobs" value={formatMoney(view.owed)} tone={view.owed > 0 ? 'bad' : undefined} />
          <Stat label="Open jobs" value={String(view.open.length)} />
        </View>
      </Card>
      {(view.alerts.length > 0 || mailAlert) && (
        <Card style={{ borderColor: colors.red }}>
          <Label>Needs a look</Label>
          {[...(mailAlert ? [mailAlert] : []), ...view.alerts].map((a) => <Text key={a} style={{ marginBottom: 4 }}>• {a}</Text>)}
        </Card>
      )}
      {view.soon.length > 0 ? <Card><Label>Due in the next 7 days</Label><Text>{view.soon.join(', ')}</Text></Card> : null}
      <Card>
        <Label>On the clock now ({view.onClock.length})</Label>
        {view.onClock.length === 0 ? <Muted>Nobody right now.</Muted> : view.onClock.map((s) => (
          <Pressable key={s.id} accessibilityRole="button" accessibilityHint="Clock them out now or open shifts" onPress={() => Alert.alert(`${name(s.user_id)} at ${jobName(s.job_id)}`, `On the clock ${formatHours(workedMs(s, new Date()) / 3_600_000)} h.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open shifts', onPress: () => router.push('/shifts') },
            { text: 'Clock out now', style: 'destructive', onPress: async () => { const { error: e } = await supabase.from('shifts').update(ownerClockOutPatch(s)).eq('id', s.id); if (e) Alert.alert('Could not clock out', friendlyError(e)); else reload(); } },
          ])}>
            <Text style={{ paddingVertical: 2, color: looksForgotten(s, new Date(), 12) ? colors.red : colors.ink }}>{name(s.user_id)} at {jobName(s.job_id)} · {formatHours(workedMs(s, new Date()) / 3_600_000)} h{s.break_started_at ? ' (on break)' : ''}{s.in_on_site === false ? ' · clocked in away from site' : ''}{s.offline_in ? ' · no signal at clock-in' : ''}</Text>
          </Pressable>
        ))}
        {view.today.length > 0 ? <Muted style={{ marginTop: 8 }}>Today so far: {view.today.map((x) => `${x.p.full_name || 'Someone'} ${formatHours(x.h)} h`).join(', ')}</Muted> : null}
      </Card>
      <Label>Open jobs</Label>
      {byRisk(view.costings.filter((x) => x.job.status === 'active' || x.job.status === 'bid')).map(({ job, c }) => (
        <Pressable key={job.id} onPress={() => router.push(`/jobs/${job.id}`)} accessibilityRole="button">
          <Card>
            <Text style={{ fontWeight: '800', fontSize: 16 }}>{job.name}</Text>
            <View style={{ height: 8, backgroundColor: colors.line, borderRadius: 4, marginVertical: 8, overflow: 'hidden' }}>
              <View style={{ width: `${Math.min((c.pctUsed ?? 0) * 100, 100)}%`, height: 8, backgroundColor: c.overEstimate ? colors.red : colors.ink }} />
            </View>
            <Muted>{formatHours(c.hours)} of {job.estimated_hours ?? '?'} h · labor {formatMoney(c.laborCost)} · profit {formatMoney(c.projectedProfit)}{collectedPct(job.contract_value, c.collected) != null ? ` · ${formatPct(collectedPct(job.contract_value, c.collected))} collected` : ''}</Muted>
          </Card>
        </Pressable>
      ))}
      {view.accuracy ? (
        <Card>
          <Label>Your hour estimates</Label>
          <Text>Finished jobs took {formatPct(view.accuracy.pctUsed)} of the hours you estimated ({view.accuracy.jobs} jobs).</Text>
          {Math.abs(view.accuracy.pctUsed - 1) >= 0.1 ? <Muted>{view.accuracy.pctUsed > 1 ? `Bids may be light on labor. Adding about ${formatPct(view.accuracy.pctUsed - 1)} to estimated hours would match past jobs.` : 'Jobs are coming in under the hours you estimate.'}</Muted> : <Muted>Your estimates are close.</Muted>}
        </Card>
      ) : null}
      <Pressable onPress={async () => { setShareErr(''); try { await shareCsv(`rigid-jobs-${localDay(new Date(), data.settings.timezone)}`, jobsSummaryCsv(view.costings), 'All jobs'); } catch (e) { setShareErr(friendlyError(e)); } }}
        accessibilityRole="button" style={{ paddingVertical: 12 }}>
        <Text style={{ color: colors.red, fontWeight: '700', textAlign: 'center' }}>Share all jobs as CSV (money and hours)</Text>
      </Pressable>
      {shareErr ? <ErrorText>{shareErr}</ErrorText> : null}
    </ScrollView>
  );
}
