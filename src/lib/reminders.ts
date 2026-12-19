import * as Notifications from 'expo-notifications';
import { breakReminder, clockInReminders, clockOutReminders } from '@core/schedule.ts';

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
} catch {
  // Safari and some browsers have no notification scheduler. Clock in still works.
}

/**
 * Local reminders only (no push server). Clears old ones, then schedules
 * "still on the clock?" for the open shift, if any, plus weekday "clock in" reminders
 * if they turned those on. Never throws.
 */
export async function syncClockOutReminders(shift: { clock_in_at: string; break_started_at?: string | null } | null, jobName: string, autoCloseHours: number, morning?: { at: string; timeZone: string; workedToday: boolean } | null): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    const list = [
      ...(shift ? clockOutReminders(shift.clock_in_at, jobName, autoCloseHours) : []),
      ...(shift && breakReminder(shift.break_started_at) ? [breakReminder(shift.break_started_at)!] : []),
      ...(morning ? clockInReminders(morning.timeZone, morning.at, morning.workedToday || !!shift) : []),
    ];
    if (list.length === 0) return;
    let { status } = await Notifications.getPermissionsAsync();
    if (status === 'undetermined') ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return;
    for (const r of list) {
      await Notifications.scheduleNotificationAsync({
        content: { title: r.title, body: r.body },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at },
      });
    }
  } catch {
    // Reminders are a nice-to-have; the clock still works without them.
  }
}
