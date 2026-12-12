import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { describeEdit, type ShiftEditRecord } from '@core/payroll.ts';
import { Muted } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

/** "Change history" for a corrected shift, loaded only when asked for. */
export function ShiftHistory({ shiftId, tz, jobName, nameOf }: { shiftId: string; tz: string; jobName: (id: string) => string; nameOf: (uid: string) => string }) {
  const [rows, setRows] = useState<(ShiftEditRecord & { edited_by: string | null })[] | null>(null);
  const [err, setErr] = useState('');
  async function load() {
    if (rows) { setRows(null); return; }
    const { data, error } = await supabase.from('shift_edits').select('*').eq('shift_id', shiftId).order('created_at');
    if (error) setErr(friendlyError(error)); else setRows((data ?? []) as (ShiftEditRecord & { edited_by: string | null })[]);
  }
  return (
    <View>
      <Pressable onPress={load} accessibilityRole="button" hitSlop={8}><Text style={{ color: colors.red, fontWeight: '600', marginTop: 4 }}>{rows ? 'Hide change history' : 'Change history'}</Text></Pressable>
      {rows?.length === 0 ? <Muted>No saved changes.</Muted> : null}
      {rows?.map((e, i) => <Muted key={i}>{describeEdit(e, tz, jobName, e.edited_by ? nameOf(e.edited_by) : undefined)}</Muted>)}
      {err ? <Text style={{ color: colors.red }}>{err}</Text> : null}
    </View>
  );
}
