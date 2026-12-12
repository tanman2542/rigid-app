import { describe, expect, it } from 'vitest';
import { distanceFeet, isOnSite, mapsUrl } from '@core/index.ts';

describe('geo', () => {
  it('distance is about right', () => {
    // 0.001 deg latitude is about 365 ft
    const d = distanceFeet({ lat: 40, lng: -111 }, { lat: 40.001, lng: -111 });
    expect(d).toBeGreaterThan(360);
    expect(d).toBeLessThan(370);
  });
  it('on site inside radius, off site outside', () => {
    const job = { lat: 40, lng: -111, geofence_ft: 300 };
    expect(isOnSite(job, { lat: 40.0005, lng: -111 })).toBe(true);
    expect(isOnSite(job, { lat: 40.01, lng: -111 })).toBe(false);
  });
  it('accuracy widens the circle', () => {
    const job = { lat: 40, lng: -111, geofence_ft: 300 };
    expect(isOnSite(job, { lat: 40.0012, lng: -111, accuracy_m: 50 })).toBe(true);
  });
  it('unknown when missing', () => {
    expect(isOnSite({ lat: null, lng: null }, { lat: 40, lng: -111 })).toBeNull();
    expect(isOnSite({ lat: 40, lng: -111 }, null)).toBeNull();
  });
});

import { formatDistance } from '@core/index.ts';
describe('formatDistance', () => {
  it('feet then miles', () => {
    expect(formatDistance(447)).toBe('450 ft');
    expect(formatDistance(12144)).toBe('2.3 mi');
  });
  it('builds an Apple Maps link with a safe label', () => {
    expect(mapsUrl(40.6461234, -111.4979876, 'Alex & Sam clock in')).toBe('https://maps.apple.com/?ll=40.64612,-111.49799&q=Alex%20%26%20Sam%20clock%20in');
  });
});

import { directionsUrl } from '@core/index.ts';
describe('directions', () => {
  it('uses the pin first, then the address', () => {
    expect(directionsUrl({ lat: 40.5, lng: -111.9, address: '1 Main' })).toBe('https://maps.apple.com/?daddr=40.50000,-111.90000&dirflg=d');
    expect(directionsUrl({ lat: null, lng: null, address: ' 12 Elm St, Provo ' })).toBe('https://maps.apple.com/?daddr=12%20Elm%20St%2C%20Provo&dirflg=d');
    expect(directionsUrl({ address: '' })).toBeNull();
  });
});
