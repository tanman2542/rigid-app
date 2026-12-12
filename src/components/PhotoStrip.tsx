import { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Linking, Modal, Pressable, SafeAreaView, ScrollView, Text, View } from 'react-native';
import { friendlyError } from '@core/errors.ts';
import { formatLocal } from '@core/time.ts';
import { Card, Label, Muted } from '@/components/ui';
import { jobPhotos, type JobPhoto } from '@/lib/data';
import { supabase } from '@/lib/supabase';

/** Latest job photos. Tap one to see it full screen in the app; press and hold to delete a wrong one. */
export function PhotoStrip({ jobId, nameOf, tz = 'America/Denver' }: { jobId: string; nameOf: (uid: string) => string; tz?: string }) {
  const [photos, setPhotos] = useState<JobPhoto[] | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<JobPhoto | null>(null);
  const load = useCallback(() => { jobPhotos(jobId).then(setPhotos).catch(() => setPhotos([])); }, [jobId]);
  useEffect(load, [load]);

  function askDelete(p: JobPhoto) {
    Alert.alert('Delete this photo?', `Taken by ${nameOf(p.user_id)}. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('shift_photos').delete().eq('id', p.id);
        if (error) { setErr(friendlyError(error)); return; }
        await supabase.storage.from('job-photos').remove([p.storage_path]);
        setErr(''); load();
      } },
    ]);
  }

  return (
    <Card>
      <Label>Photos{photos ? ` (${photos.length}${photos.length === 24 ? '+' : ''})` : ''}</Label>
      {photos === null ? <Muted>Loading…</Muted> : photos.length === 0 ? <Muted>No photos yet.</Muted> : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {photos.map((p) => (
            <Pressable key={p.id} onPress={() => setOpen(p)} onLongPress={() => askDelete(p)} accessibilityRole="imagebutton"
              accessibilityLabel={`Photo by ${nameOf(p.user_id)}${p.caption ? `: ${p.caption}` : ''}`} accessibilityHint="Shows it full screen. Press and hold to delete."
              accessibilityActions={[{ name: 'delete', label: 'Delete photo' }]} onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'delete') askDelete(p); }}
              style={{ marginRight: 8 }}>
              <Image source={{ uri: p.url }} style={{ width: 120, height: 120, borderRadius: 10, backgroundColor: '#eee' }} />
              <Text style={{ fontSize: 11, maxWidth: 120, fontWeight: '600' }} numberOfLines={1}>{nameOf(p.user_id)}</Text>
              {p.caption ? <Text style={{ fontSize: 11, maxWidth: 120, color: '#555' }} numberOfLines={2}>{p.caption}</Text> : null}
            </Pressable>
          ))}
        </ScrollView>
      )}
      {photos && photos.length > 0 ? <Muted>Press and hold a photo to delete it.</Muted> : null}
      {err ? <Text style={{ color: '#b00020' }}>{err}</Text> : null}
      <Modal visible={!!open} animationType="fade" onRequestClose={() => setOpen(null)} supportedOrientations={['portrait', 'landscape']}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 12 }}>
            <Pressable onPress={() => setOpen(null)} accessibilityRole="button" accessibilityLabel="Close photo" hitSlop={12}><Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>Close</Text></Pressable>
            {open ? <Pressable onPress={() => Linking.openURL(open.url)} accessibilityRole="link" hitSlop={12}><Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>Open in Safari</Text></Pressable> : null}
          </View>
          {open ? <Image source={{ uri: open.url }} style={{ flex: 1 }} resizeMode="contain" accessibilityLabel={`Photo by ${nameOf(open.user_id)}`} /> : null}
          {open ? <Text style={{ color: '#fff', padding: 12 }}>{nameOf(open.user_id)}, {formatLocal(open.taken_at, tz)}{open.caption ? `\n${open.caption}` : ''}</Text> : null}
        </SafeAreaView>
      </Modal>
    </Card>
  );
}
