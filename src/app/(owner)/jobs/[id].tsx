import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { Button, Card, ErrorText, Field, Label, Loading, Muted, Stat } from '@/components/ui';
import { parseMoney, validateJob } from '@core/validate.ts';
import type { Job, JobStatus, Person } from '@core/types.ts';
import { bidPreview, formatMoney, formatPct, jobCosting, profitPerHour } from '@core/costing.ts';
import { collectedPct, copyJob, statusWarning, dueLabel, jobSheetText, shortDate, statusLabel } from '@core/jobs.ts';
import { jobShiftsCsv } from '@core/exports.ts';
import { shareCsv } from '@/lib/share';
import { formatHours, formatLocal, shiftHours, localDay } from '@core/time.ts';
import { getSettings, jobExpenses, jobPayments, profiles, shiftsForJob, type Expense, type Payment, type ShiftRow } from '@/lib/data';
import { JobMoney } from '@/components/JobMoney';
import { PhotoStrip } from '@/components/PhotoStrip';
import { CrewOnJob } from '@/components/CrewOnJob';
import { locationOptionalOnWeb, readLocation } from '@/lib/location';
import { directionsUrl } from '@core/geo.ts';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

const STATUSES: JobStatus[] = ['bid', 'active', 'done', 'invoiced', 'paid'];

