import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';

/** Safe file name from a label: letters, digits and dashes only. */
export function fileSafe(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'export';
}

/** Writes a CSV to the phone's cache and opens the share sheet (Mail, Files, Messages, AirDrop). */
export async function shareCsv(name: string, text: string, title: string): Promise<void> {
  if (Platform.OS === 'web') {
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const doc = (globalThis as { document?: { createElement: (t: string) => { href: string; download: string; click: () => void } } }).document;
    if (doc) {
      const a = doc.createElement('a');
      a.href = url;
      a.download = `${fileSafe(name)}.csv`;
      a.click();
      // iPhone Safari sometimes ignores download. The share sheet is the fallback.
      try { await Share.share({ message: text, title, url }); } catch { /* download already started */ }
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      return;
    }
    await Share.share({ message: text, title });
    return;
  }
  try {
    const file = new File(Paths.cache, `${fileSafe(name)}.csv`);
    if (file.exists) file.delete();
    file.create();
    await file.write(text);
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: title, UTI: 'public.comma-separated-values-text' });
      return;
    }
  } catch { /* fall through to the plain share sheet */ }
  await Share.share({ message: text, title });
}
