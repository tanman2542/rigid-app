import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { Button, Card, ErrorText, Field, Muted } from '@/components/ui';
import type { Job } from '@core/types.ts';
import { parseMoney, validateJob } from '@core/validate.ts';
import { dueLabel, filterJobs, statusLabel, type JobFilter } from '@core/jobs.ts';
import { localDay } from '@core/time.ts';
import { bidPreview, formatMoney, formatPct } from '@core/costing.ts';
import { allJobs, crewByJob, getSettings } from '@/lib/data';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

export default function Jobs() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', client_name: '', address: '', contract: '', materials: '', hours: '', start: '', due: '' });
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [tz, setTz] = useState('America/Denver');
  const [rates, setRates] = useState({ rate: 0, burden: 0 });
  const [onJob, setOnJob] = useState<Map<string, string[]>>(new Map());
  const load = useCallback(async () => { setLoading(true); try { const [j, st] = await Promise.all([allJobs(), getSettings()]); setJobs(j); setTz(st.timezone); setRates({ rate: Number(st.default_hourly_rate) || 0, burden: Number(st.labor_burden_pct ?? 0) }); crewByJob().then(setOnJob).catch(() => undefined); } catch (e) { setErr(friendlyError(e)); } setLoading(false); }, []);
  useEffect(() => { load(); }, [load]);

  async function save() {
    const row = { name: form.name.trim(), client_name: form.client_name.trim() || null, address: form.address.trim() || null,
      contract_value: parseMoney(form.contract), materials_cost: parseMoney(form.materials), estimated_hours: parseMoney(form.hours), start_date: form.start.trim() || null, due_date: form.due.trim() || null, status: 'active' as const };
    const errs = validateJob(row);
    if (errs.length) { setErr(errs.join(' ')); return; }
    const { error } = await supabase.from('jobs').insert(row);
    if (error) { setErr(friendlyError(error)); return; }
    setAdding(false); setErr(''); setForm({ name: '', client_name: '', address: '', contract: '', materials: '', hours: '', start: '', due: '' }); load();
  }

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<JobFilter>('open');
  // Company time zone, not the phone's, so 'Due today' matches the report email.
  const today = localDay(new Date(), tz);
  const shown = useMemo(() => filterJobs(jobs, query, filter), [jobs, query, filter]);
  const FILTERS: { k: JobFilter; label: string }[] = [{ k: 'open', label: 'Open' }, { k: 'done', label: 'Done' }, { k: 'invoiced', label: 'Invoiced' }, { k: 'paid', label: 'Paid' }, { k: 'all', label: 'All' }];
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <FlatList style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }} data={shown} keyExtractor={(j) => j.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
      ListHeaderComponent={adding ? (
        <Card>
          <Field label="Job name" value={form.name} onChangeText={set('name')} placeholder="Park City railing" maxLength={120} />
          <Field label="Client" value={form.client_name} onChangeText={set('client_name')} maxLength={120} />
          <Field label="Address" value={form.address} onChangeText={set('address')} maxLength={300} />
          <Field label="Contract $" value={form.contract} onChangeText={set('contract')} keyboardType="decimal-pad" />
          <Field label="Materials $" value={form.materials} onChangeText={set('materials')} keyboardType="decimal-pad" />
          <Field label="Estimated crew hours" value={form.hours} onChangeText={set('hours')} keyboardType="decimal-pad" />
          {(() => {
            const b = bidPreview({ contract: parseMoney(form.contract), materials: parseMoney(form.materials), hours: parseMoney(form.hours), rate: rates.rate, burdenPct: rates.burden });
            return b && rates.rate > 0 ? <Muted style={{ marginBottom: 8, color: b.profit < 0 ? colors.red : undefined }}>At {formatMoney(rates.rate)}/h: labor about {formatMoney(b.labor)}, leaving {formatMoney(b.profit)} ({formatPct(b.margin)}).</Muted> : null;
          })()}
          <Field label="Start date (optional)" value={form.start} onChangeText={set('start')} placeholder="2027-03-15" autoCapitalize="none" />
          <Field label="Due date (optional)" value={form.due} onChangeText={set('due')} placeholder="2027-04-01" autoCapitalize="none" />
          <ErrorText>{err}</ErrorText>
          <Button title="Save job" onPress={save} />
          <Button title="Cancel" kind="secondary" onPress={() => { setAdding(false); setErr(''); }} />
        </Card>
      ) : (
        <View>
          <Button title="Add job" onPress={() => setAdding(true)} />
          <TextInput value={query} onChangeText={setQuery} placeholder="Search name, client or address" clearButtonMode="while-editing" autoCorrect={false}
            accessibilityLabel="Search jobs" style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 10, backgroundColor: '#fff', marginVertical: 10 }} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            {FILTERS.map((f) => (
              <Pressable key={f.k} onPress={() => setFilter(f.k)} accessibilityRole="tab" accessibilityState={{ selected: filter === f.k }}
                style={{ paddingVertical: 5, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: filter === f.k ? colors.red : colors.line, backgroundColor: filter === f.k ? colors.red : 'transparent' }}>
                <Text style={{ color: filter === f.k ? '#fff' : colors.ink, fontWeight: '600' }}>{f.label} ({filterJobs(jobs, '', f.k).length})</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      ListEmptyComponent={<Muted>{jobs.length === 0 ? 'No jobs yet.' : 'No jobs match.'}</Muted>}
      renderItem={({ item }) => (
        <Pressable onPress={() => router.push(`/jobs/${item.id}`)} accessibilityRole="button">
          <Card><Text style={{ fontWeight: '800', fontSize: 16 }}>{item.name}</Text><Muted>{statusLabel(item.status)}{item.client_name ? ` · ${item.client_name}` : ''}{item.address ? ` · ${item.address}` : ''}</Muted>{(() => { const d = dueLabel(item, today); return d ? <Text style={{ color: d.endsWith('late') ? colors.red : colors.ink, fontWeight: '600' }}>{d}</Text> : null; })()}{onJob.get(item.id)?.length ? <Muted>Crew: {onJob.get(item.id)!.join(', ')}</Muted> : null}</Card>
        </Pressable>
      )}
    />
  );
}
