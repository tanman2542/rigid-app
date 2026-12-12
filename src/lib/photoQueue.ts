// Offline photo queue. Pure logic with injected storage and uploader, so it's unit tested.
import { isNetworkError } from './punchQueue';

export interface PendingPhoto { id: string; shift_id: string; job_id: string; user_id: string; file_uri: string; path: string; caption: string | null; tries: number }
export interface PhotoStore { get(): Promise<PendingPhoto[]>; set(p: PendingPhoto[]): Promise<void> }
export interface PhotoUploader {
  upload(path: string, fileUri: string): Promise<{ error?: { message: string } | null }>;
  record(row: { shift_id: string; job_id: string; user_id: string; storage_path: string; caption: string | null }): Promise<{ error?: { message: string; code?: string } | null }>;
  removeLocal(fileUri: string): Promise<void>;
}

export const MAX_PHOTO_TRIES = 5;

export async function enqueuePhoto(store: PhotoStore, p: Omit<PendingPhoto, 'tries'>): Promise<void> {
  const q = await store.get();
  if (q.some((x) => x.id === p.id)) return;
  await store.set([...q, { ...p, tries: 0 }]);
}

const already = (e?: { message: string; code?: string } | null) => !!e && (e.code === '23505' || /duplicate|already exists/i.test(e.message));

/**
 * Upload queued photos in order. Stops at the first network error (no signal, try later).
 * Other errors (for example the shift isn't on the server yet) count a try; after
 * MAX_PHOTO_TRIES the photo is dropped and reported.
 */
export async function flushPhotos(store: PhotoStore, up: PhotoUploader): Promise<{ sent: number; left: number; dropped: { photo: PendingPhoto; reason: string }[] }> {
  const q = await store.get();
  const keep: PendingPhoto[] = [];
  const dropped: { photo: PendingPhoto; reason: string }[] = [];
  let sent = 0;
  let offline = false;
  for (const p of q) {
    if (offline) { keep.push(p); continue; }
    const u = await up.upload(p.path, p.file_uri).catch((e: Error) => ({ error: { message: e.message } }));
    let err = u.error && !already(u.error) ? u.error : null;
    if (!err) {
      const r = await up.record({ shift_id: p.shift_id, job_id: p.job_id, user_id: p.user_id, storage_path: p.path, caption: p.caption })
        .catch((e: Error) => ({ error: { message: e.message } }));
      err = r.error && !already(r.error) ? r.error : null;
    }
    if (!err) { sent++; await up.removeLocal(p.file_uri).catch(() => undefined); continue; }
    if (isNetworkError(err)) { offline = true; keep.push(p); continue; }
    const tries = p.tries + 1;
    if (tries >= MAX_PHOTO_TRIES) { dropped.push({ photo: p, reason: err.message }); await up.removeLocal(p.file_uri).catch(() => undefined); }
    else keep.push({ ...p, tries });
  }
  await store.set(keep);
  return { sent, left: keep.length, dropped };
}

/** Resize step for a picked photo: longest side down to `max` pixels, never enlarged. Empty when it's already small. */
export function shrinkSteps(width: number | undefined, height: number | undefined, max = 1600): { resize: { width?: number; height?: number } }[] {
  if (!width || !height || Math.max(width, height) <= max) return [];
  return [width >= height ? { resize: { width: max } } : { resize: { height: max } }];
}

