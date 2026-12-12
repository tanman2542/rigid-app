/** iPhone permission text. App Review reads these, so each app says what it really does.
 * Plain JS so app.config.ts can import it.
 * @param {'crew' | 'owner'} variant
 */
export function permissionCopy(variant) {
  if (variant === 'owner') {
    return {
      location: 'RIGID Owner uses your location only when you tap Set pin here, to save a job site location.',
      camera: 'RIGID Owner uses the camera so you can add a photo to a job. Photos stay in the app for you and are not posted publicly.',
      photos: 'RIGID Owner lets you choose a photo already on this iPhone to attach to a job.',
    };
  }
  return {
    location: 'RIGID Crew records your location only at the moment you clock in or out, to confirm you are at the job site. It does not track you during the day.',
    camera: 'RIGID Crew uses the camera so you can attach a job site photo to your shift. Noah can see it. It is not posted publicly.',
    photos: 'RIGID Crew lets you choose a job site photo already on this iPhone to attach to your shift.',
  };
}
