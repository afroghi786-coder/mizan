import AsyncStorage from './lib.storage';
import * as Crypto from 'expo-crypto';
import { verifyOfflineLicense } from './lib.license.offline';

const PREFIX_CACHE = '@mizan_auth_cache_';
const LS_OFFLINE_CODE = '@mizan_offline_license_code';
const LS_OFFLINE_SESSION = '@mizan_offline_session';

function normEmail(e) { return String(e || '').trim().toLowerCase(); }
function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}
async function hashPass(salt, pass) {
  return await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, salt + '|' + pass);
}

export async function saveAuthCache(email, password, userId) {
  try {
    const em = normEmail(email);
    if (!em || !password) return;
    const saltBytes = await Crypto.getRandomBytesAsync(16);
    const salt = bytesToHex(saltBytes);
    const hash = await hashPass(salt, password);
    const data = { email: em, salt, hash, user_id: userId || '', created_at: Date.now() };
    await AsyncStorage.setItem(PREFIX_CACHE + em, JSON.stringify(data));
  } catch {}
}

export async function tryOfflineLogin(email, password) {
  try {
    const em = normEmail(email);
    if (!em) return { ok: false, reason: 'ایمیل معتبر وارد کنید' };
    if (!password || password.length < 6) return { ok: false, reason: 'رمز باید حداقل ۶ کاراکتر باشد' };

    const raw = await AsyncStorage.getItem(PREFIX_CACHE + em);
    if (raw) {
      const data = JSON.parse(raw);
      const hash = await hashPass(String(data.salt || ''), password);
      if (hash === data.hash) return { ok: true, email: em, user_id: data.user_id || '' };
      return { ok: false, reason: 'رمز عبور اشتباه است' };
    }

    const code = await AsyncStorage.getItem(LS_OFFLINE_CODE);
    if (!code) return { ok: false, reason: 'اولین ورود آفلاین نیاز به لایسنس آفلاین دارد' };
    const lic = await verifyOfflineLicense(code, em);
    if (!lic.valid) return { ok: false, reason: lic.reason || 'لایسنس آفلاین معتبر نیست' };

    const saltBytes = await Crypto.getRandomBytesAsync(16);
    const salt = bytesToHex(saltBytes);
    const hash = await hashPass(salt, password);
    const data = { email: em, salt, hash, user_id: 'local_' + em, created_at: Date.now(), pending_verification: true };
    await AsyncStorage.setItem(PREFIX_CACHE + em, JSON.stringify(data));
    return { ok: true, email: em, user_id: data.user_id };
  } catch (e) {
    return { ok: false, reason: (e && e.message) || 'خطا در ورود آفلاین' };
  }
}

export async function saveOfflineSession(email, userId) {
  try {
    const em = normEmail(email);
    if (!em) return;
    await AsyncStorage.setItem(LS_OFFLINE_SESSION, JSON.stringify({ email: em, user_id: userId || ('local_' + em), created_at: Date.now() }));
  } catch {}
}
export async function getOfflineSession() {
  try {
    const raw = await AsyncStorage.getItem(LS_OFFLINE_SESSION);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || !d.email) return null;
    return { email: String(d.email), user_id: String(d.user_id || ('local_' + d.email)) };
  } catch { return null; }
}
export async function clearOfflineSession() {
  try { await AsyncStorage.removeItem(LS_OFFLINE_SESSION); } catch {}
}
