import * as Location from 'expo-location';
import { Platform } from 'react-native';

export interface Reading { lat: number; lng: number; accuracy_m: number | null }

/** Web never asks Safari for location. Clock in, clock out and jobs keep working without it. */
export function locationOptionalOnWeb(): boolean {
  return Platform.OS === 'web';
}

/** One reading at clock in or out. Returns null if denied or it takes too long. Never blocks clocking. */
export async function readLocation(timeoutMs = 8000): Promise<Reading | null> {
  if (locationOptionalOnWeb()) return null;
  try {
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
  if (locationOptionalOnWeb()) return false;
  try {
    const r = await Location.requestForegroundPermissionsAsync();
    return r.granted;
  } catch {
    return false;
  }
}

export type LocationStatus = 'granted' | 'ask' | 'blocked';
/** Whether the app can read location, can still ask, or must send the user to iPhone Settings. */
export async function locationStatus(): Promise<LocationStatus> {
  if (locationOptionalOnWeb()) return 'granted'; // hide the nag banner; punches save as location unknown
  try {
    const p = await Location.getForegroundPermissionsAsync();
    return p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'blocked';
  } catch { return 'granted'; } // don't nag when the check itself fails
}
