import type { LocalKv } from './types';

/** In-memory stand-in for AsyncStorage, used by unit tests. */
export function memoryStorage(init: Record<string, string> = {}): LocalKv {
  const data = { ...init };
  return {
    getItem: async (k) => (k in data ? data[k] : null),
    setItem: async (k, v) => { data[k] = v; },
    removeItem: async (k) => { delete data[k]; },
  };
}
