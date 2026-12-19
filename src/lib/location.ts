import * as Location from 'expo-location';
import { Platform } from 'react-native';

export interface Reading { lat: number; lng: number; accuracy_m: number | null }

type BrowserGeo = { getCurrentPosition: (ok: (pos: { coords: { latitude: number; longitude: number; accuracy: number | null } }) => void, err: () => void, opts?: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number }) => void };

function browserGeo(): BrowserGeo | null {
  try {
    return (globalThis as { navigator?: { geolocation?: BrowserGeo } }).navigator?.geolocation ?? null;
  } catch {
    return null;
  }
}

function readBrowserLocation(timeoutMs: number): Promise<Reading | null> {
  const geo = browserGeo();
  if (!geo) return Promise.resolve(null);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), timeoutMs);
    geo.getCurrentPosition(
      (pos) => { clearTimeout(t); resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy_m: pos.coords.accuracy ?? null }); },
      () => { clearTimeout(t); resolve(null); },
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}

/** One reading at clock in or out. Returns null if denied or it takes too long. Never blocks clocking. */
export async function readLocation(timeoutMs = 8000): Promise<Reading | null> {
  try {
    if (Platform.OS === 'web') return readBrowserLocation(timeoutMs);
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), timeoutMs)),
    ]);
    if (!pos) {
      const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
      if (!last) return null;
      return { lat: last.coords.latitude, lng: last.coords.longitude, accuracy_m: last.coords.accuracy ?? null };
    }
    return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy_m: pos.coords.accuracy ?? null };
  } catch {
    return null;
  }
}

export async function askLocationPermission(): Promise<boolean> {
  try {
    if (Platform.OS === 'web') return !!(await readBrowserLocation(8000));
    const r = await Location.requestForegroundPermissionsAsync();
    return r.granted;
  } catch {
    return false;
  }
}

export type LocationStatus = 'granted' | 'ask' | 'blocked';
/** Whether the app can read location, can still ask, or must send the user to iPhone Settings. */
export async function locationStatus(): Promise<LocationStatus> {
  try {
    if (Platform.OS === 'web') return browserGeo() ? 'ask' : 'blocked';
    const p = await Location.getForegroundPermissionsAsync();
    return p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'blocked';
  } catch { return 'granted'; } // don't nag when the check itself fails
}
