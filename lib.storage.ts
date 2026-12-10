// lib.storage.ts — همگام از preload، بدون IPC برای خواندن + کش سراسری
import { Platform } from 'react-native';
import RealAS from '@react-native-async-storage/async-storage';

const isWeb = Platform.OS === 'web';
const isElectron =
  typeof window !== 'undefined' &&
  (!!(window as any).mizanElectron ||
    /electron/i.test((typeof navigator !== 'undefined' && navigator.userAgent) || ''));

const syncStorage: any = null;
if (isElectron && syncStorage) console.log('[storage] 🖥️ Electron — sync preload storage');
else if (isElectron) console.warn('[storage] ⚠️ Electron but syncStorage missing');
else if (isWeb) console.log('[storage] 🌐 Web — localStorage');

// fallback (فقط اگر preload fail شد)
const fallbackCache = new Map<string, string>();

let currentUserId = '';
export function setStorageUserId(uid: string | null | undefined) { currentUserId = String(uid || '').trim(); }
export function getStorageUserId() { return currentUserId; }

const EXEMPT_KEYS = new Set<string>([
  '@mizan_license_data', '@mizan_last_license_check', '@mizan_lang',
  '@mizan_lang_set', '@mizan_voice_lang', '@mizan_currency_cache',
  '@mizan_device_id', '@mizan_device_lock_user',
]);

function _nsKey(key: string): string {
  if (!key || !currentUserId) return key;
  if (key.startsWith('@mizan_u_') || !key.startsWith('@mizan_') || EXEMPT_KEYS.has(key)) return key;
  return '@mizan_u_' + currentUserId + '_' + key.slice(7);
}
function _logicalKey(key: string): string {
  if (!currentUserId) return key;
  const prefix = '@mizan_u_' + currentUserId + '_';
  if (key.startsWith(prefix)) return '@mizan_' + key.slice(prefix.length);
  return key;
}
function _belongs(key: string): boolean {
  if (!key.startsWith('@mizan_u_')) return true;
  return key.startsWith('@mizan_u_' + currentUserId + '_');
}

// ===== SYNC API (فوری، بدون Promise) =====
export function getItemSync(key: string): string | null {
  const k = _nsKey(key);
  if (syncStorage) return syncStorage.getItem(k);
  if (isWeb && typeof window !== 'undefined' && (window as any).localStorage) {
    try { return (window as any).localStorage.getItem(k); } catch { return null; }
  }
  return fallbackCache.has(k) ? (fallbackCache.get(k) as string) : null;
}
export function setItemSync(key: string, value: string): void {
  const k = _nsKey(key);
  if (syncStorage) return syncStorage.setItem(k, String(value));
  if (isWeb && typeof window !== 'undefined' && (window as any).localStorage) {
    try { (window as any).localStorage.setItem(k, String(value)); return; } catch {}
  }
  fallbackCache.set(k, String(value));
}
export function removeItemSync(key: string): void {
  const k = _nsKey(key);
  if (syncStorage) return syncStorage.removeItem(k);
  if (isWeb && typeof window !== 'undefined' && (window as any).localStorage) {
    try { (window as any).localStorage.removeItem(k); return; } catch {}
  }
  fallbackCache.delete(k);
}

// ===== خواندن مستقیم JSON پارس‌شده (از پیش‌پارس‌شده در preload) =====
export function getItemParsed<T = any>(key: string): T | null {
  const k = _nsKey(key);
  if (syncStorage && (syncStorage as any).getItemParsed) {
    try { return (syncStorage as any).getItemParsed(k); } catch { return null; }
  }
  const raw = getItemSync(key);
  if (!raw) return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

// ===== کش سراسری نتایج توابع get* (برای حذف مکس بار دوم) =====
const resultCache = new Map<string, any>();
export function cacheResult(key: string, value: any): void {
  try { resultCache.set(key, value); } catch {}
}
export function getCachedResult<T = any>(key: string): T | null {
  return resultCache.has(key) ? (resultCache.get(key) as T) : null;
}
export function invalidateResult(key: string): void {
  resultCache.delete(key);
}
export function clearResultCache(): void {
  resultCache.clear();
}

// ===== Async API (سازگار با کد فعلی، ولی از syncStorage می‌خواند) =====
const AsyncStorage = {
  async getItem(key: string): Promise<string | null> {
    return getItemSync(key);
  },
  async setItem(key: string, value: string): Promise<void> {
    setItemSync(key, value);
  },
  async removeItem(key: string): Promise<void> {
    removeItemSync(key);
  },
  async multiGet(keys: string[]): Promise<[string, string | null][]> {
    return keys.map(k => [k, getItemSync(k)]);
  },
  async multiSet(pairs: [string, string][]): Promise<void> {
    for (const [k, v] of pairs) setItemSync(k, v);
  },
  async multiRemove(keys: string[]): Promise<void> {
    for (const k of keys) removeItemSync(k);
  },
  async getAllKeys(): Promise<string[]> {
    if (syncStorage) return syncStorage.getAllKeys().filter(_belongs).map(_logicalKey);
    try {
      const keys = await RealAS.getAllKeys();
      return keys.filter(_belongs).map(_logicalKey);
    } catch {
      return Array.from(fallbackCache.keys()).filter(_belongs).map(_logicalKey);
    }
  },
  async clear(): Promise<void> {
    const keys = await AsyncStorage.getAllKeys();
    for (const k of keys) await AsyncStorage.removeItem(k);
  },
  async flushGetRequests(): Promise<void> {},
};

const DEVICE_LOCK_KEY = '@mizan_device_lock_user';
export async function getDeviceLock(): Promise<string> {
  try { return String((await AsyncStorage.getItem(DEVICE_LOCK_KEY)) || '').trim(); } catch { return ''; }
}
export async function setDeviceLock(userId: string): Promise<void> {
  try { const v = String(userId || '').trim(); if (v) await AsyncStorage.setItem(DEVICE_LOCK_KEY, v); } catch {}
}
export async function canUseDevice(userId: string): Promise<{ ok: boolean; lockedTo: string }> {
  const current = String(userId || '').trim();
  const lockedTo = await getDeviceLock();
  if (!lockedTo) return { ok: true, lockedTo: '' };
  if (!current) return { ok: false, lockedTo };
  return { ok: lockedTo === current, lockedTo };
}

// ===== getDb — همیشه null (تا برنامه از KV+JSON fallback استفاده کند) =====
export async function getDb(): Promise<any> {
  return null;
}

export default AsyncStorage;
export { AsyncStorage };
export async function __clearSeen() {
  const A = (await import('./lib.storage')).default;
  await A.removeItem('@mizan_bot_seen_msgs_v2');
  await A.removeItem('@mizan_bot_seen_msgs');
  console.log('[CLEAR] seen cleared');
}