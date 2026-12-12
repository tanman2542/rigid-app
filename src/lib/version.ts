import Constants from 'expo-constants';
import { variant } from './env';

/** Kept in lockstep with package.json and app.config.ts. The on-screen label prefers the native build's version. */
export const APP_VERSION = '0.5.1';

/** "RIGID Crew 0.5.1 (12)" style label for the bottom of settings screens, so support knows which build is in use. */
export function versionLabel(): string {
  const v = Constants.expoConfig?.version ?? APP_VERSION;
  const build = Constants.expoConfig?.ios?.buildNumber;
  return `RIGID ${variant === 'owner' ? 'Owner' : 'Crew'} ${v}${build ? ` (${build})` : ''}`;
}