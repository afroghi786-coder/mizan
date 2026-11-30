import AsyncStorage from './lib.storage';
import nacl from 'tweetnacl';
import * as Crypto from 'expo-crypto';
import { decodeBase64, encodeBase64, decodeUTF8, encodeUTF8 } from 'tweetnacl-util';

const PUBLIC_KEY_B64 = 'FGtzZsHO3Cw+RuAD1eNOhdpgL6VScYu0TDOJBZmjbbs=';
const PREFIX = 'MIZAN-LIC-v1.';
const LS_OFFLINE_CODE = '@mizan_offline_license_code';
const LS_LICENSE_DATA = '@mizan_license_data';
const LS_LICENSE_TS = '@mizan_last_license_check';
const LS_CACHED_EMAIL = '@mizan_cached_email';

export async function getDeviceId(): Promise<string> {
  try {
    let id = await AsyncStorage.getItem('@mizan_device_id');
    if (!id) {
      id = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      await AsyncStorage.setItem('@mizan_device_id', id);
    }
    return id;
  } catch { return ''; }
}

export async function getCurrentEmail(): Promise<string> {
  try { return (await AsyncStorage.getItem(LS_CACHED_EMAIL)) || ''; } catch { return ''; }
}

function normalizeEmail(s: string): string {
  return String(s || '').trim().toLowerCase();
}

export async function hashEmail(email: string): Promise<string> {
  const norm = normalizeEmail(email);
  if (!norm) return '';
  return await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, norm);
}

function _hashSig(data: any): string {
  const str = String(data.user_id || '') + '|' + String(data.expires_at || '') + '|' + String(data.status || '') + '|mizan-secret-2026';
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + c;
    hash = hash & hash;
  }
  return String(Math.abs(hash));
}

export async function verifyOfflineLicense(code: string, email?: string): Promise<{ valid: boolean; reason?: string; payload?: any }> {
  try {
    const raw = String(code || '').trim();
    if (!raw.startsWith(PREFIX)) return { valid: false, reason: 'فرمت کد لایسنس درست نیست' };
    if (PUBLIC_KEY_B64 === 'REPLACE_WITH_YOUR_PUBLIC_KEY_B64') return { valid: false, reason: 'کلید عمومی در برنامه تنظیم نشده است' };

    const rest = raw.slice(PREFIX.length);
    const dot = rest.indexOf('.');
    if (dot < 0) return { valid: false, reason: 'کد لایسنس ناقص است' };

    const payloadB64 = rest.slice(0, dot);
    const sigB64 = rest.slice(dot + 1);

    const payloadBytes = decodeBase64(payloadB64);
    const sigBytes = decodeBase64(sigB64);
    const pub = decodeBase64(PUBLIC_KEY_B64);

    const ok = nacl.sign.detached.verify(payloadBytes, sigBytes, pub);
    if (!ok) return { valid: false, reason: 'امضای لایسنس معتبر نیست' };

    const payload = JSON.parse(encodeUTF8(payloadBytes));
    const _em = normalizeEmail(email || (await getCurrentEmail()));
    if (_em) { try { await AsyncStorage.setItem(LS_CACHED_EMAIL, _em); } catch {} }

    if (payload.email_hash) {
      const em = email || (await getCurrentEmail());
      const eh = await hashEmail(em);
      if (!eh) return { valid: false, reason: 'ایمیل حساب را وارد کنید' };
      if (String(eh).toLowerCase() !== String(payload.email_hash).toLowerCase()) {
        return { valid: false, reason: 'این لایسنس برای حساب دیگری صادر شده است' };
      }
    }

    const dev = await getDeviceId();
    if (payload.device_id && dev && String(payload.device_id) !== String(dev)) {
      return { valid: false, reason: 'این لایسنس برای دستگاه دیگری صادر شده است' };
    }

    const now = Date.now();
    if (payload.expires_at && new Date(payload.expires_at).getTime() < now) {
      return { valid: false, reason: 'لایسنس منقضی شده است' };
    }

    const localData: any = {
      user_id: '',
      expires_at: payload.expires_at || '',
      status: 'active',
      plan: payload.plan || 'pro',
    };
    localData._sig = _hashSig(localData);

    await AsyncStorage.setItem(LS_LICENSE_DATA, JSON.stringify(localData));
    await AsyncStorage.setItem(LS_LICENSE_TS, String(now));
    await AsyncStorage.setItem(LS_OFFLINE_CODE, raw);

    return { valid: true, payload };
  } catch (e: any) {
    return { valid: false, reason: e?.message || 'خطا در بررسی لایسنس' };
  }
}

export async function getStoredOfflineLicense(): Promise<{ valid: boolean; payload?: any }> {
  try {
    const code = await AsyncStorage.getItem(LS_OFFLINE_CODE);
    if (!code) return { valid: false };
    return await verifyOfflineLicense(code);
  } catch { return { valid: false }; }
}

export async function clearOfflineLicense(): Promise<void> {
  try { await AsyncStorage.removeItem(LS_OFFLINE_CODE); } catch {}
}
