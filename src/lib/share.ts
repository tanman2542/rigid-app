import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Safe file name from a label: letters, digits and dashes only. */
export function fileSafe(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'export';
}

/** Writes a CSV to the phone's cache and opens the share sheet (Mail, Files, Messages, AirDrop). */
export async function shareCsv(name: string, text: string, title: string): Promise<void> {
  const file = new File(Paths.cache, `${fileSafe(name)}.csv`);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: title, UTI: 'public.comma-separated-values-text' });
}
