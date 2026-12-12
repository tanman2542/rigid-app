import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { formatLocal } from '@core/time.ts';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';
import { Muted } from './ui';

type Row = { id: string; user_id: string | null; job_id: string | null; clock_in_at: string | null; reason: string | null; deleted_at: string };

/** Owner's look at shifts that were deleted, newest first, loaded on tap. */
export function DeletedShifts({ tz, name, job }: { tz: string; name: (id: string) => string; job: (id: string) => string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  async function load() {
    if (rows) { setRows(null); return; }
    const { data, error } = await supabase.from('deleted_shifts').select('id, user_id, job_id, clock_in_at, reason, deleted_at').order('deleted_at', { ascending: false }).limit(20);
    if (error) setErr(error.message); else setRows((data ?? []) as Row[]);
  }
  return (
    <>
      <Pressable onPress={load} accessibilityRole="button" style={{ paddingVertical: 12 }}>
        <Text style={{ color: colors.red, fontWeight: '700', textAlign: 'center' }}>{rows ? 'Hide deleted shifts' : 'Show deleted shifts'}</Text>
      </Pressable>
      {err ? <Muted>{err}</Muted> : null}
      {rows?.length === 0 ? <Muted>No shifts have been deleted.</Muted> : null}
      {rows?.map((r) => (
        <Muted key={r.id}>{r.user_id ? name(r.user_id) : 'Someone'} at {r.job_id ? job(r.job_id) : 'a removed job'}, {r.clock_in_at ? formatLocal(r.clock_in_at, tz) : ''}. Deleted {formatLocal(r.deleted_at, tz)}: {r.reason ?? 'no reason'}</Muted>
      ))}
    </>
  );
}
