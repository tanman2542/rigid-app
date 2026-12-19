import { Alert, Platform, type AlertButton } from 'react-native';
import { chooseAlertButton } from './webAlertChoice';

type BrowserDialogs = {
  alert?: (message?: string) => void;
  confirm?: (message?: string) => boolean;
  prompt?: (message?: string, defaultValue?: string) => string | null;
};

function dialogs(): BrowserDialogs {
  return globalThis as BrowserDialogs;
}

function textOf(title: string, message?: string): string {
  return [title, message].filter(Boolean).join('\n\n');
}

function runAlert(title: string, message?: string, buttons?: AlertButton[]) {
  const body = textOf(title, message);
  const list = buttons ?? [];
  const d = dialogs();
  if (list.length === 0) { d.alert?.(body); return; }
  if (list.length === 1) { d.alert?.(body); list[0].onPress?.(); return; }
  const actions = list.filter((b) => b.style !== 'cancel');
  if (actions.length <= 1) {
    const ok = d.confirm?.(body) ?? false;
    chooseAlertButton(list, ok)?.onPress?.();
    return;
  }
  const menu = actions.map((b, i) => `${i + 1}. ${b.text ?? 'OK'}`).join('\n');
  const typed = d.prompt?.(`${body}\n\n${menu}\n\nEnter a number, or leave blank to cancel.`, '') ?? null;
  chooseAlertButton(list, typed != null && typed.trim() !== '', typed)?.onPress?.();
}

function runPrompt(title: string, message?: string, buttons?: AlertButton[], _type?: string, defaultValue?: string) {
  const typed = dialogs().prompt?.(textOf(title, message), defaultValue ?? '') ?? null;
  const list = buttons ?? [];
  if (typed == null) list.find((b) => b.style === 'cancel')?.onPress?.();
  else (list.find((b) => b.style !== 'cancel') ?? list[list.length - 1])?.onPress?.(typed);
}

/** react-native-web's Alert does nothing, so Safari never finishes a confirm. Use the browser dialogs. */
export function installWebAlerts(): void {
  if (Platform.OS !== 'web') return;
  Alert.alert = ((title: string, message?: string, buttons?: AlertButton[]) => { runAlert(title, message, buttons); }) as typeof Alert.alert;
  (Alert as unknown as { prompt: typeof runPrompt }).prompt = runPrompt;
}
