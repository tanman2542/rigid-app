import Constants from 'expo-constants';
import { variant } from './env';

/** "RIGID Crew 0.1.0 (12)" style label for the bottom of settings screens, so support knows which build is in use. */
export function versionLabel(): string {
  const v = Constants.expoConfig?.version ?? '?';
  const build = Constants.expoConfig?.ios?.buildNumber;
  return `RIGID ${variant === 'owner' ? 'Owner' : 'Crew'} ${v}${build ? ` (${build})` : ''}`;
}
