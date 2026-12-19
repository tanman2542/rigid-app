import type { ExpoConfig } from 'expo/config';
import { easBuildEnvError } from './build-env.js';
import { permissionCopy } from './permissions.js';

const buildError = easBuildEnvError(process.env);
if (buildError) throw new Error(buildError);

// One codebase, two App Store apps. APP_VARIANT=crew (default) or owner.
const variant = process.env.APP_VARIANT === 'owner' ? 'owner' : 'crew';
const isOwner = variant === 'owner';
const { location: locationText, camera: cameraText, photos: photosText } = permissionCopy(variant);

const config: ExpoConfig = {
  name: isOwner ? 'RIGID Owner' : 'RIGID Crew',
  slug: isOwner ? 'rigid-owner' : 'rigid-crew',
  scheme: isOwner ? 'rigidowner' : 'rigidcrew',
  version: '0.6.0',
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
    // Reminders are local. Remote push would add an Apple push entitlement the apps do not use.
    ['expo-notifications', { enableRemoteNotifications: false }],
    // microphonePermission false: these apps take photos only. The default asks for the microphone.
    ['expo-image-picker', { cameraPermission: cameraText, photosPermission: photosText, microphonePermission: false }],
  ],
  web: {
    output: 'single',
    favicon: './assets/favicon.png',
    name: isOwner ? 'RIGID Owner' : 'RIGID Crew',
    shortName: isOwner ? 'RIGID Owner' : 'RIGID Crew',
    lang: 'en',
    themeColor: '#C3161C',
    backgroundColor: '#F6F6F6',
    display: 'standalone',
    orientation: 'portrait',
    description: isOwner ? 'RIGID Owner: jobs, hours, crew and reports.' : 'RIGID Crew: clock in, breaks, photos and weekly hours.',
  },
  extra: { variant },
};

export default config;
