import { describe, it, expect } from 'vitest';
import { enqueuePhoto, flushPhotos, MAX_PHOTO_TRIES, type PendingPhoto, type PhotoStore, type PhotoUploader } from '../src/lib/photoQueue';

function mem(): PhotoStore & { q: PendingPhoto[] } {
  const s = { q: [] as PendingPhoto[], get: async () => s.q, set: async (p: PendingPhoto[]) => { s.q = p; } };
  return s;
}
const base = (id: string) => ({ id, shift_id: 's1', job_id: 'j1', user_id: 'u1', file_uri: `file:///${id}.jpg`, path: `u1/s1/${id}.jpg`, caption: null });
function up(plan: (path: string) => { up?: string; rec?: string; code?: string }): PhotoUploader & { removed: string[]; recorded: string[] } {
  const u = {
    removed: [] as string[], recorded: [] as string[],
    upload: async (path: string) => { const p = plan(path); return { error: p.up ? { message: p.up } : null }; },
    record: async (row: { storage_path: string }) => { const p = plan(row.storage_path); if (p.rec) return { error: { message: p.rec, code: p.code } }; u.recorded.push(row.storage_path); return { error: null }; },
    removeLocal: async (uri: string) => { u.removed.push(uri); },
  };
  return u;
}

describe('photo queue', () => {
  it('queues once per id', async () => {
    const s = mem(); await enqueuePhoto(s, base('a')); await enqueuePhoto(s, base('a'));
    expect(s.q).toHaveLength(1); expect(s.q[0].tries).toBe(0);
  });
  it('sends all and cleans up local files', async () => {
    const s = mem(); await enqueuePhoto(s, base('a')); await enqueuePhoto(s, base('b'));
    const u = up(() => ({}));
    const r = await flushPhotos(s, u);
    expect(r).toMatchObject({ sent: 2, left: 0 }); expect(u.removed).toHaveLength(2); expect(s.q).toEqual([]);
  });
  it('stops at no signal and keeps the rest in order', async () => {
    const s = mem(); await enqueuePhoto(s, base('a')); await enqueuePhoto(s, base('b'));
    const r = await flushPhotos(s, up(() => ({ up: 'Network request failed' })));
    expect(r).toMatchObject({ sent: 0, left: 2 }); expect(s.q.map((p) => p.id)).toEqual(['a', 'b']); expect(s.q[0].tries).toBe(0);
  });
  it('treats an already uploaded file as done (retry after a cut-off)', async () => {
    const s = mem(); await enqueuePhoto(s, base('a'));
    const u = up(() => ({ up: 'The resource already exists' }));
    expect((await flushPhotos(s, u)).sent).toBe(1); expect(u.recorded).toEqual(['u1/s1/a.jpg']);
  });
  it('counts tries when the shift is not on the server yet, then drops', async () => {
    const s = mem(); await enqueuePhoto(s, base('a'));
    const u = up(() => ({ rec: 'insert or update violates foreign key constraint', code: '23503' }));
    for (let i = 1; i < MAX_PHOTO_TRIES; i++) { const r = await flushPhotos(s, u); expect(r.left).toBe(1); expect(s.q[0].tries).toBe(i); }
    const last = await flushPhotos(s, u);
    expect(last.left).toBe(0); expect(last.dropped[0].reason).toMatch(/foreign key/); expect(u.removed).toEqual(['file:///a.jpg']);
  });
  it('a bad photo does not block the next one', async () => {
    const s = mem(); await enqueuePhoto(s, base('a')); await enqueuePhoto(s, base('b'));
    const r = await flushPhotos(s, up((p) => (p.includes('/a.') ? { up: 'Payload too large' } : {})));
    expect(r.sent).toBe(1); expect(s.q.map((p) => p.id)).toEqual(['a']);
  });
});

import { shrinkSteps } from '@/lib/photoQueue';
describe('shrinkSteps', () => {
  it('shrinks the longest side to 1600 and never enlarges', () => {
    expect(shrinkSteps(4032, 3024)).toEqual([{ resize: { width: 1600 } }]);
    expect(shrinkSteps(3024, 4032)).toEqual([{ resize: { height: 1600 } }]);
    expect(shrinkSteps(1200, 900)).toEqual([]);
    expect(shrinkSteps(undefined, undefined)).toEqual([]);
  });
});

