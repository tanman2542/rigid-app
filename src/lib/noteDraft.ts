import AsyncStorage from '@react-native-async-storage/async-storage';

const key = (shiftId: string) => `rigid.note.${shiftId}`;

/** Keeps the shift note on the phone while it's typed, so closing the app doesn't lose it. */
export const noteDraft = {
  get: async (shiftId: string) => { try { return (await AsyncStorage.getItem(key(shiftId))) ?? ''; } catch { return ''; } },
  set: async (shiftId: string, text: string) => { try { if (text) await AsyncStorage.setItem(key(shiftId), text); else await AsyncStorage.removeItem(key(shiftId)); } catch { /* ignore */ } },
  clear: async (shiftId: string) => { try { await AsyncStorage.removeItem(key(shiftId)); } catch { /* ignore */ } },
};
