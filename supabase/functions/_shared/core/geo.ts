const FEET_PER_METER = 3.28084;
const EARTH_RADIUS_FT = 20_902_231;

export interface Point { lat: number; lng: number; accuracy_m?: number | null }

/** Great-circle distance in feet. */
export function distanceFeet(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_FT * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Is a reading at the job site? Returns null when we can't tell
 * (no job pin or no reading). The reading's accuracy widens the circle.
 */
export function isOnSite(job: { lat?: number | null; lng?: number | null; geofence_ft?: number | null }, reading: Point | null | undefined): boolean | null {
  if (!reading || job.lat == null || job.lng == null) return null;
  const radius = (job.geofence_ft ?? 300) + (reading.accuracy_m ?? 0) * FEET_PER_METER;
  return distanceFeet({ lat: job.lat, lng: job.lng }, reading) <= radius;
}

/** "450 ft" or "2.3 mi" for messages. */
export function formatDistance(feet: number): string {
  if (feet < 1000) return `${Math.round(feet / 10) * 10} ft`;
  return `${(feet / 5280).toFixed(1)} mi`;
}

/** Apple Maps link for a punch, with a pin label. Coordinates are rounded to about 1 m. */
export function mapsUrl(lat: number, lng: number, label: string): string {
  const ll = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  return `https://maps.apple.com/?ll=${ll}&q=${encodeURIComponent(label)}`;
}

/** Apple Maps driving directions to a job: the pin if set, else the address, else null. */
export function directionsUrl(job: { lat?: number | null; lng?: number | null; address?: string | null }): string | null {
  if (job.lat != null && job.lng != null) return `https://maps.apple.com/?daddr=${job.lat.toFixed(5)},${job.lng.toFixed(5)}&dirflg=d`;
  const a = job.address?.trim();
  return a ? `https://maps.apple.com/?daddr=${encodeURIComponent(a)}&dirflg=d` : null;
}
