import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { supabase } from './supabase';
import { isNetworkError, uuid } from './punchQueue';
import { enqueuePhoto, flushPhotos, shrinkSteps, type PhotoStore, type PhotoUploader } from './photoQueue';

export function photoStore(userId: string): PhotoStore {
  const key = `rigid.photoQueue.${userId}`;
  return {
    get: async () => { try { return JSON.parse((await AsyncStorage.getItem(key)) ?? '[]'); } catch { return []; } },
    set: async (p) => { if (p.length) await AsyncStorage.setItem(key, JSON.stringify(p)); else await AsyncStorage.removeItem(key); },
  };
}

const uploader: PhotoUploader = {
  upload: async (path, uri) => {
    const body = await (await fetch(uri)).arrayBuffer();
    if (body.byteLength > 10 * 1024 * 1024) return { error: { message: 'Photo is too big to upload (over 10 MB).' } };
    const { error } = await supabase.storage.from('job-photos').upload(path, body, { contentType: 'image/jpeg' });
    return { error: error ? { message: error.message } : null };
  },
  record: async (row) => { const { error } = await supabase.from('shift_photos').insert(row); return { error }; },
  removeLocal: async (uri) => { try { const f = new File(uri); if (f.exists) f.delete(); } catch { /* ignore */ } },
};

/** Send photos saved on this phone. Call after punches have synced, so their shifts exist. */
export async function syncPhotos(userId: string) {
  return flushPhotos(photoStore(userId), uploader);
}

/** Copies the shrunk photo out of the cache, so iOS can't clear it before it uploads. */
async function keepLocal(uri: string, id: string): Promise<string> {
  try {
    const dir = new Directory(Paths.document, 'pending-photos');
    if (!dir.exists) dir.create({ intermediates: true });
    const dest = new File(dir, `${id}.jpg`);
    await new File(uri).copy(dest);
    return dest.uri;
  } catch {
    // Web and some Expo Go setups cannot copy into app documents. Keep the picker URI.
    return uri;
  }
}

/**
 * Take or pick a photo, shrink it to 1600px JPEG, and upload it to the shift.
 * With no signal (or a shift that hasn't sent yet) it's saved on the phone and sent later.
 */
export async function addShiftPhoto(opts: { shiftId: string; jobId: string; userId: string; source: 'camera' | 'library'; caption?: string; offline?: boolean }): Promise<{ status: 'added' | 'queued' | 'cancelled' | 'denied'; path?: string }> {
  let a: { uri: string; width?: number; height?: number } | null = null;
  if (Platform.OS === 'web') {
    a = await pickWebPhoto(opts.source);
    if (!a) return { status: 'cancelled' };
  } else {
    let perm;
    try {
      perm = opts.source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    } catch {
      throw new Error('Photos are not available in this browser or Expo Go setup. Clock in, notes and hours still work.');
    }
    if (!perm.granted) return { status: 'denied' };
    const pick = opts.source === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: 'images', quality: 0.8 }).catch(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 0.8 }))
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 0.8 });
    if (pick.canceled || !pick.assets?.[0]) return { status: 'cancelled' };
    a = pick.assets[0];
  }
  let small: { uri: string };
  try {
    small = await manipulateAsync(a.uri, shrinkSteps(a.width, a.height), { compress: 0.7, format: SaveFormat.JPEG });
  } catch {
    small = { uri: a.uri };
  }
  const id = uuid();
  const path = `${opts.userId}/${opts.shiftId}/${id}.jpg`;
  const row = { id, shift_id: opts.shiftId, job_id: opts.jobId, user_id: opts.userId, path, caption: opts.caption ?? null };
  const queue = async () => { await enqueuePhoto(photoStore(opts.userId), { ...row, file_uri: await keepLocal(small.uri, id) }); return { status: 'queued' as const, path }; };
  if (opts.offline) return queue();
  const up = await uploader.upload(path, small.uri).catch((e: Error) => ({ error: { message: e.message } }));
  if (up.error) { if (isNetworkError(up.error)) return queue(); throw new Error(up.error.message); }
  const ins = await uploader.record({ shift_id: row.shift_id, job_id: row.job_id, user_id: row.user_id, storage_path: path, caption: row.caption })
    .catch((e: Error) => ({ error: { message: e.message } }));
  if (ins.error) { if (isNetworkError(ins.error)) return queue(); throw new Error(ins.error.message); }
  return { status: 'added', path };
}

/**
 * Take back a photo: drops it from the phone's queue if it never sent, otherwise deletes the
 * record and then the file. Crew can do this for 24 hours; the owner any time.
 */
export async function removePhoto(userId: string, path: string): Promise<void> {
  const store = photoStore(userId);
  const q = await store.get();
  const hit = q.find((p) => p.path === path);
  if (hit) { await store.set(q.filter((p) => p.path !== path)); await uploader.removeLocal(hit.file_uri); return; }
  const { data, error } = await supabase.from('shift_photos').delete().eq('storage_path', path).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('That photo can no longer be removed from this phone. Ask Noah to delete it.');
  await supabase.storage.from('job-photos').remove([path]);
}

/** Safari file picker, including the camera on iPhone when the user taps Take photo. */
function pickWebPhoto(source: 'camera' | 'library'): Promise<{ uri: string; width?: number; height?: number } | null> {
  type FileInput = { type: string; accept: string; files?: { length: number; [i: number]: Blob } | null; onchange: (() => void) | null; oncancel: (() => void) | null; setAttribute(n: string, v: string): void; click(): void };
  const doc = (globalThis as { document?: { createElement: (t: string) => FileInput } }).document;
  if (!doc) return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = doc.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (source === 'camera') input.setAttribute('capture', 'environment');
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) { resolve(null); return; }
      resolve({ uri: URL.createObjectURL(file) });
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}
