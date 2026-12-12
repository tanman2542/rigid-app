import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { Button, Card, ErrorText, Field, Label, Muted } from '@/components/ui';
import type { Job, Person } from '@core/types.ts';
import { formatHours, parseLocalInput, shiftHours, toLocalInput } from '@core/time.ts';
import { validateShiftEdit } from '@core/validate.ts';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

/** Owner adds a shift someone forgot to punch. Logged with a reason. */
export function AddShift({ people, jobs, tz, onDone }: { people: Person[]; jobs: Job[]; tz: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const today = toLocalInput(new Date(), tz).slice(0, 10);
  const [inT, setIn] = useState(`${today} 7:00 AM`);
  const [outT, setOut] = useState(`${today} 3:30 PM`);
  const [brk, setBrk] = useState('30');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');

  if (!open) return <Button title="Add a missed shift" kind="secondary" onPress={() => setOpen(true)} />;

  async function save() {
    const a = parseLocalInput(inT, tz); const b = parseLocalInput(outT, tz);
    if (!userId || !jobId) { setErr('Pick a person and a job.'); return; }
    if (!a || !b) { setErr('Use a time like 2026-12-09 7:05 AM.'); return; }
    const row = { clock_in_at: a, clock_out_at: b, break_minutes: Number(brk) || 0, edit_reason: reason.trim() };
    const errs = validateShiftEdit(row);
    if (errs.length) { setErr(errs.join(' ')); return; }
    const { error } = await supabase.from('shifts').insert({ ...row, user_id: userId, job_id: jobId, edit_reason: `Added by owner: ${row.edit_reason}` });
    if (error) { setErr(error.message.includes('no_overlap') ? 'That overlaps another shift for this person.' : friendlyError(error)); return; }
    setOpen(false); setReason(''); setErr(''); onDone();
  }
  const chip = (selected: boolean) => ({ paddingVertical: 6, paddingHorizontal: 10, borderRadius: 14, backgroundColor: selected ? colors.ink : colors.bg });

  return (
    <Card>
      <Label>Who</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
        {people.filter((p) => p.active).map((p) => (
          <Pressable key={p.id} onPress={() => setUserId(p.id)} style={chip(userId === p.id)} accessibilityRole="radio" accessibilityState={{ selected: userId === p.id }}>
            <Text style={{ color: userId === p.id ? colors.white : colors.ink }}>{p.full_name || 'No name'}</Text>
          </Pressable>
        ))}
      </View>
      <Label>Job</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
        {jobs.filter((j) => j.status === 'active' || j.status === 'done').map((j) => (
          <Pressable key={j.id} onPress={() => setJobId(j.id)} style={chip(jobId === j.id)} accessibilityRole="radio" accessibilityState={{ selected: jobId === j.id }}>
            <Text style={{ color: jobId === j.id ? colors.white : colors.ink }}>{j.name}</Text>
          </Pressable>
        ))}
      </View>
      <Field label="Clock in" value={inT} onChangeText={setIn} autoCapitalize="none" />
      <Field label="Clock out" value={outT} onChangeText={setOut} autoCapitalize="none" />
      <Field label="Break minutes" value={brk} onChangeText={setBrk} keyboardType="number-pad" />
      {(() => {
        const a = parseLocalInput(inT, tz); const b = parseLocalInput(outT, tz);
        if (!a || !b || b <= a) return null;
        return <Muted>That is {formatHours(shiftHours({ clock_in_at: a, clock_out_at: b, break_minutes: Number(brk) || 0 }))} of work after the break.</Muted>;
      })()}
      <Field label="Reason" value={reason} onChangeText={setReason} placeholder="Phone died" maxLength={480} />
      <ErrorText>{err}</ErrorText>
      <Button title="Save shift" onPress={save} />
      <Button title="Cancel" kind="secondary" onPress={() => setOpen(false)} />
    </Card>
  );
}
