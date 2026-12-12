import type { ExpoConfig } from 'expo/config';

// One codebase, two App Store apps. APP_VARIANT=crew (default) or owner.
const variant = process.env.APP_VARIANT === 'owner' ? 'owner' : 'crew';
const isOwner = variant === 'owner';

// App Review reads these, so each app says what it really does.
const locationText = isOwner
  ? 'RIGID Owner uses your location only when you tap Set pin here, to save a job site location.'
  : 'RIGID Crew records your location only at the moment you clock in or out, to confirm you are at the job site. It does not track you during the day.';
const cameraText = isOwner ? 'Take photos for a job.' : 'Take job site photos to attach to your shift.';
const photosText = isOwner ? 'Choose photos for a job.' : 'Choose job site photos to attach to your shift.';

const config: ExpoConfig = {
  name: isOwner ? 'RIGID Owner' : 'RIGID Crew',
  slug: isOwner ? 'rigid-owner' : 'rigid-crew',
  scheme: isOwner ? 'rigidowner' : 'rigidcrew',
  version: '0.4.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    // iPhone only: no iPad screenshots needed for review. Turn on later if Noah wants iPad.
    supportsTablet: false,
    // Placeholder bundle ids: change to Noah's own reverse domain before the first build.
    bundleIdentifier: isOwner ? 'com.rigidsteelandglass.owner' : 'com.rigidsteelandglass.crew',
    infoPlist: {
      NSLocationWhenInUseUsageDescription: locationText,
      NSCameraUsageDescription: cameraText,
      NSPhotoLibraryUsageDescription: photosText,
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  plugins: [
    'expo-router',
    ['expo-location', { locationWhenInUsePermission: locationText }],
    'expo-notifications',
    ['expo-image-picker', { cameraPermission: cameraText, photosPermission: photosText }],
  ],
  extra: { variant },
};

export default config;
