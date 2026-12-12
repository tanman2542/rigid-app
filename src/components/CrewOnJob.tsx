import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import type { Person } from '@core/types.ts';
import { Card, ErrorText, Label, Muted } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';

/** Owner picks who's on this job. It only sorts the crew's job list; anyone active can still clock in. */
export function CrewOnJob({ jobId, people }: { jobId: string; people: Person[] }) {
  const [on, setOn] = useState<Set<string>>(new Set());
  const [err, setErr] = useState('');
  const crew = people.filter((p) => p.active && p.role === 'crew');
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('job_assignments').select('user_id').eq('job_id', jobId);
    if (error) setErr(friendlyError(error)); else setOn(new Set((data ?? []).map((r: { user_id: string }) => r.user_id)));
  }, [jobId]);
  useEffect(() => { load(); }, [load]);

  async function toggle(uid: string) {
    setErr('');
    const has = on.has(uid);
    setOn((cur) => { const n = new Set(cur); if (has) n.delete(uid); else n.add(uid); return n; });
    const { error } = has
      ? await supabase.from('job_assignments').delete().eq('job_id', jobId).eq('user_id', uid)
      : await supabase.from('job_assignments').insert({ job_id: jobId, user_id: uid });
    if (error) { setErr(friendlyError(error)); load(); }
  }

  if (crew.length === 0) return null;
  return (
    <Card>
      <Label>Crew on this job</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {crew.map((p) => {
          const sel = on.has(p.id);
          return (
            <Pressable key={p.id} onPress={() => toggle(p.id)} accessibilityRole="checkbox" accessibilityState={{ checked: sel }} accessibilityLabel={`${p.full_name ?? 'Crew'} on this job`}
              style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: sel ? colors.red : colors.line, backgroundColor: sel ? colors.red : 'transparent' }}>
              <Text style={{ color: sel ? '#fff' : colors.ink, fontWeight: '600' }}>{p.full_name ?? 'Crew'}</Text>
            </Pressable>
          );
        })}
      </View>
      <Muted style={{ marginTop: 6 }}>Their app lists this job first. Anyone can still clock in to any active job.</Muted>
      <ErrorText>{err}</ErrorText>
    </Card>
  );
}
