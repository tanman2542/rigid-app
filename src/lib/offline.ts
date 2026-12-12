import AsyncStorage from '@react-native-async-storage/async-storage';
import { flush, type Punch, type QueueStore, type Sender } from './punchQueue';
import { supabase } from './supabase';

export function queueStore(userId: string): QueueStore {
  const key = `rigid.punchQueue.${userId}`;
  return {
    get: async () => { try { return JSON.parse((await AsyncStorage.getItem(key)) ?? '[]') as Punch[]; } catch { return []; } },
    set: async (p) => { if (p.length) await AsyncStorage.setItem(key, JSON.stringify(p)); else await AsyncStorage.removeItem(key); },
  };
}

const sender: Sender = {
  insertShift: async (row) => {
    try { const { error } = await supabase.from('shifts').insert(row); return { error }; }
    catch (e) { return { error: { message: (e as Error).message } }; }
  },
  closeShift: async (id, row) => {
    try { const { error } = await supabase.from('shifts').update(row).eq('id', id); return { error }; }
    catch (e) { return { error: { message: (e as Error).message } }; }
  },
  shiftState: async (id) => {
    const { data, error } = await supabase.from('shifts').select('clock_out_at, offline_out, edit_reason').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    return data ?? null;
  },
};

/** Send any punches saved on this phone. Safe to call often. */
export async function syncPunches(userId: string) {
  return flush(queueStore(userId), sender);
}