export default function JobDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [rate, setRate] = useState(0);
  const [burden, setBurden] = useState(0);
  const [tz, setTz] = useState('America/Denver');
  const [err, setErr] = useState('');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [edit, setEdit] = useState<Record<string, string> | null>(null);

  const load = useCallback(async () => {
    try {
      const [{ data: j, error }, s, p, st, ex, pay] = await Promise.all([supabase.from('jobs').select('*').eq('id', id).single(), shiftsForJob(id), profiles(), getSettings(), jobExpenses(id), jobPayments(id)]);
      if (error) throw error;
      setExpenses(ex); setPayments(pay);
      setJob(j as Job); setShifts(s); setPeople(p as Person[]); setRate(Number(st.default_hourly_rate)); setBurden(Number(st.labor_burden_pct ?? 0)); setTz(st.timezone);
    } catch (e) { setErr(friendlyError(e)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  function setStatus(status: JobStatus) {
    if (!job) return;
    const balance = job.contract_value == null ? null : job.contract_value - payments.reduce((a, p) => a + Number(p.amount), 0);
    const warn = statusWarning(status, { status: job.status, balanceDue: balance, openShifts: shifts.filter((s) => !s.clock_out_at).length }, formatMoney);
    if (!warn) { void saveStatus(status); return; }
    Alert.alert(`Mark ${statusLabel(status)}?`, warn, [{ text: 'Cancel', style: 'cancel' }, { text: `Mark ${statusLabel(status)}`, onPress: () => void saveStatus(status) }]);
  }
  async function saveStatus(status: JobStatus) {
    const { error } = await supabase.from('jobs').update({ status }).eq('id', id);
    if (error) setErr(friendlyError(error)); else load();
  }
  async function exportShifts() {
    if (!job) return;
    try { await shareCsv(`${job.name}-shifts`, jobShiftsCsv(job, shifts, people, tz, rate, burden), `${job.name} shifts`); }
    catch (e) { setErr(`Could not share the file: ${friendlyError(e)}`); }
  }
  function duplicate() {
    if (!job) return;
    Alert.alert('Copy this job?', 'Makes a new bid with the same client, estimate and price. Site, pin, hours and money in or out are not copied.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Copy', onPress: async () => {
        const { data, error } = await supabase.from('jobs').insert(copyJob(job)).select('id').single();
        if (error) setErr(friendlyError(error)); else router.push(`/jobs/${data.id}`);
      } },
    ]);
  }
  async function pinHere() {
    if (locationOptionalOnWeb()) { setErr('Site pin is optional on the website. The job still works without it.'); return; }
    const loc = await readLocation();
    if (!loc) { setErr('Could not read your location. Allow location for this app and try again on site.'); return; }
    const { error } = await supabase.from('jobs').update({ lat: loc.lat, lng: loc.lng }).eq('id', id);
    if (error) setErr(friendlyError(error)); else load();
  }

  function startEdit() {
    if (!job) return;
    const str = (v: unknown) => (v == null ? '' : String(v));
    setEdit({ name: job.name, client_name: str(job.client_name), address: str(job.address), contract_value: str(job.contract_value),
      materials_cost: str(job.materials_cost), estimated_hours: str(job.estimated_hours), geofence_ft: str(job.geofence_ft ?? 300),
      start_date: str(job.start_date), due_date: str(job.due_date), crew_notes: str(job.crew_notes), owner_notes: str(job.owner_notes) });
  }
  async function saveEdit() {
    if (!edit) return;
    const row = { name: edit.name.trim(), client_name: edit.client_name.trim() || null, address: edit.address.trim() || null,
      contract_value: parseMoney(edit.contract_value), materials_cost: parseMoney(edit.materials_cost), estimated_hours: parseMoney(edit.estimated_hours),
      geofence_ft: parseMoney(edit.geofence_ft) ?? 300, start_date: edit.start_date.trim() || null, due_date: edit.due_date.trim() || null,
      crew_notes: edit.crew_notes.trim() || null, owner_notes: edit.owner_notes.trim() || null };
    const errs = validateJob({ ...row, lat: job?.lat ?? null, lng: job?.lng ?? null });
    if (errs.length) { setErr(errs.join(' ')); return; }
    const { error } = await supabase.from('jobs').update(row).eq('id', id);
    if (error) { setErr(friendlyError(error)); return; }
    setEdit(null); setErr(''); load();
  }

  if (!job) return err ? <ErrorText>{err}</ErrorText> : <Loading />;
  const c = jobCosting(job, shifts, people, rate, new Date(), {
    expenses: expenses.reduce((a, e) => a + Number(e.amount), 0),
    collected: payments.reduce((a, p) => a + Number(p.amount), 0),
    burdenPct: burden,
  });
  const name = (uid: string) => people.find((p) => p.id === uid)?.full_name ?? 'Someone';
  const byPerson = new Map<string, number>();
  const costBy = new Map<string, number>();
  for (const s of shifts) {
    const h = shiftHours(s);
    byPerson.set(s.user_id, (byPerson.get(s.user_id) ?? 0) + h);
    costBy.set(s.user_id, (costBy.get(s.user_id) ?? 0) + h * (s.pay_rate ?? people.find((p) => p.id === s.user_id)?.hourly_rate ?? rate));
  }

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }}>
      <Text style={{ fontSize: 22, fontWeight: '800' }}>{job.name}</Text>
      {job.address ? <Muted>{job.address}</Muted> : null}
      {directionsUrl(job) ? <Pressable onPress={() => Linking.openURL(directionsUrl(job)!)} accessibilityRole="link"><Text style={{ color: colors.red, fontWeight: '700', marginBottom: 6 }}>Directions</Text></Pressable> : null}
      {job.start_date || job.due_date ? <Muted>{job.start_date ? `Starts ${shortDate(job.start_date, localDay(new Date(), tz))}` : ''}{job.start_date && job.due_date ? ' · ' : ''}{job.due_date ? `Due ${shortDate(job.due_date, localDay(new Date(), tz))}` : ''}{(() => { const d = dueLabel(job, localDay(new Date(), tz)); return d && d.endsWith('late') ? ` (${d})` : ''; })()}</Muted> : null}
      {job.crew_notes ? <Text style={{ marginTop: 4 }}>Crew see: {job.crew_notes}</Text> : null}
      {job.owner_notes ? <Text style={{ marginTop: 4, color: '#555' }}>Private: {job.owner_notes}</Text> : null}
      {edit ? (
        <Card style={{ marginTop: 12 }}>
          {([['name', 'Job name'], ['client_name', 'Client'], ['address', 'Address'], ['contract_value', 'Contract $'], ['materials_cost', 'Materials $'], ['estimated_hours', 'Estimated crew hours'], ['geofence_ft', 'Site radius (feet)'], ['start_date', 'Start date (2027-03-15)'], ['due_date', 'Due date (2027-03-15)'], ['crew_notes', 'Notes for crew (gate code, parking, who to ask for)'], ['owner_notes', 'Private notes (only you see these)']] as const).map(([k, label]) => (
            <Field key={k} label={label} value={edit[k]} onChangeText={(v) => setEdit({ ...edit, [k]: v })}
              maxLength={({ name: 120, client_name: 120, address: 300, crew_notes: 1000, owner_notes: 4000 } as Record<string, number>)[k]}
              keyboardType={['contract_value', 'materials_cost', 'estimated_hours', 'geofence_ft'].includes(k) ? 'decimal-pad' : 'default'} />
          ))}
          {(() => {
            const b = bidPreview({ contract: parseMoney(edit.contract_value), materials: parseMoney(edit.materials_cost), hours: parseMoney(edit.estimated_hours), rate, burdenPct: burden });
            return b && rate > 0 ? <Muted style={{ marginBottom: 8, color: b.profit < 0 ? colors.red : undefined }}>Planned at {formatMoney(rate)}/h: labor about {formatMoney(b.labor)}, leaving {formatMoney(b.profit)} ({formatPct(b.margin)}).</Muted> : null;
          })()}
          <ErrorText>{err}</ErrorText>
          <Button title="Save changes" onPress={saveEdit} />
          <Button title="Cancel" kind="secondary" onPress={() => { setEdit(null); setErr(''); }} />
        </Card>
      ) : <Button title="Edit job details" kind="secondary" onPress={startEdit} />}
      <Card style={{ marginTop: 12 }}>
        <View style={{ flexDirection: 'row', marginBottom: 12 }}>
          <Stat label="Contract" value={formatMoney(job.contract_value)} />
          <Stat label="Projected profit" value={formatMoney(c.projectedProfit)} tone={(c.projectedProfit ?? 0) < 0 ? 'bad' : 'good'} />
        </View>
        <View style={{ flexDirection: 'row', marginBottom: 12 }}>
          <Stat label="Crew hours" value={`${formatHours(c.hours)} / ${job.estimated_hours ?? '?'}`} tone={c.overEstimate ? 'bad' : undefined} />
          <Stat label="Margin" value={formatPct(c.margin)} />
        </View>
        <View style={{ flexDirection: 'row' }}>
          <Stat label={burden > 0 ? `Labor so far (+${burden}%)` : 'Labor so far'} value={formatMoney(c.laborCost)} />
          <Stat label="Materials and other" value={formatMoney(c.otherCosts)} />
        </View>
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <Stat label={collectedPct(job.contract_value, c.collected) != null ? `Collected (${formatPct(collectedPct(job.contract_value, c.collected))})` : 'Collected'} value={formatMoney(c.collected)} />
          <Stat label="Still owed" value={formatMoney(c.balanceDue)} tone={(c.balanceDue ?? 0) > 0 && (job.status === 'invoiced' || job.status === 'done') ? 'bad' : undefined} />
        </View>
        {c.laborLeft > 0 && <Muted>Includes {formatMoney(c.laborLeft)} of labor still to come on the estimate.</Muted>}
        {profitPerHour(job, c) != null ? <Muted>Projected profit per crew hour: {formatMoney(profitPerHour(job, c))}</Muted> : null}
      </Card>
      <Card>
        <Label>Status</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {STATUSES.map((s) => (
            <Pressable key={s} onPress={() => setStatus(s)} accessibilityRole="radio" accessibilityState={{ selected: job.status === s }}
              style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20, backgroundColor: job.status === s ? colors.red : colors.bg }}>
              <Text style={{ color: job.status === s ? colors.white : colors.ink, fontWeight: '600' }}>{statusLabel(s)}</Text>
            </Pressable>
          ))}
        </View>
        {locationOptionalOnWeb() ? <Muted>Site pin is optional on the website. Clock-in still works without it.</Muted> : <Button title={job.lat != null ? 'Move site pin to where I am' : 'Set site pin to where I am'} kind="secondary" onPress={pinHere} />}
        <Button title="Text job details to crew" kind="secondary" onPress={() => Share.share({ message: jobSheetText(job) }).catch(() => undefined)} accessibilityHint="Address, directions, dates and crew notes. No money or private notes." />
        <Button title="Copy as a new bid" kind="secondary" onPress={duplicate} />
        <Muted>{job.lat != null ? `Site pin set, ${job.geofence_ft ?? 300} ft radius.` : 'No site pin yet, so on-site checks show as unknown.'}</Muted>
      </Card>
      {job.status === 'active' || job.status === 'bid' ? <CrewOnJob jobId={id} people={people} /> : null}
      <PhotoStrip jobId={id} nameOf={name} tz={tz} />
      <JobMoney jobId={id} expenses={expenses} payments={payments} onChange={load} tz={tz} />
      <Card>
        <Label>Hours by person</Label>
        {[...byPerson.entries()].sort((a, b) => b[1] - a[1]).map(([uid, h]) => <Text key={uid}>{name(uid)}: {formatHours(h)} h · {formatMoney(costBy.get(uid) ?? 0)}</Text>)}
        {byPerson.size === 0 && <Muted>No hours yet.</Muted>}
      </Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Label>Shifts ({shifts.length})</Label>
        {shifts.length > 0 ? <Pressable onPress={exportShifts} accessibilityRole="button"><Text style={{ color: colors.red, fontWeight: '700' }}>Share as CSV</Text></Pressable> : null}
      </View>
      {shifts.slice(0, 50).map((s) => (
        <Card key={s.id}>
          <Text style={{ fontWeight: '700' }}>{name(s.user_id)} · {formatHours(shiftHours(s))} h</Text>
          <Muted>{formatLocal(s.clock_in_at, tz)} to {s.clock_out_at ? formatLocal(s.clock_out_at, tz) : 'now'}</Muted>
          {s.note ? <Text style={{ marginTop: 4 }}>{s.note}</Text> : null}
        </Card>
      ))}
      {shifts.length > 50 ? <Muted>Showing the latest 50 of {shifts.length} shifts. Share as CSV to see them all.</Muted> : null}
      <ErrorText>{err}</ErrorText>
    </ScrollView>
  );
}
