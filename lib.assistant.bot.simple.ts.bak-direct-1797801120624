import AsyncStorage from './lib.storage';
import { Platform } from 'react-native';
import {
  getProducts,
  generateInvoiceNumber,
  generateCustomerCode,
  findCustomerByPhoneOffline,
} from './lib.offline';
import { getBotConfig, issueAssistantInvoice } from './lib.assistant';

const RUBIKA_BASE = Platform.OS === 'web'
  ? 'https://mizan-rubika-proxy.mizan1740.workers.dev'
  : 'https://botapi.rubika.ir/v3';

const K_OFFSET = '@mizan_bot_offset';
const K_KEYS = '@mizan_bot_keypad_map';
const K_CART = (id: string) => '@mizan_bot_cart_' + id;
const K_STATE = (id: string) => '@mizan_bot_state_' + id;
const K_LASTINV = (id: string) => '@mizan_bot_lastinv_' + id;
const K_PROFILE = (id: string) => '@mizan_bot_profile_' + id;
async function getProfile(id: string): Promise<any> {
  try { const r = await AsyncStorage.getItem(K_PROFILE(id)); return r ? JSON.parse(r) : {}; } catch { return {}; }
}
async function saveProfile(id: string, info: any): Promise<void> {
  try { await AsyncStorage.setItem(K_PROFILE(id), JSON.stringify(info || {})); } catch {}
}
async function saveLastInvInfo(id: string, info: any): Promise<void> {
  try { await AsyncStorage.setItem(K_LASTINV(id), JSON.stringify(info || {})); } catch {}
}
async function getLastInvInfo(id: string): Promise<any> {
  try {
    const r = await AsyncStorage.getItem(K_LASTINV(id));
    return r ? JSON.parse(r) : null;
  } catch { return null; }
}
const K_PAYMENTS = '@mizan_bot_payments';
const K_CHAT_RUBIKA = (chatId: string) => '@mizan_chat_rubika_' + chatId;
const K_UNREAD_RUBIKA = (chatId: string) => '@mizan_unread_rubika_' + chatId;

function fmt(n: number): string { return Number(n || 0).toLocaleString('en-US'); }
function normText(s: string): string { return String(s || '').trim(); }
function toLatin(s: string): string {
  const map: Record<string, string> = { '۰': '0','۱': '1','۲': '2','۳': '3','۴': '4','۵': '5','۶': '6','۷': '7','۸': '8','۹': '9' };
  let out = '';
  for (const ch of String(s || '')) out += (map[ch] || ch);
  return out;
}
function dig(s: string): string { return toLatin(String(s || '')).replace(/[^0-9]/g, ''); }
function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

const __mizanNetState = (() => {
  const g: any = globalThis as any;
  if (!g.__mizanNetState) {
    g.__mizanNetState = { online: true, failCount: 0, lastSuccess: Date.now(), lastFail: 0 };
  }
  return g.__mizanNetState;
})();

async function api(token: string, method: string, body: any): Promise<{ ok: boolean; status?: string; data?: any }> {
  const __timeoutMs = (method === 'getUpdates' ? 20000 : 15000); // [GETUPDATES_TIMEOUT_LOW]
  const __r: any = await Promise.race([
    __apiImpl(token, method, body),
    new Promise<any>((res) => setTimeout(() => res({ ok: false, status: 'TIMEOUT' }), __timeoutMs)),
  ]);
  try {
    if (__r && __r.ok) {
      __mizanNetState.online = true;
      __mizanNetState.failCount = 0;
      __mizanNetState.lastSuccess = Date.now();
    } else if (__r && (__r.status === 'NET' || __r.status === 'TIMEOUT')) {
      __mizanNetState.failCount++;
      __mizanNetState.lastFail = Date.now();
      if (__mizanNetState.failCount >= 3) __mizanNetState.online = false;
    }
  } catch {}
  return __r;
}

async function __apiImpl(token: string, method: string, body: any): Promise<{ ok: boolean; status?: string; data?: any }> {
  try {
    const url = RUBIKA_BASE + '/' + token + '/' + method;
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const txt = await res.text();
    let data: any = null;
    try { data = JSON.parse(txt); } catch {}
    if (!res.ok) return { ok: false, status: 'HTTP_' + res.status, data };
    const okFlag = data && (data.ok === true || data.status === 'OK' || data.status === 'ok');
    return { ok: !!okFlag, status: String((data && data.status) || (okFlag ? 'OK' : 'ERR')), data };
  } catch (e: any) {
    return { ok: false, status: 'NET', data: { error: String(e && e.message || e) } };
  }
}

/* ---------------- صف ارسال سریال ---------------- */
const _minGap = 3000;
let _lastSendAt = 0;
let _sendChain: Promise<any> = Promise.resolve();

let __enqActive = 0;
const __enqMax = 2;
let __enqNextSlot = 0;
const __enqQueue: Array<() => void> = [];

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = async () => {
      __enqActive++;
      try {
        const now = Date.now();
        const wait = Math.max(0, __enqNextSlot - now);
        __enqNextSlot = now + wait + 500;
        if (wait > 0) await sleep(wait);
        const r = await job();
        resolve(r);
      } catch (e) {
        reject(e);
      } finally {
        __enqActive--;
        const next = __enqQueue.shift();
        if (next) next();
      }
    };
    if (__enqActive < __enqMax) run();
    else __enqQueue.push(run);
  });
}

/* ---------------- نقشه دکمه‌ها ---------------- */
const _keyLabels = new Map<string, string>();
let _keyLoaded = false;

async function loadKeys(): Promise<void> {
  if (_keyLoaded) return;
  _keyLoaded = true;
  try {
    const raw = await AsyncStorage.getItem(K_KEYS);
    const obj = raw ? JSON.parse(raw) : null;
    if (obj && typeof obj === 'object') for (const k of Object.keys(obj)) _keyLabels.set(k, String(obj[k]));
  } catch {}
}

function kpId(label: string): string {
  let h = 0; const s = String(label);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return 'k' + h.toString(36);
}

function rememberKey(id: string, label: string): void {
  if (_keyLabels.get(id) === label) return;
  _keyLabels.set(id, label);
  const obj: any = {};
  for (const [k, v] of _keyLabels) obj[k] = v;
  AsyncStorage.setItem(K_KEYS, JSON.stringify(obj)).catch(() => {});
}

/* ---------------- ارسال پیام (کیبورد برای APK) ---------------- */
const _lastKpHash = new Map<string, string>();

async function botSend(token: string, chatId: string, text: string, keypad?: any, replyId?: string): Promise<string> {
  return enqueue(async () => {
    await loadKeys();

    if (!(globalThis as any).__mzBaseLogged) {
      (globalThis as any).__mzBaseLogged = true;
      console.log('[BOT_PLATFORM]', Platform.OS, RUBIKA_BASE);
    }

    const now = Date.now();
    const fireAt = Math.max(now, _lastSendAt + _minGap);
    _lastSendAt = fireAt;
    if (fireAt > now) await sleep(fireAt - now);

    const safeText = String(text || '').trim() || '—';
    let __sentWithKp = false;
    let __pendingKpHash = '';

    const buildBody = (withKeypad: boolean) => {
      __sentWithKp = false;
      __pendingKpHash = '';
      const body: any = { chat_id: chatId, text: safeText };
      if (replyId) body.reply_to_message_id = String(replyId);
      if (withKeypad && keypad && Array.isArray(keypad.rows)) {
        const rows = keypad.rows.map((r: any) => {
          const btns = (Array.isArray(r.buttons) ? r.buttons : [])
            .map((b: any) => {
              const label = String(b.button_text || b.text || '').trim().slice(0, 30);
              if (!label) return null;
              const id = kpId(label);
              rememberKey(id, label);
              // ✅ اصلاح: text به جای button_text، بدون type
              return { id: 'b' + Math.random().toString(36).slice(2, 8), type: 'Simple', button_text: label };
            })
            .filter(Boolean);
          return btns.length ? { buttons: btns } : null;
        }).filter(Boolean);

        if (rows.length) {
          // ✅ اصلاح: فقط rows، بدون resize_keyboard و on_time_keyboard
          const __hash = JSON.stringify(rows);
          const __prev = _lastKpHash.get(chatId) || '';
          if (__hash !== __prev) {
            body.chat_keypad = { rows, resize_keyboard: true, on_time_keyboard: false };
            body.chat_keypad_type = 'New';
            __sentWithKp = true;
            __pendingKpHash = __hash;
          }
        }
      }
      return body;
    };

    const withKp = buildBody(true);
    if (withKp.chat_keypad) {
      console.log('[BOT_KP_BODY]', JSON.stringify(withKp.chat_keypad).substring(0, 220));
    }

    let r = await api(token, 'sendMessage', withKp);

    if (!r.ok && r.status === 'INVALID_INPUT' && withKp.chat_keypad) {
      console.log('[BOT_KP_ERR]', JSON.stringify(r.data || {}).substring(0, 250));
      await sleep(2000);
      _lastSendAt = Date.now();
      r = await api(token, 'sendMessage', buildBody(false));
    }

    let tries = 0;
    while (!r.ok && r.status === 'TOO_REQUESTS' && tries < 2) {
      tries++;
      await sleep(5000 * tries);
      _lastSendAt = Date.now();
      r = await api(token, 'sendMessage', buildBody(false));
    }

    if (!r.ok) { console.log('[BOT_SEND_FAIL]', r.status); return ''; }
    if (__sentWithKp && __pendingKpHash) _lastKpHash.set(chatId, __pendingKpHash);

    const d: any = r.data || {};
    const msgId = String(d.message_id || (d.data && d.data.message_id) || (d.result && d.result.message_id) || '');
    console.log('[BOT_SENT_OK]', chatId.substring(0, 15), r.status === 'OK' ? '(sent)' : '(fallback plain)');
      const __msgId = String(r.data?.message_id || r.data?.data?.message_id || r.data?.result?.message_id || '');
      console.log('[BOT_SEND_MSGID]', { msgId: __msgId, keys: Object.keys(r.data || {}), preview: JSON.stringify(r.data || {}).substring(0, 200) });
      return __msgId;
  });
}

/* ---------------- حافظه سبد و وضعیت ---------------- */
async function getCart(id: string): Promise<any[]> {
  try { const raw = await AsyncStorage.getItem(K_CART(id)); const a = raw ? JSON.parse(raw) : []; return Array.isArray(a) ? a : []; } catch { return []; }
}
async function setCart(id: string, c: any[]): Promise<void> { try { await AsyncStorage.setItem(K_CART(id), JSON.stringify(c || [])); } catch {} }
async function getState(id: string): Promise<any> { try { const raw = await AsyncStorage.getItem(K_STATE(id)); return raw ? JSON.parse(raw) : null; } catch { return null; } }
async function setState(id: string, s: any): Promise<void> { try { await AsyncStorage.setItem(K_STATE(id), JSON.stringify(s || {})); } catch {} }
async function clearState(id: string): Promise<void> { try { await AsyncStorage.removeItem(K_STATE(id)); } catch {} }

const B_HOME = '🏠 منوی اصلی';
const B_BACK = '🔙 بازگشت';
const B_CART = '🛒 سبد خرید';
const B_LIST = '📦 لیست محصولات';
const B_FORM = '🧾 فرم سفارش';
const B_DONE = '✅ ثبت نهایی خرید';
const B_CANCEL = '❌ لغو';
const B_PAYMENT = '💰 واریزی';

function row(...texts: string[]) { return { buttons: texts.map(t => ({ button_text: String(t) })) }; }

/* ---------------- منوها ---------------- */
async function showMenu(t: string, id: string) {
  await botSend(t, id,
    '👋 خوش آمدید\n\nاز منوی زیر یک گزینه را انتخاب کنید:\n• لیست محصولات\n• فرم سفارش\n• سبد خرید\n• واریزی',
    { rows: [row(B_LIST), row(B_FORM), row(B_CART), row(B_PAYMENT)] }
  );
}

async function showList(t: string, id: string, page: number) {
  let prods: any[] = [];
  try { prods = (await getProducts()) || []; } catch {}
  if (!prods.length) { await botSend(t, id, '📦 هیچ محصولی ثبت نشده. ابتدا از «مدیریت > منابع > کالاها» محصول اضافه کنید.', { rows: [row(B_HOME)] }); return; }
  const per = 4;
  const totalPages = Math.max(1, Math.ceil(prods.length / per));
  let pg = Number(page || 1); if (pg < 1) pg = 1; if (pg > totalPages) pg = totalPages;
  const slice = prods.slice((pg - 1) * per, (pg - 1) * per + per);
  let text = '🛍️ لیست محصولات (صفحه ' + pg + ' از ' + totalPages + ')\n\n';
  slice.forEach((x, i) => { text += (i + 1) + '. ' + (x.name || '—') + '\n   کد ' + x.code + ' — ' + fmt(x.price) + ' افغانی\n\n'; });
  text += 'شماره محصول را بفرستید یا کد را تایپ کنید.';
  const rows: any[] = [{ buttons: slice.map((_x, i) => ({ button_text: String(i + 1) })) }];
  const nav: string[] = []; if (pg > 1) nav.push('⬅️ قبلی'); if (pg < totalPages) nav.push('بعدی ➡️');
  if (nav.length) rows.push({ buttons: nav.map(x => ({ button_text: x })) });
  rows.push(row(B_CART)); rows.push(row(B_HOME));
  await setState(id, { step: 'list', page: pg, codes: slice.map(x => String(x.code)) });
  await botSend(t, id, text, { rows });
}

async function showCart(t: string, id: string) {
  const c = await getCart(id);
  if (!c.length) { await botSend(t, id, '🛒 سبد خرید شما خالی است.\nبرای افزودن، «لیست محصولات» را بزنید.', { rows: [row(B_LIST), row(B_HOME)] }); return; }
  let tot = 0; let text = '🛒 سبد خرید شما:\n\n';
  c.forEach((it: any, i: number) => { const s = Number(it.price || 0) * Number(it.qty || 0); tot += s; text += (i + 1) + '. ' + it.name + '\n   × ' + it.qty + ' = ' + fmt(s) + ' افغانی\n\n'; });
  text += '💰 جمع: ' + fmt(tot) + ' افغانی';
  const rows: any[] = c.map((_x, i) => row('🗑️ حذف ' + (i + 1)));
  rows.push(row(B_DONE)); rows.push(row(B_LIST, B_HOME));
  await botSend(t, id, text, { rows });
}

async function askQty(t: string, id: string, name: string, price: number) {
  await botSend(t, id, '✅ ' + name + '\n💰 ' + fmt(price) + ' افغانی\n\nتعداد مورد نظر را انتخاب یا وارد کنید (برای لغو: 0)',
    { rows: [row('1', '2', '3'), row('0'), row(B_BACK)] });
}

async function addAndNext(t: string, id: string, code: string, name: string, price: number, qty: number) {
  const c = await getCart(id);
  const ex = c.find(x => String(x.code) === String(code));
  const q = Number(qty) || 0;
  if (ex) ex.qty = (Number(ex.qty) || 0) + q;
  else c.push({ code, name, price: Number(price || 0), qty: q });
  await setCart(id, c);
  const tot = c.reduce((s, it) => s + Number(it.price || 0) * Number(it.qty || 0), 0);
  await clearState(id);
  await botSend(t, id, '✅ افزوده شد: ' + name + ' × ' + q + '\n\n🛒 جمع سبد: ' + fmt(tot) + ' افغانی\n\nادامه انتخاب، سبد یا ثبت نهایی؟',
    { rows: [row(B_LIST), row(B_CART), row(B_DONE)] });
}

/* ---------------- صدور فاکتور ---------------- */
async function __mzCreateBotCustomerCode(phone: string, name: string, address: string, shipping: string): Promise<string> {
  const p = String(phone || '').replace(/[^0-9]/g, '');
  if (!p) return 'BOT_' + String(Date.now()).slice(-6);
  try {
    const offline: any = await import('./lib.offline');
    const parties = (await offline.getParties()) || [];
    const found = parties.find((x: any) => String(x.phone || '').replace(/[^0-9]/g, '') === p);
    if (found && (found.code || found.local_id)) {
      return String(found.code || found.local_id);
    }
    let maxNum = 0;
    for (const x of parties) {
      const m = String(x.code || '').match(/^BOT_(\d+)$/);
      if (m) { const n = parseInt(m[1], 10); if (n > maxNum) maxNum = n; }
    }
    const nextCode = 'BOT_' + String(maxNum + 1).padStart(4, '0');
    const party = { code: nextCode, name: name || '', phone: p, address: address || '', type: 'customer' };
    try {
      if (typeof offline.createParty === 'function') await offline.createParty(party);
      else if (typeof offline.addParty === 'function') await offline.addParty(party);
      else if (typeof offline.upsertParty === 'function') await offline.upsertParty(party);
    } catch {}
    return nextCode;
  } catch {
    return 'BOT_' + String(Date.now()).slice(-6);
  }
}

async function getCustomerPreviousBalanceLocal(customerCode: string, currentInvoiceNumber: string) {
  try {
    const { getLocal } = await import('./lib.offline');
    const code = String(customerCode || '').trim();
    if (!code) return { sales: 0, payments: 0, balance: 0, invoiceCount: 0 };

    // منبع ۱: all_sales_full (همان که فاکتور فروش جدید استفاده می‌کند)
    let allSales: any[] = [];
    try { allSales = (await getLocal<any[]>('all_sales_full')) || []; } catch {}
    if (!allSales.length) {
      try { allSales = (await getLocal<any[]>('all_sales_for_lookup')) || []; } catch {}
    }

    // منبع ۲: sales_grouped
    let grouped: any[] = [];
    try { grouped = (await getLocal<any[]>('sales_grouped')) || []; } catch {}

    // منبع ۳: صف
    let queue: any[] = [];
    try {
      const { getQueue } = await import('./lib.offline');
      queue = (await getQueue()) || [];
    } catch {}

    const byInvoice: Record<string, { sales: number; payments: number }> = {};

    for (const r of allSales) {
      const c = String(r.customer_code || r.customerCode || '').trim();
      if (c !== code) continue;
      const inv = String(r.invoice_number || r.invoice || '').trim();
      if (!inv) continue;
      if (currentInvoiceNumber && inv === String(currentInvoiceNumber).trim()) continue;
      const qty = Number(r.quantity) || 0;
      const price = Number(r.price_unit ?? r.priceUnit) || 0;
      const lineTotal = Number(r.total) || (qty * price);
      if (!byInvoice[inv]) byInvoice[inv] = { sales: 0, payments: 0 };
      byInvoice[inv].sales += lineTotal;
      byInvoice[inv].payments += Number(r.payment) || 0;
    }

    if (!Object.keys(byInvoice).length) {
      for (const g of grouped) {
        const c = String(g.customerCode || g.customer_code || g.code || '').trim();
        if (c !== code) continue;
        const inv = String(g.invoice || g.invoice_number || '').trim();
        if (!inv) continue;
        if (currentInvoiceNumber && inv === String(currentInvoiceNumber).trim()) continue;
        byInvoice[inv] = { sales: Number(g.total || 0) || 0, payments: Number(g.paid || 0) || 0 };
      }
    }

    for (const q of queue) {
      if (q.op !== 'createSale' || !q.payload) continue;
      const c = String(q.payload.customerCode || q.payload.customer_code || '').trim();
      if (c !== code) continue;
      const inv = String(q.payload.invoiceNumber || q.payload.invoice_number || '').trim();
      if (!inv) continue;
      if (currentInvoiceNumber && inv === String(currentInvoiceNumber).trim()) continue;
      if (!byInvoice[inv]) byInvoice[inv] = { sales: 0, payments: 0 };
      let s = 0;
      const items = q.payload.items || q.payload.rows || [];
      for (const it of items) {
        s += (Number(it.quantity) || 0) * (Number(it.priceUnit ?? it.price_unit) || 0);
      }
      byInvoice[inv].sales = Math.max(byInvoice[inv].sales, s);
      byInvoice[inv].payments = Math.max(byInvoice[inv].payments, Number(q.payload.paymentAmount) || 0);
    }

    let sales = 0, payments = 0, invoiceCount = 0;
    for (const inv of Object.keys(byInvoice)) {
      sales += byInvoice[inv].sales;
      payments += byInvoice[inv].payments;
      invoiceCount++;
    }
    return { sales, payments, balance: sales - payments, invoiceCount };
  } catch (e: any) {
    console.log('[SUMMARY_ERR]', e && e.message);
    return { sales: 0, payments: 0, balance: 0, invoiceCount: 0 };
  }
}

async function sendInvoiceImageA5(token: string, chatId: string, st: any, cc: string, inv: string, items: any[], tot: number, prev: any, captionOverride?: string) {
  try {
    console.log('[A5_SEND_START]', inv, 'to', chatId);
    const { requestInvoiceImage } = await import('./lib.invoice.capture');
    const rub = await import('./lib.assistant.rubika');
    const { getProducts } = await import('./lib.offline');
    const prods = await getProducts().catch(() => []);
    const imageItems = items.map((it: any) => {
      const p = (prods || []).find((x: any) => String(x.code) === String(it.code));
      const packSize = Number(p?.pack_size || p?.items_per_pack) || 1;
      return {
        modelCode: it.code,
        modelName: it.name,
        shelf: p?.shelf || '',
        quantity: it.qty,
        priceUnit: it.priceUnit,
        total: it.total,
        base_unit: p?.base_unit || 'جفت',
        pack_unit: p?.pack_unit || 'کارتن',
        pack_size: packSize,
      };
    });
    const imageData = {
      customer: { name: st.name || '', phone: st.phone || '', code: cc, address: st.address || '', shipping: st.shipping || '' },
      current: { invoiceNumber: inv, items: imageItems, sales: tot, payments: 0, balance: tot },
      previous: prev.balance ? { balance: prev.balance } : null,
      totals: { sales: tot, payments: 0, balance: tot + (prev.balance || 0) },
      timeString: new Date().toLocaleString('fa-IR'),
    };
    const uri = await Promise.race([requestInvoiceImage(imageData), new Promise<string>((resolve) => setTimeout(() => { console.log("[A5_RACE_TIMEOUT]"); resolve(""); }, 20000))]);
    console.log('[A5_CAPTURE_RESULT]', uri ? 'ok' : 'empty');
    if (!uri) return;
    const __caption = captionOverride || ('🧾 فاکتور ' + inv);
    const res = await rub.rubikaSendPhoto(token, chatId, uri, __caption);
    if (captionOverride && res && res.ok) {
      try { await __mirrorAdminMsgToMessengers(cc, captionOverride, String(res.message_id || ''), { isAdminCopy: true, invoiceNumber: inv, imageUri: uri }); } catch {}
    }
    console.log('[A5_SEND_RESULT]', res.ok, res.error || '');
    return res; // A5
  } catch (e: any) {
    console.log('[A5_SEND_ERR]', e && e.message);
  }
}

async function issueInv(t: string, id: string, st: any, cart: any[]) {
  if (!Array.isArray(cart) || !cart.length) {
    await botSend(t, id, '🛒 سبد خالی است.', { rows: [row(B_LIST), row(B_HOME)] });
    return;
  }

  const items = cart.map((it: any) => ({
    code: String(it.code),
    name: String(it.name),
    qty: Number(it.qty) || 0,
    priceUnit: Number(it.price) || 0,
    total: (Number(it.qty) || 0) * (Number(it.price) || 0),
  }));
  const tot = items.reduce((a, it) => a + it.total, 0);

  let cc = '';
  let __partyName = '';
  let __prev = { sales: 0, payments: 0, balance: 0 };

  try {
    const { lookupCustomerByPhone } = await import('./lib.offline');
    const found = await lookupCustomerByPhone(st.phone || '');
    if (found && (found.customer_code || found.code)) {
      cc = String(found.customer_code || found.code || '');
      __partyName = String(found.customer_name || found.name || '');
    }
    if (!cc) {
      const f2 = await findCustomerByPhoneOffline(st.phone || '');
      if (f2) cc = String(f2.customer_code || f2.code || '');
    }
    if (!cc) cc = await __mzCreateBotCustomerCode(st.phone || '', st.name || '', st.address || '', st.shipping || '');
    __prev = await getCustomerPreviousBalanceLocal(cc, '');
  } catch {
    cc = cc || ('BOT_' + String(Date.now()).slice(-6));
  }

  let inv = '';
  try { inv = await generateInvoiceNumber(true); } catch { inv = 'BOT' + String(new Date().getFullYear()).slice(-2) + String(new Date().getMonth() + 1).padStart(2, '0') + String(new Date().getDate()).padStart(2, '0') + '_1001'; }

  try {
    await issueAssistantInvoice({
      id: 'inv_' + Date.now(),
      invoice_number: inv,
      customer_name: String(st.name || ''),
      customer_phone: String(st.phone || ''),
      customer_address: String(st.address || ''),
      customer_shipping: String(st.shipping || ''),
      customer_code: cc,
      items,
      total_amount: tot,
      status: 'issued',
      created_at: new Date().toISOString(),
      source: 'rubika',
    });
  } catch (e: any) { console.log('[INV_ERR]', e && e.message); }
  // [ARCHITECTURE FIX] — createSale removed from issueInv
  // Invoice stored ONLY in assistant orders tab (status: issued)
  // Admin approves/transfers via AssistantHome → transferAssistantInvoice → createSale
  // Financial summary (getCustomerPreviousBalanceLocal) reads from main database (approved invoices only)

  try { await saveLastInvInfo(id, { invoice_number: inv, customer_code: cc, customer_name: st.name || '', phone: st.phone || '' }); } catch {}
  try {
    const __cmRaw = await AsyncStorage.getItem('@mizan_customer_chat_map');
    let __cm: any = __cmRaw ? JSON.parse(__cmRaw) : {};
    if (!__cm || typeof __cm !== 'object') __cm = {};
    __cm[String(cc)] = id;
    await AsyncStorage.setItem('@mizan_customer_chat_map', JSON.stringify(__cm));
  } catch {}

  const __sep = '━━━━━━━━━━━━━━━━━━━━';
  const __now = new Date();
  const __pad = (n: number) => String(n).padStart(2, '0');
  const __date = __now.getFullYear() + '/' + __pad(__now.getMonth() + 1) + '/' + __pad(__now.getDate()) + ' ' + __pad(__now.getHours()) + ':' + __pad(__now.getMinutes());

  let tx = '📄 فاکتور رسمی فروش میزان\n' + __sep + '\n';
  tx += '🔢 شماره: ' + inv + '\n';
  tx += '📅 تاریخ: ' + __date + '\n';
  tx += '👤 مشتری: ' + (st.name || __partyName || '-') + '\n';
  tx += '📞 تلفن: ' + (st.phone || '-') + '\n';
  if (st.address) tx += '📍 آدرس: ' + st.address + '\n';
  if (st.shipping) tx += '🚚 باربری: ' + st.shipping + '\n';
  tx += '🆔 کد مشتری: ' + cc + '\n';
  tx += __sep + '\n🧾 اقلام:\n';
  items.forEach((it, i) => {
    tx += (i + 1) + '. ' + it.name + ' (کد ' + it.code + ')\n   ' + it.qty + ' × ' + fmt(it.priceUnit) + ' = ' + fmt(it.total) + ' افغانی\n';
  });
  tx += __sep + '\n';
  tx += '💰 جمع این فاکتور: ' + fmt(tot) + ' افغانی\n';
  tx += '📊 فروش قبلی: ' + fmt(__prev.sales) + ' افغانی (' + (__prev.invoiceCount || 0) + ' فاکتور)\n';
  tx += '💳 پرداخت قبلی: ' + fmt(__prev.payments) + ' افغانی\n';
  tx += '📉 بدهی قبلی: ' + fmt(__prev.balance) + ' افغانی\n';
  tx += '💵 جمع قابل پرداخت: ' + fmt(__prev.balance + tot) + ' افغانی\n';
  tx += __sep + '\n💡 برای ثبت واریز، دکمه «💰 واریزی» را بزنید.';

  // [REMOVED] فاکتور متنی — فقط A5 تصویری

  // [REMOVED] بلاک ۱ A5 تکراری


  // [REMOVED] بلاک ۲ A5 تکراری

  // [SUMMARY] محاسبه خلاصه مالی دقیق از sales_grouped + K_ASSISTANT_INVOICES (بدون تکرار)
  try {
    const { getSalesGrouped } = await import('./lib.offline');
    const __grouped = (await getSalesGrouped()) || [];
    let __ainvList: any[] = [];
    try {
      const __ainvRaw = await AsyncStorage.getItem('@mizan_assistant_invoices');
      __ainvList = __ainvRaw ? JSON.parse(__ainvRaw) : [];
    } catch {}
    const __seenInv = new Set<string>();
    let __totalSales = 0, __totalPaid = 0;
    for (const __g of __grouped) {
      if (String(__g.customerCode || '') !== String(cc)) continue;
      const __invKey = String(__g.invoice || '') + '|' + String(__g.customerCode || '') + '|' + String(__g.total || 0);
      if (__seenInv.has(__invKey)) continue;
      __seenInv.add(__invKey);
      __totalSales += Number(__g.total || 0);
      __totalPaid += Number(__g.payment || 0);
    }
    for (const __a of __ainvList) {
      if (String(__a.customer_code || '') !== String(cc)) continue;
      if (Number(__a.paid || 0) <= 0) continue;
      const __invKey = String(__a.invoice_number || '') + '|' + String(__a.customer_code || '') + '|' + String(__a.total || 0);
      if (__seenInv.has(__invKey)) continue;
      __seenInv.add(__invKey);
      __totalPaid += Number(__a.paid || 0);
    }
    __prev = { sales: Number(__totalSales) || 0, payments: Number(__totalPaid) || 0, balance: (Number(__totalSales) || 0) - (Number(__totalPaid) || 0) };
  } catch (e: any) { console.log('[SUMMARY_ERR]', e && e.message); }
  try { await sendInvoiceImageA5(t, id, st, cc, inv, items, tot, __prev || {}); } catch (e: any) { console.log('[A5_CALL_ERR]', e && e.message); }
  try {
    const cfgA5 = await getBotConfig();
    const admA5 = String((cfgA5 && cfgA5.rubika_admin_chat_id) || '').trim();
    if (admA5 && admA5 !== id) { const __admCaption = '📬 فاکتور جدید از مشتری: ' + (st.name || '-') + '\n🆔 کد مشتری: ' + cc + '\n🧾 شماره فاکتور: ' + inv + '\n💳 بدهی فعلی: ' + fmt(tot + (__prev?.balance || 0)) + ' افغانی';
    const __a5Res = await sendInvoiceImageA5(t, admA5, st, cc, inv, items, tot, __prev || {}, __admCaption);
    console.log('[A5_ADMIN_RESULT]', JSON.stringify(__a5Res || {}).substring(0, 500)); if (__a5Res && __a5Res.message_id) { try { const __cur = (await getLastInvInfo(id)) || {}; await saveLastInvInfo(id, { ...__cur, invoice_number: inv, customer_code: cc, customer_name: st.name || '', phone: st.phone || '', admin_message_id: __a5Res.message_id }); } catch {} try { const __mapRaw = await AsyncStorage.getItem('@mizan_admin_msg_map'); let __map: any = __mapRaw ? JSON.parse(__mapRaw) : {}; if (!__map || typeof __map !== 'object') __map = {}; __map[String(__a5Res.message_id)] = id; await AsyncStorage.setItem('@mizan_admin_msg_map', JSON.stringify(__map)); } catch {} } }
  } catch {}


  // [CUSTOMER_CONFIRM] after both A5s
  try {
    const __totalPayable = tot + (__prev?.balance || 0);
    await botSend(t, id, '✅ سفارش شما با موفقیت ثبت شد!\n\n🆔 کد مشتری شما: ' + cc + '\n💳 وضعیت حساب شما: ' + fmt(__totalPayable) + ' افغانی\n\n📱 برای تسویه حساب، فرم واریزی را پر کنید یا پیامک تراکنش را ارسال کنید.', { rows: [row(B_PAYMENT), row(B_HOME)] });
  } catch (e: any) { console.log('[ORDER_CONFIRM_ERR]', e && e.message); }

  // [REMOVED] بلاک ۳ A5 (sendA5) — تکراری
}

/* ---------------- فرم واریزی ---------------- */
async function showPaymentForm(t: string, id: string) {
  const last = await getLastInvInfo(id);
  const p = await getProfile(id);
  const inv = (last && last.invoice_number) || '';
  const cc = (last && last.customer_code) || '';
  const nm = (last && last.customer_name) || (p && p.name) || '';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  let dateStr = '';
  try {
    dateStr = now.toLocaleString('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(/[\.،]/g, '/');
  } catch {
    dateStr = now.getFullYear() + '/' + pad(now.getMonth() + 1) + '/' + pad(now.getDate()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
  }
  const sep = '━━━━━━━━━━━━━━━━━━';
  const lines = [
    '💰 فرم ثبت واریز', sep,
    'شماره فاکتور: ' + inv,
    'کد مشتری: ' + cc,
    'نام مشتری: ' + nm,
    sep,
    'مبلغ پرداختی:',
    'تاریخ واریز: ' + dateStr,
    'نام بانک:',
    'شماره حساب:',
    'صاحب حساب:',
    sep,
    'تاریخ را در صورت نیاز ویرایش کنید، سپس مبلغ، بانک، شماره حساب و صاحب حساب را پر کنید.'
  ];
  await botSend(t, id, lines.join('\n'), { rows: [row(B_CANCEL), row(B_HOME)] });
}

function parsePaymentForm(rawText: string) {
  const lines = String(rawText || '').split(/\r?\n/);
  const info = {
    amount: '',
    date: '',
    bank: '',
    accountHolder: '',
    accountNumber: '',
    invoiceNumber: '',
    customerCode: ''
  };
  for (const line of lines) {
    const t = line.trim();
    if (!t || /^[-=]+$/.test(t) || t.startsWith('💰') || t.startsWith('فرم را')) continue;
    let m: any;
    if ((m = t.match(/^مبلغ(?:\s*پرداختی)?\s*[:：]\s*(.*)$/))) { info.amount = dig(m[1]); continue; }
    if ((m = t.match(/^تاریخ(?:\s*واریز)?(?:\s*\([^)]*\))?\s*[:：]\s*(.*)$/))) { info.date = m[1].trim(); continue; }
    if ((m = t.match(/^نام بانک\s*[:：]\s*(.*)$/))) { info.bank = m[1].trim(); continue; }
    if ((m = t.match(/^صاحب حساب\s*[:：]\s*(.*)$/))) { info.accountHolder = m[1].trim(); continue; }
    if ((m = t.match(/^شماره حساب\s*[:：]\s*(.*)$/))) { info.accountNumber = m[1].trim(); continue; }
    if ((m = t.match(/^شماره فاکتور\s*[:：]\s*(.*)$/))) { info.invoiceNumber = m[1].trim(); continue; }
    if ((m = t.match(/^کد مشتری\s*[:：]\s*(.*)$/))) { info.customerCode = m[1].trim(); continue; }
  }
  return info;
}

function __extractPaymentFreeText(text: string) {
  try {
    const raw = String(text || '').trim();
    if (!raw) return { amount: '', bank: '', accountHolder: '' };
    const latin = toLatin(raw);
    const matches = latin.match(/\b\d{4,10}\b/g) || [];
    const filtered = matches.filter((n: string) => !n.startsWith('0'));
    const amount = filtered.length ? filtered.reduce((a: string, b: string) => Number(a) > Number(b) ? a : b) : '';
    if (!amount) return { amount: '', bank: '', accountHolder: '' };
    const persianAmount = amount.replace(/\d/g, (d: string) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
    let rest = raw.replace(new RegExp(amount, 'g'), ' ').replace(new RegExp(persianAmount, 'g'), ' ');
    rest = rest.replace(/(تایید|شد|واریز|به|بانک|صاحب|حساب|ریال|تومان|افغانی|:)/g, ' ');
    rest = rest.replace(/\s+/g, ' ').trim();
    const words = rest.split(' ').filter(Boolean);
    const bank = words.length >= 1 ? words[0] : '';
    const accountHolder = words.length >= 2 ? words.slice(1).join(' ') : '';
    return { amount, bank, accountHolder };
  } catch {
    return { amount: '', bank: '', accountHolder: '' };
  }
}

function __playMessengerSound(): void {
  try {
    const g: any = globalThis as any;
    if (typeof g !== 'undefined' && (g.AudioContext || g.webkitAudioContext)) {
      const AC = g.AudioContext || g.webkitAudioContext;
      const ctx = new AC();
      const now = ctx.currentTime;
      const __tone = (freq: number, start: number, dur: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.2, start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur);
      };
      __tone(1047, now, 0.14);
      __tone(1319, now + 0.14, 0.18);
      return;
    }
    if (typeof navigator !== 'undefined' && (navigator as any).vibrate) {
      (navigator as any).vibrate([80, 50, 80]);
    }
  } catch {}
}

async function __mirrorAdminMsgToMessengers(customerCode: string, text: string, msgId: string, extra?: any) {
  try {
    const cc = String(customerCode || '').trim();
    if (!cc) return;
    const key = '@mizan_chat_rubika_' + cc;
    const raw = await AsyncStorage.getItem(key);
    let list: any[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) list = [];
    list.push({ from: (extra && (extra as any).from) || 'admin', text, msgId: msgId || '', ts: Date.now(), ...(extra || {}) });
    if (extra && (extra as any).from === 'customer') {
      try {
        const __uk = '@mizan_unread_rubika_' + cc;
        const __curU = Number(await AsyncStorage.getItem(__uk) || 0) || 0;
        await AsyncStorage.setItem(__uk, String(__curU + 1));
      } catch {}
    }
    if (extra && (extra as any).from === 'customer') {
      try { __playMessengerSound(); } catch {}
    }
    await AsyncStorage.setItem(key, JSON.stringify(list));
  } catch (e: any) { console.log('[MIRROR_ERR]', e && e.message); }
}

async function savePayment(t: string, id: string, payment: any) {
  if (!payment.amount || payment.amount.length < 3) {
    await botSend(t, id, '⚠️ مبلغ نامعتبر است.\nفرم را دوباره پر کنید.', { rows: [row(B_PAYMENT), row(B_CANCEL), row(B_HOME)] });
    return;
  }
  if (!payment.invoiceNumber) {
    await botSend(t, id, '⚠️ شماره فاکتور الزامی است.\nفرم را دوباره پر کنید.', { rows: [row(B_PAYMENT), row(B_CANCEL), row(B_HOME)] });
    return;
  }
  if (!payment.date || !String(payment.date).trim()) {
    const __n = new Date();
    const __p = (n: number) => String(n).padStart(2, '0');
    payment.date = __n.getFullYear() + '/' + __p(__n.getMonth() + 1) + '/' + __p(__n.getDate()) + ' ' + __p(__n.getHours()) + ':' + __p(__n.getMinutes()) + ':' + __p(__n.getSeconds());
  }

  // بارگذاری لیست واریزها
  let payments: any[] = [];
  try {
    const raw = await AsyncStorage.getItem(K_PAYMENTS);
    payments = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(payments)) payments = [];
  } catch { payments = []; }

  const record = {
    id: 'PAY-' + Date.now(),
    chatId: id,
    amount: payment.amount,
    date: payment.date,
    bank: payment.bank,
    accountHolder: payment.accountHolder,
    accountNumber: payment.accountNumber || '',
    invoiceNumber: payment.invoiceNumber,
    customerCode: payment.customerCode,
    recordedAt: new Date().toISOString()
  };
  payments.push(record);

  try { await AsyncStorage.setItem(K_PAYMENTS, JSON.stringify(payments)); } catch {}

  // ذخیره روی فاکتور نیز (اگر فاکتور در حافظه باشد)
  try {
    const invKey = '@mizan_invoice_' + payment.invoiceNumber;
    const invRaw = await AsyncStorage.getItem(invKey);
    if (invRaw) {
      const inv = JSON.parse(invRaw);
      inv.payments = inv.payments || [];
      inv.payments.push(record);
      await AsyncStorage.setItem(invKey, JSON.stringify(inv));
    }
  } catch {}

  const msg = [
    '✅ واریز با موفقیت ثبت شد',
    '---------------------------------------',
    '💰 مبلغ: ' + Number(payment.amount).toLocaleString() + ' افغانی',
    '📅 تاریخ: ' + payment.date,
    '🏦 بانک: ' + (payment.bank || '-'),
    '👤 صاحب حساب: ' + (payment.accountHolder || '-'),
    '🔢 شماره فاکتور: ' + payment.invoiceNumber,
    '🆔 کد مشتری: ' + (payment.customerCode || '-'),
    '---------------------------------------',
    '📱 واریزی شما به حسابدار ارسال شد. بعد از تأیید به شما اطلاع داده خواهد شد.'
  ].join('\n');

  await clearState(id);
  await botSend(t, id, msg, { rows: [row(B_HOME)] });

  // اطلاع به ادمین
  try {
    const cfg = await getBotConfig();
    const adm = String((cfg && cfg.rubika_admin_chat_id) || '').trim();
    if (adm && adm !== id) {
      const __last = await getLastInvInfo(id);
      const __replyId = (__last && (__last as any).admin_message_id) ? (__last as any).admin_message_id : undefined;
      console.log('[PAYMENT_REPLY_DEBUG]', { replyId: __replyId, hasLast: !!__last, adminMsgId: __last?.admin_message_id, customerChatId: id });
      const __admMsg = msg.replace('📱 واریزی شما به حسابدار ارسال شد. بعد از تأیید به شما اطلاع داده خواهد شد.', '').trim();
      const __payMsgId = await botSend(t, adm, '💰 واریز جدید:\n\n' + __admMsg + '\n\n📌 لطفاً برای تأیید، روی همین پیام یا فاکتور ریپلای کنید.', undefined, __replyId);
      console.log('[PAYMENT_SENT_TO_ADMIN]', { payMsgId: __payMsgId, replyId: __replyId, customerChatId: id });
      try {
        if (__payMsgId && String(__payMsgId).trim()) {
          const __mapRaw = await AsyncStorage.getItem('@mizan_admin_msg_map');
          let __map: any = __mapRaw ? JSON.parse(__mapRaw) : {};
          if (!__map || typeof __map !== 'object') __map = {};
          __map[String(__payMsgId)] = id;
          await AsyncStorage.setItem('@mizan_admin_msg_map', JSON.stringify(__map));
          console.log('[PAYMENT_MAP_SAVED]', String(__payMsgId), '→', id);
          try {
            const __lastForMirror = await getLastInvInfo(id);
            const __ccForMirror = String(__lastForMirror?.customer_code || '').trim();
            if (__ccForMirror) {
              await __mirrorAdminMsgToMessengers(__ccForMirror, '💰 واریز جدید:\n\n' + msg + '\n\n📌 لطفاً برای تأیید، روی همین پیام یا فاکتور ریپلای کنید.', String(__payMsgId), { isPaymentNotif: true });
            }
          } catch {}
        } else {
          console.log('[PAYMENT_MAP_SKIP] botSend returned empty message_id');
        }
      } catch (e: any) { console.log('[PAYMENT_MAP_ERR]', e && e.message); }
    }
  } catch {}
}

/* ---------------- قفل و ضدتکرار ---------------- */
const _mzLock = new Map<string, Promise<void>>();
const _mzSeen = new Map<string, number>();

function _mzSeenOnce(msgId: string, chatId: string, txt: string): boolean {
  const now = Date.now();
  for (const [k, ts] of _mzSeen) if (now - ts > 120000) _mzSeen.delete(k);
  const key = String(chatId) + '::' + String(msgId || txt || '').trim();
  if (_mzSeen.has(key)) return true;
  _mzSeen.set(key, now);
  return false;
}

async function _mzRun(id: string, fn: () => Promise<void>): Promise<void> {
  const key = String(id);
  while (_mzLock.has(key)) { try { await _mzLock.get(key); } catch {} }
  let rel: () => void = () => {};
  const pr = new Promise<void>(r => { rel = r; });
  _mzLock.set(key, pr);
  try { await fn(); } finally { _mzLock.delete(key); rel(); }
}

/* ---------------- فرم سفارش ---------------- */
function _mzUnits(prods: any[], cfg: any) {
  const mode = (cfg && cfg.order_mode) || 'both';
  const sample = Array.isArray(prods) ? prods.find(x => x && (x.pack_unit || x.base_unit || x.uom_label)) : null;
  return {
    mode,
    packLabel: String((sample && (sample.pack_unit || sample.uom_label)) || 'بسته').trim() || 'بسته',
    baseLabel: String((sample && (sample.base_unit || sample.unit_name)) || 'پایه').trim() || 'پایه',
    showPack: mode === 'carton' || mode === 'both',
    showBase: mode === 'pair' || mode === 'both',
  };
}

async function _mzForm(prods, cfg, cartItems, chatId) {
  const u = _mzUnits(prods, cfg);
  const arr = Array.isArray(cartItems) ? cartItems : [];
  const p = chatId ? await getProfile(chatId) : {};
  const padN = (v, w) => { let s = String(v || ''); while (s.length < w) s = ' ' + s; return s.slice(-w); };
  const padT = (v, w) => { let s = String(v || ''); while (s.length < w) s = s + ' '; return s.slice(0, w); };
  const hdr = ['ردیف', 'کد مدل'];
  if (u.showPack) hdr.push(u.packLabel);
  if (u.showBase) hdr.push(u.baseLabel);
  const head = hdr.join('|');
  const sep = '─'.repeat(Math.max(24, head.length + 4));
  let rows = '';
  for (let i = 1; i <= 8; i++) {
    const ci = arr[i - 1];
    const cells = [padN(String(i), 5), padT(ci && ci.code ? String(ci.code) : '', 10)];
    if (u.showPack) cells.push(padN(ci && ci.qty ? String(ci.qty) : '', 6));
    if (u.showBase) cells.push(padN('', 6));
    rows += cells.join(' | ') + '\n';
  }
  return ['⚖️ میزان — فرم سفارش', sep,
    'نام: ' + (p.name || ''), 'تلفن: ' + (p.phone || ''),
    'آدرس: ' + (p.address || ''), 'باربری: ' + (p.shipping || ''),
    sep, head, sep, rows.trimEnd(), sep,
    '(فقط ردیف‌های لازم را پر کنید — ردیف‌های خالی را حذف نکنید)'].join('\n');
}

function _mzParse(rawText: string, prods: any[], cfg: any) {
  const u = _mzUnits(prods, cfg);
  const lines = String(rawText || '').split(/\r?\n/);
  const info = { name: '', phone: '', address: '', shipping: '', note: '' };
  const items: any[] = [];
  for (const line of lines) {
    const t = line.trim(); if (!t || /^[-=]+$/.test(t)) continue;
    let m: any;
    if ((m = t.match(/^نام\s*[:：]\s*(.*)$/))) { info.name = m[1].trim(); continue; }
    if ((m = t.match(/^تلفن\s*[:：]\s*(.*)$/))) { info.phone = m[1].trim(); continue; }
    if ((m = t.match(/^آدرس\s*[:：]\s*(.*)$/))) { info.address = m[1].trim(); continue; }
    if ((m = t.match(/^باربری\s*[:：]\s*(.*)$/))) { info.shipping = m[1].trim(); continue; }
    if ((m = t.match(/^توضیحات\s*[:：]\s*(.*)$/))) { info.note = m[1].trim(); continue; }
    if (t.includes('|') && !t.startsWith('ردیف')) {
      const parts = t.split('|').map(x => x.trim());
      const hasNo = parts.length >= 2 && /^[0-9]+$/.test(toLatin(parts[0]));
      const codeRaw = hasNo ? (parts[1] || '') : (parts[0] || '');
      const codeNorm = toLatin(codeRaw).toLowerCase().trim(); if (!codeNorm) continue;
      const prod = (prods || []).find(p => p && toLatin(String(p.code || '')).trim().toLowerCase() === codeNorm);
      const idx0 = hasNo ? 2 : 1;
      let packQty = 0, baseQty = 0;
      if (u.showPack && u.showBase) { packQty = parseInt(dig(parts[idx0] || '0'), 10) || 0; baseQty = parseInt(dig(parts[idx0 + 1] || '0'), 10) || 0; }
      else if (u.showPack) { packQty = parseInt(dig(parts[idx0] || '0'), 10) || 0; }
      else if (u.showBase) { baseQty = parseInt(dig(parts[idx0] || '0'), 10) || 0; }
      if (!prod && packQty <= 0 && baseQty <= 0) continue;
      if (packQty <= 0 && baseQty <= 0) packQty = 1;
      const packSize = Number((prod && (prod.pack_size || prod.items_per_pack)) || 1) || 1;
      const unitPrice = Number((prod && (prod.price || prod.sale_price || prod.price_unit)) || 0) || 0;
      const qtyUnits = (packQty * packSize) + baseQty;
      items.push({
        code: prod ? String(prod.code) : codeRaw,
        name: prod ? String(prod.name || prod.title || codeRaw) : ('کد ' + codeRaw),
        found: Boolean(prod), packQty, baseQty, packLabel: u.packLabel, baseLabel: u.baseLabel,
        unitPrice, lineTotal: qtyUnits * unitPrice,
      });
    }
  }
  const subtotal = items.reduce((a, b) => a + Number(b.lineTotal || 0), 0);
  return { info, items, subtotal, discount: 0, payable: subtotal, paid: 0, remaining: subtotal };
}

function _mzPreview(draft: any): string {
  const sep = '─'.repeat(40);
  const out = [
    '⚖️ میزان',
    'حساب‌ها دقیق، معاملات امن، ذهن آسوده',
    sep,
    '🧾 پیش‌نمایش فاکتور فروش (قابل ویرایش)',
    sep,
    'نام: ' + (draft.info.name || '-'),
    'تلفن: ' + (draft.info.phone || '-'),
    'آدرس: ' + (draft.info.address || '-'),
    'باربری: ' + (draft.info.shipping || '-'),
  ];
  if (draft.info.note) out.push('توضیحات: ' + draft.info.note);
  out.push(sep);
  draft.items.forEach((it: any, i: number) => {
    const qp: string[] = [];
    if (it.packQty > 0) qp.push(it.packQty + ' ' + it.packLabel);
    if (it.baseQty > 0) qp.push(it.baseQty + ' ' + it.baseLabel);
    out.push((i + 1) + ') ' + it.name + ' [' + it.code + ']' + (it.found ? '' : ' (بررسی شود)'));
    const __perQty = it.packQty > 0 ? Math.round(it.lineTotal / it.packQty) : it.unitPrice;
    out.push('   ' + (qp.join(' + ') || '0') + ' × ' + fmt(__perQty) + ' = ' + fmt(it.lineTotal));
    out.push(sep);
  });
  out.push(
    'جمع اقلام: ' + fmt(draft.subtotal),
    'تخفیف: ' + fmt(draft.discount),
    'قابل پرداخت: ' + fmt(draft.payable),
    'پرداخت: ' + fmt(draft.paid),
    'مانده: ' + fmt(draft.remaining),
    sep,
    'برای تایید نهایی کلمه «تایید» بفرستید؛ یا فرم اصلاح‌شده را بفرستید.'
  );
  return out.join('\n');
}

async function _mzOrderHook(t: string, id: string, raw: string, low: string, st: any): Promise<boolean> {
  const isFormCmd = raw === B_FORM || raw === 'فرم سفارش' || raw === 'سفارش فروش' || raw === 'فرم';
  if (!isFormCmd && !(st && (st.step === 'mz_form' || st.step === 'mz_preview'))) return false;

  const prods = await getProducts().catch(() => []);
  const cfg = await getBotConfig().catch(() => ({}));

  if (isFormCmd) {
    await setState(id, { step: 'mz_form' });
    await botSend(t, id, await _mzForm(prods, cfg, await getCart(id), id), { rows: [row(B_CANCEL), row(B_HOME)] });
    return true;
  }

  if (st && st.step === 'mz_form') {
    const draft = _mzParse(raw, prods, cfg);
    if (draft.info && (draft.info.name || draft.info.phone)) {
      try { await saveProfile(id, { name: draft.info.name || '', phone: draft.info.phone || '', address: draft.info.address || '', shipping: draft.info.shipping || '' }); } catch {}
    }
    if (!draft.items.length) {
      await botSend(t, id, 'هیچ ردیف کالای معتبری در فرم ندیدم.\nکد مدل باید دقیقاً مثل «لیست محصولات» باشد.\n\nبرای خروج «لغو» را بزنید.', { rows: [row(B_LIST), row(B_CANCEL), row(B_HOME)] });
      return true;
    }
    await setState(id, { step: 'mz_preview', draft });
    await botSend(t, id, _mzPreview(draft), { rows: [row('تایید'), row(B_CANCEL), row(B_HOME)] });
    return true;
  }

  if (st && st.step === 'mz_preview') {
    if (raw === 'تایید' || raw === 'تأیید' || low === 'confirm') {
      const d = st.draft || { info: {}, items: [] };
      const finalSt = { name: d.info.name || '', phone: d.info.phone || '', address: d.info.address || '', shipping: d.info.shipping || '' };
      const cart = (d.items || []).map((x: any) => {
        const pk = Number(x.packQty) || 0;
        const bs = Number(x.baseQty) || 0;
        const lt = Number(x.lineTotal) || 0;
        const up = Number(x.unitPrice) || 0;
        let qty = 0;
        let price = up;
        if (up > 0 && lt > 0) {
          qty = Math.round(lt / up);
          price = up;
        } else if (pk > 0 && lt > 0) {
          qty = pk;
          price = Math.round(lt / pk);
        } else {
          qty = bs || pk || 1;
          price = up;
        }
        return { code: x.code, name: x.name, qty, price };
      });
      await clearState(id);
      await setCart(id, []);
      try { await issueInv(t, id, finalSt, cart); } catch (e: any) { console.log('[INV_ERR_WRAP]', e && e.message); await botSend(t, id, '⚠️ خطا در صدور فاکتور. لطفاً دوباره تلاش کنید.').catch(() => {}); }
      return true;
    }
    const nextDraft = _mzParse(raw, prods, cfg);
    const merged = nextDraft.items.length ? nextDraft : { ...st.draft, info: { ...((st.draft && st.draft.info) || {}), ...(nextDraft.info || {}) } };
    await setState(id, { step: 'mz_preview', draft: merged });
    await botSend(t, id, _mzPreview(merged), { rows: [row('تایید'), row(B_CANCEL), row(B_HOME)] });
    return true;
  }
  return false;
}

/* ---------------- پردازش یک پیام ---------------- */
async function handle(t: string, id: string, text: string, msgId: string, replyTo?: string): Promise<void> {
  if (_mzSeenOnce(msgId, id, text)) { console.log('[BOT_SKIP] duplicate', msgId); return; }
    try {
      if (!String(text || '').trim()) {
        const __inner: any = (globalThis as any).__lastInner || {};
        console.log('[BOT_IN_MEDIA_DETAIL]', JSON.stringify(__inner).slice(0, 800));
      }
    } catch {}
    try {
      const __cfgM = await getBotConfig();
      const __admM = String((__cfgM && (__cfgM as any).rubika_admin_chat_id) || '').trim();
      if (id !== __admM && String(text || '').trim()) {
        let __ccM2 = '';
        try { const __liM2 = await getLastInvInfo(id); __ccM2 = String((__liM2 && __liM2.customer_code) || '').trim(); } catch {}
        if (!__ccM2) {
          try {
            const __cmRawM = await AsyncStorage.getItem('@mizan_customer_chat_map');
            const __cmM = __cmRawM ? JSON.parse(__cmRawM) : {};
            for (const [k, v] of Object.entries(__cmM || {})) { if (String(v) === String(id)) { __ccM2 = String(k); break; } }
          } catch {}
        }
        if (__ccM2) {
          await __mirrorAdminMsgToMessengers(__ccM2, text, '', { from: 'customer' });
          console.log('[MIRROR_INCOMING]', __ccM2, String(text).substring(0, 30));
        }
      }
    } catch {}
    
    // ADMIN_REPLY_CONFIRM — تأیید ادمین با ریپلای
    try {
      if (!replyTo && id) {
        // [ADMIN_REPLY_FALLBACK] اگر ادمین بدون ریپلای «تایید» فرستاد — admin_message_id آخرین فاکتور
        try {
          const __allKeys = await AsyncStorage.getAllKeys();
          const __lastInvKeys = (__allKeys || []).filter((k: string) => k.startsWith('@mizan_bot_lastinv_'));
          let __latestAdminMsgId = '';
          let __latestTs = 0;
          for (const __k of __lastInvKeys) {
            try {
              const __raw = await AsyncStorage.getItem(__k);
              if (!__raw) continue;
              const __obj = JSON.parse(__raw);
              if (__obj && __obj.admin_message_id) {
                const __ts = Number(__obj.updated_at ? new Date(__obj.updated_at).getTime() : 0) || 0;
                if (__ts >= __latestTs) { __latestTs = __ts; __latestAdminMsgId = String(__obj.admin_message_id); }
              }
            } catch {}
          }
          if (__latestAdminMsgId) { replyTo = __latestAdminMsgId; console.log('[ADMIN_REPLY_FALLBACK] replyTo از admin_message_id آخرین فاکتور:', replyTo); }
        } catch (e: any) { console.log('[ADMIN_REPLY_FALLBACK_ERR]', e && e.message); }
      }
      if (replyTo) {
        const __cfg = await getBotConfig();
        const __adm = String((__cfg && __cfg.rubika_admin_chat_id) || '').trim();
        console.log('[ADMIN_REPLY_CFG]', { fromId: id, admId: __adm, match: id === __adm, replyTo, textPreview: String(text).substring(0, 60) });
        if (__adm && id === __adm) {
          const __pay = parsePaymentForm(text);
          let __amount = __pay.amount || '';
          // [AMOUNT_FALLBACK] اگر مبلغ در متن نبود — از K_PAYMENTS آخرین واریزی مشتری بخوان
          if (!__amount) {
            try {
              const __mapRaw3 = await AsyncStorage.getItem('@mizan_admin_msg_map');
              const __map3 = __mapRaw3 ? JSON.parse(__mapRaw3) : {};
              const __cc3 = String(__map3?.[replyTo] || '');
              if (__cc3) {
                const __pRaw3 = await AsyncStorage.getItem(K_PAYMENTS);
                const __pAll3 = __pRaw3 ? JSON.parse(__pRaw3) : [];
                if (Array.isArray(__pAll3)) {
                  for (let __i3 = __pAll3.length - 1; __i3 >= 0; __i3--) {
                    if (String(__pAll3[__i3]?.chatId || '') === __cc3) {
                      __amount = String(__pAll3[__i3]?.amount || '');
                      console.log('[AMOUNT_FALLBACK] از K_PAYMENTS:', __amount);
                      break;
                    }
                  }
                }
              }
            } catch (e: any) { console.log('[AMOUNT_FALLBACK_ERR]', e && e.message); }
          }
          if (!__amount) {
            const __latin = toLatin(String(text || ''));
            const __matches = __latin.match(/\b\d{4,10}\b/g) || [];
            const __filtered = __matches.filter((n: string) => !n.startsWith('0'));
            if (__filtered.length) __amount = __filtered[0];
          }
          if (__amount && __amount.length >= 3) {
            // پیدا کردن مشتری از نقشه
            let __foundChatId = '';
            try {
              const __mapRaw = await AsyncStorage.getItem('@mizan_admin_msg_map');
              const __map = __mapRaw ? JSON.parse(__mapRaw) : {};
              __foundChatId = String(__map?.[replyTo] || '');
              console.log('[ADMIN_REPLY_MAP]', { replyTo, keys: Object.keys(__map || {}), hit: __foundChatId || 'MISS' });
            } catch (e: any) { console.log('[ADMIN_REPLY_MAP_ERR]', e && e.message); }

            if (__foundChatId) {
              // خواندن آخرین واریزی مشتری از K_PAYMENTS
              let __lastPay: any = null;
              try {
                const __rawP = await AsyncStorage.getItem(K_PAYMENTS);
                const __allP = __rawP ? JSON.parse(__rawP) : [];
                if (Array.isArray(__allP)) {
                  for (let __i = __allP.length - 1; __i >= 0; __i--) {
                    if (String(__allP[__i]?.chatId || '') === String(__foundChatId)) { __lastPay = __allP[__i]; break; }
                  }
                }
              } catch {}

              const __bank = __lastPay?.bank || __pay.bank || '-';
              const __holder = __lastPay?.accountHolder || __pay.accountHolder || '-';
              const __accNum = __lastPay?.accountNumber || __pay.accountNumber || '-';
              const __invNum = __lastPay?.invoiceNumber || __pay.invoiceNumber || '-';
              const __payDate = __lastPay?.date || __pay.date || '-';
              const __custCode = __lastPay?.customerCode || __pay.customerCode || '';
    let __resolvedCustCode = __custCode;
    if (!__resolvedCustCode) {
      try {
        const __cmR = await AsyncStorage.getItem('@mizan_customer_chat_map');
        const __cmM = __cmR ? JSON.parse(__cmR) : {};
        for (const [k, v] of Object.entries(__cmM || {})) { if (String(v) === String(__foundChatId)) { __resolvedCustCode = String(k); break; } }
      } catch {}
    }
    let __resolvedInv = (globalThis as any).__pendingInvoiceNumber || __invNum;
    if (!__resolvedInv || __resolvedInv === '-') {
      try {
        const __aiR = await AsyncStorage.getItem('@mizan_assistant_invoices');
        const __aiL = __aiR ? JSON.parse(__aiR) : [];
        const __custInvs = (__aiL || []).filter((a: any) => String(a.customer_code || '') === String(__resolvedCustCode));
        if (__custInvs.length) __resolvedInv = String(__custInvs[__custInvs.length - 1].invoice_number || '');
      } catch {}
    }

              // ثبت واریزی تأییدشده در K_ASSISTANT_INVOICES (تب سفارش‌ها)
              try {
                const __ainvRaw = await AsyncStorage.getItem('@mizan_assistant_invoices');
                const __ainv = __ainvRaw ? JSON.parse(__ainvRaw) : [];
                if (Array.isArray(__ainv)) {
                  // [PAYMENT_ROW] ثبت اطلاعات پرداخت در مودال ویرایش همان فاکتور
                  // پیدا کردن فاکتور اصلی مشتری
                  const __origInv = __ainv.find((a: any) => String(a.invoice_number || '') === String(__resolvedInv || __invNum) && String(a.customer_code || '') === String(__resolvedCustCode || __custCode));
                  if (__origInv) {
                    // افزودن ردیف جدید به items فاکتور اصلی
                    __origInv.items = Array.isArray(__origInv.items) ? __origInv.items : [];
                    __origInv.items.push({
                      code: '',
                      name: '',
                      qty: 0,
                      priceUnit: 0,
                      discount: 0,
                      payment: Number(__amount) || 0,
                      description: 'واریزی تأییدشده — ' + __bank,
                      depositDate: __payDate,
                      bankName: __bank,
                      accountHolder: __holder,
                      accountNumber: __accNum,
                      shipping: '',
                      _paymentOnly: true,
                    });
                    __origInv.paid = Number(__origInv.paid || 0) + (Number(__amount) || 0);
                    __origInv.updated_at = new Date().toISOString();
                    console.log('[PAYMENT_ROW] ردیف پرداخت به فاکتور اصلی اضافه شد:', __invNum);
                  }
                  // ثبت در K_ASSISTANT_INVOICES (برای محاسبه خلاصه مالی)
                  // [REMOVED] __ainv.push — ردیف اضافی در تب تأییدشده‌ها (فقط PAYMENT_ROW کافی است)
                  await AsyncStorage.setItem('@mizan_assistant_invoices', JSON.stringify(__ainv));
                }
              } catch (e: any) { console.log('[ADMIN_REPLY_AINV_ERR]', e && e.message); }

              // محاسبه خلاصه مالی از sales_grouped + K_ASSISTANT_INVOICES (دیتابیس واحد — بدون تکرار)
              let __summaryText = '';
              try {
                const { getSalesGrouped } = await import('./lib.offline');
                const __grouped = (await getSalesGrouped()) || [];
                let __ainvList: any[] = [];
                try {
                  const __ainvRaw = await AsyncStorage.getItem('@mizan_assistant_invoices');
                  __ainvList = __ainvRaw ? JSON.parse(__ainvRaw) : [];
                } catch {}
                const __seenInv = new Set<string>();
                let __totalSales = 0, __totalPaid = 0;
                for (const __g of __grouped) {
                  if (String(__g.customerCode || '') !== String(__custCode)) continue;
                  const __invKey = String(__g.invoice || '') + '|' + String(__g.customerCode || '') + '|' + String(__g.total || 0);
                  if (__seenInv.has(__invKey)) continue;
                  __seenInv.add(__invKey);
                  __totalSales += Number(__g.total || 0);
                  __totalPaid += Number(__g.payment || 0);
                }
                for (const __a of __ainvList) {
                  if (String(__a.customer_code || '') !== String(__custCode)) continue;
                  const __invKey = String(__a.invoice_number || '') + '|' + String(__a.customer_code || '') + '|' + String(__a.total || 0);
                  if (__seenInv.has(__invKey)) continue;
                  __seenInv.add(__invKey);
                  __totalSales += Number(__a.total || 0);
                  if (Number(__a.paid || 0) > 0) __totalPaid += Number(__a.paid || 0);
                }
                __totalPaid += Number(__amount) || 0;
                const __balance = __totalSales - __totalPaid;
                __summaryText = '\n\n📊 خلاصه مالی:\n' +
                  '💰 مجموع فروش: ' + fmt(__totalSales) + ' افغانی\n' +
                  '💳 مجموع پرداخت: ' + fmt(__totalPaid) + ' افغانی\n' +
                  (__balance > 0 ? '📉 بدهی: ' + fmt(__balance) + ' افغانی' : (__balance < 0 ? '📈 بستانکاری: ' + fmt(Math.abs(__balance)) + ' افغانی' : '✅ تسویه شده'));
              } catch (e: any) { console.log('[ADMIN_REPLY_SUMMARY_ERR]', e && e.message); }

              // پاسخ به ادمین
              const __admReply = '✅ واریزی تایید و ثبت شد\n' +
                '💰 مبلغ: ' + fmt(Number(__amount)) + ' افغانی\n' +
                '🏦 بانک: ' + __bank + '\n' +
                '👤 صاحب حساب: ' + __holder + '\n' +
                '🔢 شماره حساب: ' + __accNum + '\n' +
                '🧾 شماره فاکتور: ' + __invNum + '\n' +
                '📅 تاریخ واریز: ' + __payDate +
                __summaryText;
              await botSend(t, __adm, __admReply);

              // اطلاع به مشتری
              const __custMsg = '✅ واریزی شما تایید شد\n' +
                '💰 مبلغ: ' + fmt(Number(__amount)) + ' افغانی\n' +
                '🏦 بانک: ' + __bank + '\n' +
                '👤 صاحب حساب: ' + __holder + '\n' +
                '📅 تاریخ واریز: ' + __payDate;
              await botSend(t, __foundChatId, __custMsg);
            
              try {
                const __liM = await getLastInvInfo(__foundChatId);
                const __ccM = String((__liM && __liM.customer_code) || '').trim();
                if (__ccM) {
                  const __amt = Number(__pay.amount).toLocaleString();
                  const __bk = __pay.bank || '-';
                  const __hd = __pay.accountHolder || '-';
                  const __inv = __pay.invoiceNumber || '-';
                  await __mirrorAdminMsgToMessengers(__ccM, __admReply, '', { isConfirmResponse: true });
                  await __mirrorAdminMsgToMessengers(__ccM, __custMsg, '', { isCustomerConfirm: true, from: 'customer' });
                }
              } catch {}
              return;} else {
              console.log('[ADMIN_REPLY] مشتری برای admin_message_id پیدا نشد:', replyTo);
            }
          }
        }
      }
    } catch (e: any) { console.log('[ADMIN_REPLY_ERR]', e && e.message); }


  return _mzRun(id, async () => {
    const raw = normText(text);
    const low = toLatin(raw).toLowerCase();
    const st = await getState(id);

    // ۱) دستورات عمومی
    if (low === '/reset' || low === 'reset' || raw === 'ریست') {
      try { await AsyncStorage.removeItem(K_OFFSET); } catch {}
      (globalThis as any).__mzOffsetInit = false;
      await clearState(id);
      await botSend(t, id, '♻️ ربات ریست شد.\nدوباره /start را بزنید.');
      return;
    }
    if (low === '/start' || low === 'start' || raw === B_HOME || raw === 'منو' || raw === 'منوی اصلی') {
      await clearState(id); await showMenu(t, id); return;
    }
    if (raw === B_CANCEL || raw === 'لغو' || low === '/cancel') {
      await clearState(id); await botSend(t, id, '❌ لغو شد.', { rows: [row(B_LIST), row(B_FORM), row(B_CART), row(B_PAYMENT), row(B_HOME)] }); return;
    }
    if (raw === B_CART) { await clearState(id); await showCart(t, id); return; }
    if (raw === B_LIST) { await showList(t, id, 1); return; }
    if (raw === 'بعدی ➡️') { await showList(t, id, Number((st && st.page) || 1) + 1); return; }
    if (raw === '⬅️ قبلی') { await showList(t, id, Number((st && st.page) || 1) - 1); return; }
    if (raw === B_BACK) { await clearState(id); await showMenu(t, id); return; }

    // ✅ دکمه واریزی
    if (raw === B_PAYMENT || raw === 'واریزی' || raw === 'ثبت واریز') {
      await setState(id, { step: 'payment_form' });
      await showPaymentForm(t, id);
      return;
    }

    if (raw === B_DONE) {
      const c = await getCart(id);
      if (!c.length) { await botSend(t, id, '🛒 سبد خرید خالی است.', { rows: [row(B_LIST), row(B_HOME)] }); return; }
      await setState(id, { step: 'ask_name' });
      await botSend(t, id, '📝 نام و نام خانوادگی خود را بنویسید.', { rows: [row(B_CANCEL), row(B_HOME)] });
      return;
    }

    if (raw.startsWith('🗑️ حذف ')) {
      const i = parseInt(dig(raw.slice(6)), 10) - 1;
      const c = await getCart(id);
      if (i >= 0 && i < c.length) { c.splice(i, 1); await setCart(id, c); }
      await showCart(t, id); return;
    }

    // ۲) هوک فرم سفارش
    if (await _mzOrderHook(t, id, raw, low, st)) return;

    // ۳) مراحل پرسش‌وپاسخ
    if (st && st.step) {
      // ✅ حالت فرم واریز
      if (st.step === 'payment_form') {
        const payment = parsePaymentForm(raw);
        await savePayment(t, id, payment);
        return;
      }

      if (st.step === 'ask_qty') {
        if (dig(raw) === '0') { await clearState(id); await botSend(t, id, 'تعداد انتخاب نشد.', { rows: [row(B_LIST), row(B_HOME)] }); return; }
        const n = parseInt(dig(raw), 10);
        if (!n || n <= 0 || n > 999) {
          try {
            const __cfgQ = await getBotConfig();
            const __admQ = String((__cfgQ && (__cfgQ as any).rubika_admin_chat_id) || '').trim();
            if (id === __admQ) { await botSend(t, id, '⚠️ عدد بین 1 تا 999 وارد کنید.', { rows: [row('1', '2', '3'), row(B_BACK)] }); }
            else { await clearState(id); }
          } catch { await clearState(id); }
          return;
        }
        await addAndNext(t, id, st.code, st.name, st.price, n); return;
      }
      if (st.step === 'list') {
        const n = parseInt(dig(raw), 10);
        const codes: string[] = Array.isArray(st.codes) ? st.codes : [];
        if (n >= 1 && n <= codes.length) {
          let prods: any[] = []; try { prods = (await getProducts()) || []; } catch {}
          const pr = prods.find(x => String(x.code) === String(codes[n - 1]));
          if (pr) { await setState(id, { step: 'ask_qty', code: String(pr.code), name: String(pr.name), price: Number(pr.price || 0) }); await askQty(t, id, pr.name, pr.price); return; }
        }
        try {
        const __cfgL = await getBotConfig();
        const __admL = String((__cfgL && (__cfgL as any).rubika_admin_chat_id) || '').trim();
        if (id === __admL) { await botSend(t, id, '⚠️ شماره نامعتبر.', { rows: [row(B_LIST), row(B_HOME)] }); }
        else { await clearState(id); }
      } catch { await clearState(id); }
      return;
      }
      if (st.step === 'ask_name') {
        if (raw.length < 3) {
          try {
            const __cfgN = await getBotConfig();
            const __admN = String((__cfgN && (__cfgN as any).rubika_admin_chat_id) || '').trim();
            if (id === __admN) { await botSend(t, id, '⚠️ نام کوتاه است.'); }
            else { await clearState(id); }
          } catch { await clearState(id); }
          return;
        }
        await setState(id, { step: 'ask_phone', name: raw.slice(0, 60) });
        await botSend(t, id, '📞 شماره تماس؟ (مثال: 0700000000)', { rows: [row(B_CANCEL), row(B_HOME)] }); return;
      }
      if (st.step === 'ask_phone') {
        const ph = dig(raw);
        if (ph.length < 8) {
          try {
            const __cfgP = await getBotConfig();
            const __admP = String((__cfgP && (__cfgP as any).rubika_admin_chat_id) || '').trim();
            if (id === __admP) { await botSend(t, id, '⚠️ شماره نامعتبر. مثال: 0700000000'); }
            else { await clearState(id); }
          } catch { await clearState(id); }
          return;
        }
        await setState(id, { step: 'ask_address', name: st.name, phone: ph });
        await botSend(t, id, '📍 آدرس؟', { rows: [row(B_CANCEL), row(B_HOME)] }); return;
      }
      if (st.step === 'ask_address') {
        if (raw.length < 5) {
          try {
            const __cfgA = await getBotConfig();
            const __admA = String((__cfgA && (__cfgA as any).rubika_admin_chat_id) || '').trim();
            if (id === __admA) { await botSend(t, id, '⚠️ آدرس کوتاه است.'); }
            else { await clearState(id); }
          } catch { await clearState(id); }
          return;
        }
        await setState(id, { step: 'ask_shipping', name: st.name, phone: st.phone, address: raw.slice(0, 200) });
        await botSend(t, id, '🚚 باربری؟ (اگر ندارد: ندارد)', { rows: [row('باربری ندارد'), row(B_HOME)] }); return;
      }
      if (st.step === 'ask_shipping') {
      const c = await getCart(id);
      if (!c.length) { await clearState(id); await showMenu(t, id); return; }
      const pending = { name: st.name || '', phone: st.phone || '', address: st.address || '', shipping: raw.slice(0, 80), cart: c };
      await setState(id, { step: 'final_confirm', pending });
      let tot = 0;
      c.forEach((it: any) => { tot += Number(it.price || 0) * Number(it.qty || 0); });
      let pv = '⚖️ میزان\nحساب‌ها دقیق، معاملات امن، ذهن آسوده\n━━━━━━━━━━━━━━━━━━━━\n';
      pv += '🧾 پیش‌نمایش فاکتور فروش\n━━━━━━━━━━━━━━━━━━━━\n';
      pv += '👤 نام: ' + pending.name + '\n';
      pv += '📞 تلفن: ' + pending.phone + '\n';
      pv += '📍 آدرس: ' + pending.address + '\n';
      pv += '🚚 باربری: ' + pending.shipping + '\n';
      pv += '━━━━━━━━━━━━━━━━━━━━\n';
      c.forEach((it: any, i: number) => {
        const s = Number(it.price || 0) * Number(it.qty || 0);
        pv += (i + 1) + ') ' + it.name + ' [' + it.code + ']\n';
        pv += '   تعداد: ' + it.qty + ' | فی: ' + fmt(it.price) + ' | جمع: ' + fmt(s) + '\n';
      });
      pv += '━━━━━━━━━━━━━━━━━━━━\n';
      pv += '💰 جمع اقلام: ' + fmt(tot) + ' افغانی\n';
      pv += '💵 قابل پرداخت: ' + fmt(tot) + ' افغانی\n';
      pv += '━━━━━━━━━━━━━━━━━━━━\n';
      pv += 'برای تایید نهایی کلمه «تایید» بفرستید؛ یا «لغو» را بزنید.';
      await botSend(t, id, pv, { rows: [row('تایید'), row(B_CANCEL), row(B_HOME)] });
      return;
    }
    if (st.step === 'final_confirm') {
      if (raw === 'تایید' || low === 'confirm') {
        const pending = (st as any).pending || {};
        const finalSt = { step: 'done', name: pending.name, phone: pending.phone, address: pending.address, shipping: pending.shipping };
        await clearState(id);
        await setCart(id, []);
        await issueInv(t, id, finalSt, pending.cart || []);
        return;
      }
      await botSend(t, id, '⚠️ برای تایید، کلمه «تایید» را بفرستید یا «لغو» را بزنید.', { rows: [row('تایید'), row(B_CANCEL), row(B_HOME)] });
      return;
    }
    }

    // ۴) کد محصول
    if (low && /^[0-9a-z_-]{1,20}$/.test(low) && /[0-9]/.test(low)) {
      let prods: any[] = []; try { prods = (await getProducts()) || []; } catch {}
      const pr = prods.find(x => String(x.code).trim().toLowerCase() === low);
      if (pr) { await setState(id, { step: 'ask_qty', code: String(pr.code), name: String(pr.name), price: Number(pr.price || 0) }); await askQty(t, id, pr.name, pr.price); return; }
      await botSend(t, id, '🤔 کد «' + raw + '» یافت نشد.', { rows: [row(B_LIST), row(B_HOME)] }); return;
    }

    const __cfgF = await getBotConfig();
    const __admF = String((__cfgF && (__cfgF as any).rubika_admin_chat_id) || '').trim();
    if (id === __admF) { await botSend(t, id, '👋 متوجه نشدم.\n\nاز منوی زیر انتخاب کنید یا کد محصول را بفرستید.', { rows: [row(B_LIST), row(B_FORM), row(B_CART), row(B_PAYMENT), row(B_HOME)] }); }
  });
}

/* ---------------- حلقه دریافت ---------------- */
let _timer: any = null;
let _busy = false;
let _delay = 2500;
let _errCount = 0;

function pickPayload(data: any): any {
  if (!data) return {};
  return data.result || data.data || data;
}
function pickUpdates(payload: any): any[] {
  if (!payload) return [];
  if (Array.isArray(payload.updates)) return payload.updates;
  if (Array.isArray(payload.messages)) return payload.messages;
  if (Array.isArray(payload)) return payload;
  return [];
}
function pickNext(payload: any): string {
  return String((payload && (payload.next_offset_id || payload.next_offset)) || '').trim();
}

function schedule() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
  _timer = setTimeout(async () => {
    _timer = null;
    try { await processRubikaUpdatesSimple(''); }
    catch (e: any) { _errCount++; _delay = Math.min(15000, 2000 * Math.pow(2, Math.min(_errCount, 4))); console.log('[BOT_LOOP_ERR]', e && e.message); }
    finally { schedule(); }
  }, Math.max(1200, _delay));
}

export function startBotPolling(token: string) {
  stopBotPolling();
  if (!token) { console.log('[BOT_SIMPLE] NO TOKEN — polling not started'); return; }
  _delay = 1500; _errCount = 0;
  console.log('[BOT_SIMPLE] STARTED');
  schedule();
}

export function stopBotPolling() {
  if (_timer) { clearTimeout(_timer); _timer = null; console.log('[BOT_SIMPLE] STOPPED'); }
}

export async function resetBotOffset(): Promise<void> {
  try { await AsyncStorage.removeItem(K_OFFSET); } catch {}
  (globalThis as any).__mzOffsetInit = false;
}

export async function processRubikaUpdatesSimple(tokenIn: string): Promise<{ ok: boolean; processed: number; error?: string }> {
  if (_busy) return { ok: true, processed: 0 };
  _busy = true;
  let processed = 0;
  try {
    let token = String(tokenIn || '').trim();
    if (!token) { const cfg = await getBotConfig(); token = String((cfg && cfg.rubika_token) || '').trim(); }
    if (!token) { _delay = 6000; return { ok: false, processed: 0, error: 'NO_TOKEN' }; }

    if (!(globalThis as any).__mzWebhookCleared) {
      (globalThis as any).__mzWebhookCleared = true;
      try { await api(token, 'updateBotEndpoints', { url: '' }); console.log('[BOT_DEBUG] webhook cleared'); } catch {}
    }

    let off = ''; try { off = String((await AsyncStorage.getItem(K_OFFSET)) || ''); } catch {}

    if (!off && !(globalThis as any).__mzOffsetInit) {
      (globalThis as any).__mzOffsetInit = true;
      let cur = '';
      for (let i = 0; i < 8; i++) {
        const body: any = { limit: 100 }; if (cur) body.offset_id = cur;
        const r = await api(token, 'getUpdates', body);
        if (!r.ok) break;
        const p = pickPayload(r.data);
        const nx = pickNext(p);
        if (!nx || nx === cur) break;
        cur = nx;
        try { await AsyncStorage.setItem(K_OFFSET, cur); } catch {}
      }
      console.log('[BOT_DEBUG] old messages skipped, offset =', cur || '(none)');
      _delay = 2000;
      return { ok: true, processed: 0 };
    }

    for (let it = 0; it < 3; it++) {
      const body: any = { limit: 20 }; if (off) body.offset_id = off;
      const r = await api(token, 'getUpdates', body);
      if (!r.ok) {
        _errCount++;
        _delay = r.status === 'TOO_REQUESTS' ? 8000 : (r.status === 'TIMEOUT' ? 2000 : /* [TIMEOUT_RETRY] */ Math.min(15000, 2000 * Math.pow(2, Math.min(_errCount, 4))));
        if (r.status !== 'NET') console.log('[BOT_ERR] getUpdates', r.status);
        break;
      }
      _errCount = 0;
      const payload = pickPayload(r.data);
      const ups = pickUpdates(payload);
      const next = pickNext(payload);

      if (!ups.length) { if (next && next !== off) { off = next; try { await AsyncStorage.setItem(K_OFFSET, next); } catch {} } break; }

      for (const u of ups) {
        try {
          const inner = u.message || u.new_message || u;
          const msg = inner; // [SAFE_FIX] جلوگیری از خطای msg is not defined
          const msgId = String(inner.message_id || u.message_id || inner.id || '');
          const chatId = String(u.chat_id || inner.chat_id || '');
          const replyTo = String(inner.reply_to_message_id || u.reply_to_message_id || '');
          if (!chatId || chatId.charAt(0) === 'c') continue;

          let txt = normText(inner.text || inner.caption || u.text || u.caption || '');
          // [MEDIA_POLL_HANDLER] پردازش مدیا — حتی اگر متن خالی بود (قبل از skip)
          if (!String(txt || '').trim()) {
            try {
              const __innerAny: any = inner;
              const __fileObj = __innerAny?.file || __innerAny?.new_message?.file || null;
              if (__fileObj && (__fileObj.file_id || __fileObj.id)) {
                const __fid = String(__fileObj.file_id || __fileObj.id);
                const __fname = String(__fileObj.file_name || __fileObj.name || '').toLowerCase();
                let __ftype = 'File';
                if (/\.(ogg|mp3|m4a|wav|opus|aac)$/.test(__fname)) __ftype = 'Voice';
                else if (/\.(jpg|jpeg|png|gif|webp|bmp)$/.test(__fname)) __ftype = 'Image';
                console.log('[MEDIA_POLL]', { __fid, __fname, __ftype, msgId });
                try {
                  const __key = K_CHAT_RUBIKA(chatId);
                  const __raw = await AsyncStorage.getItem(__key);
                  const __list = __raw ? JSON.parse(__raw) : [];
                  const __exists = Array.isArray(__list) && __list.some((x: any) => String(x.msgId || '') === String(msgId));
                  if (!__exists) {
                    const { rubikaDownloadFile } = await import('./lib.assistant.rubika');
                    const __dl = await rubikaDownloadFile(token, __fid);
                    if (__dl && __dl.ok && __dl.dataUri) {
                      __list.push({
                        from: 'customer', text: '', msgId, ts: Date.now(),
                        hasMedia: true, fileId: __fid, fileType: __ftype,
                        mediaUri: __dl.dataUri, mediaType: __ftype === 'Voice' ? 'voice' : 'image',
                      });
                      await AsyncStorage.setItem(__key, JSON.stringify(__list));
                      const __uk = K_UNREAD_RUBIKA(chatId);
                      const __u = Number(await AsyncStorage.getItem(__uk) || 0) || 0;
                      await AsyncStorage.setItem(__uk, String(__u + 1));
                      console.log('[MEDIA_POLL_SAVED]', { __fid, __ftype, len: __dl.dataUri.length });
                    } else {
                      console.log('[MEDIA_POLL_DL_FAIL]', __dl);
                    }
                  } else {
                    console.log('[MEDIA_POLL_DUP]', msgId);
                  }
                } catch (e: any) { console.log('[MEDIA_POLL_DL_ERR]', e && e.message); }
              }
            } catch (e: any) { console.log('[MEDIA_POLL_ERR]', e && e.message); }
          }

if (!txt) {
  // [MEDIA_BYPASS_FINAL] بررسی وجود مدیا قبل از رد کردن پیام
  const hasMedia = inner.photo || inner.voice || inner.document || inner.audio || inner.file || (inner.new_message && inner.new_message.file);
  if (hasMedia) {
    const mediaKeys = Object.keys(inner).filter(k => ['photo','voice','document','audio','file','new_message'].includes(k));
    console.log('[BOT_IN_MEDIA_CATCH]', chatId.substring(0, 10), msgId, 'Types:', mediaKeys.join(','), 'Preview:', JSON.stringify(inner).substring(0, 400));

          // [DIRECT_MEDIA_DL] دانلود فوری مدیا — در نقطه‌ای که مطمئنیم اجرا می‌شود
          try {
            const __f = inner.file || (inner.new_message && inner.new_message.file) || null;
            if (__f && (__f.file_id || __f.id)) {
              const __fid = String(__f.file_id || __f.id);
              const __fname = String(__f.file_name || __f.name || '').toLowerCase();
              let __ftype = 'File';
              if (/\.(ogg|mp3|m4a|wav|opus|aac)$/.test(__fname) || __fname.includes('voice')) __ftype = 'Voice';
              else if (/\.(jpg|jpeg|png|gif|webp|bmp)$/.test(__fname)) __ftype = 'Image';
              console.log('[DIRECT_MEDIA_DL_START]', { __fid, __fname, __ftype });
              try {
                const { rubikaDownloadFile } = await import('./lib.assistant.rubika');
                const __dl = await rubikaDownloadFile(token, __fid);
                if (__dl && __dl.ok && __dl.dataUri) {
                  console.log('[DIRECT_MEDIA_DL_OK]', { __fid, len: __dl.dataUri.length });
                  const __key = '@mizan_chat_rubika_' + chatId;
                  const __raw = await AsyncStorage.getItem(__key);
                  const __list = __raw ? JSON.parse(__raw) : [];
                  const __exists = Array.isArray(__list) && __list.some((x) => String(x.msgId || '') === String(msgId));
                  if (!__exists) {
                    __list.push({
                      from: 'customer', text: '', msgId, ts: Date.now(),
                      hasMedia: true, fileId: __fid, fileType: __ftype,
                      mediaUri: __dl.dataUri, mediaType: __ftype === 'Voice' ? 'voice' : 'image',
                    });
                    await AsyncStorage.setItem(__key, JSON.stringify(__list));
                    console.log('[DIRECT_MEDIA_SAVED]', { __fid, __ftype });
                    // افزایش unread
                    try {
                      const __uk = '@mizan_unread_rubika_' + chatId;
                      const __u = Number(await AsyncStorage.getItem(__uk) || 0) || 0;
                      await AsyncStorage.setItem(__uk, String(__u + 1));
                    } catch {}
                  } else {
                    console.log('[DIRECT_MEDIA_DUP]', msgId);
                  }
                } else {
                  console.log('[DIRECT_MEDIA_DL_FAIL]', JSON.stringify(__dl).substring(0, 200));
                }
              } catch (e) { console.log('[DIRECT_MEDIA_DL_ERR]', e && e.message); }
            }
          } catch (e) { console.log('[DIRECT_MEDIA_ERR]', e && e.message); }
    // [MEDIA_DOWNLOAD_REAL] دانلود و نمایش واقعی فایل
const fileId = inner.file?.file_id || inner.photo?.[0]?.file_id || inner.voice?.file_id || '';
const fileName = inner.file?.file_name || inner.voice?.file_name || 'media_file';
const isVoice = fileName.toLowerCase().includes('voice') || fileName.endsWith('.ogg') || fileName.endsWith('.mp3');

if (fileId) {
  console.log('[MEDIA_DL_START]', { fileId, fileName, isVoice });
  try {
    const { rubikaDownloadFile } = await import('./lib.assistant.rubika');
    const dlResult = await rubikaDownloadFile(token, fileId);
    
    if (dlResult.ok && dlResult.dataUri) {
      console.log('[MEDIA_DL_OK]', { fileId, size: dlResult.dataUri.length });
      console.log('[MEDIA_DL_DETAIL]', { 
        fileId, 
        dataUriLength: dlResult.dataUri.length, 
        dataUriPreview: dlResult.dataUri.substring(0, 100),
        startsWithData: dlResult.dataUri.startsWith('data:')
      });
      
      // ذخیره در پیام‌های مسنجر
      const customerCode = chatId; // یا از نقشه customer_chat_map
      const chatKey = '@mizan_chat_rubika_' + customerCode;
      const raw = await AsyncStorage.getItem(chatKey);
      let chatList = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(chatList)) chatList = [];
      
      chatList.push({
        from: 'customer',
        text: isVoice ? '🎤 پیام صوتی' : '🖼️ تصویر',
        msgId: msgId,
        ts: Date.now(),
        mediaUri: dlResult.dataUri,
        mediaType: isVoice ? 'voice' : 'image',
        fileName: fileName
      });
      
      if (chatList.length > 200) chatList.splice(0, chatList.length - 200);
      await AsyncStorage.setItem(chatKey, JSON.stringify(chatList));
      
      // افزایش شمارنده پیام‌های خوانده‌نشده
      const unreadKey = '@mizan_unread_rubika_' + customerCode;
      const unreadCount = Number(await AsyncStorage.getItem(unreadKey) || 0) + 1;
      await AsyncStorage.setItem(unreadKey, String(unreadCount));
      
      // پخش صدای نوتیفیکیشن
      try {
        const { __playBackgroundNotification } = await import('./AssistantHome');
        __playBackgroundNotification('پیام جدید', isVoice ? 'پیام صوتی از مشتری' : 'تصویر از مشتری');
      } catch {}
      
      txt = isVoice ? '🎤 پیام صوتی' : '🖼️ تصویر'; // نمایش در لاگ
    } else {
      console.log('[MEDIA_DL_FAIL]', { fileId, error: dlResult.error });
      txt = '⚠️ خطا در دانلود فایل';
    }
  } catch (e) {
    console.log('[MEDIA_DL_ERR]', e && e.message);
    txt = '⚠️ خطا در پردازش فایل';
  }
} else {
  txt = '⚠️ فایل بدون شناسه';
}
  } else {
    const bid = String((u.aux_data && u.aux_data.button_id) || (inner.aux_data && inner.aux_data.button_id) || u.button_id || '');
            if (bid) { await loadKeys(); txt = normText(_keyLabels.get(bid) || ''); // اگر مدیا نبود، همان کار قبلی (مثلاً continue) را انجام بده
  }
}
          }
          if (!txt) {
    const hasMedia = i.photo || i.voice || i.file || i.document || i.audio || i.new_message?.file;
    if (hasMedia) {
        console.log('[BOT_IN_MEDIA_CATCH_ALT]', r.substring(0, 10), o, 'Detected media without text');
        // [MEDIA_REAL_DOWNLOAD] شروع دانلود و ذخیره واقعی فایل
const fileId = inner.file?.file_id || inner.photo?.[0]?.file_id || inner.voice?.file_id || '';
const fileName = inner.file?.file_name || inner.voice?.file_name || 'media_file';
const isVoice = fileName.toLowerCase().includes('voice') || fileName.endsWith('.ogg') || fileName.endsWith('.mp3') || fileName.endsWith('.opus');

if (fileId) {
  console.log('[MEDIA_DL_START]', { fileId, fileName, isVoice });
  try {
    const { rubikaDownloadFile } = await import('./lib.assistant.rubika');
    const dlResult = await rubikaDownloadFile(token, fileId);
    
    if (dlResult && dlResult.ok && dlResult.dataUri) {
      console.log('[MEDIA_DL_OK]', { fileId, size: dlResult.dataUri.length });
      
      const chatKey = '@mizan_chat_rubika_' + chatId;
      const raw = await AsyncStorage.getItem(chatKey);
      let chatList = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(chatList)) chatList = [];
      
      chatList.push({
        from: 'customer',
        text: isVoice ? '🎤 پیام صوتی' : '🖼️ تصویر',
        msgId: msgId,
        ts: Date.now(),
        mediaUri: dlResult.dataUri,
        mediaType: isVoice ? 'voice' : 'image',
        fileName: fileName
      });
      
      if (chatList.length > 200) chatList.splice(0, chatList.length - 200);
      await AsyncStorage.setItem(chatKey, JSON.stringify(chatList));
      
      const unreadKey = '@mizan_unread_rubika_' + chatId;
      const unreadCount = Number(await AsyncStorage.getItem(unreadKey) || 0) + 1;
      await AsyncStorage.setItem(unreadKey, String(unreadCount));
      
      txt = isVoice ? '🎤 پیام صوتی' : '🖼️ تصویر';
    } else {
      console.log('[MEDIA_DL_FAIL]', { fileId, error: dlResult?.error });
      txt = '⚠️ خطا در دانلود فایل';
    }
  } catch (e) {
    console.log('[MEDIA_DL_ERR]', e && e.message);
    txt = '⚠️ خطا در پردازش فایل';
  }
} else {
  txt = '⚠️ فایل بدون شناسه';
}} else {
        continue;
    }
};

          // [MEDIA_DEBUG] بررسی وجود مدیا در پیام
const hasMedia = msg.photo || msg.voice || msg.file || msg.document || msg.audio || msg.new_message?.file;
if (hasMedia) {
    const mediaKeys = Object.keys(msg).filter(k => ['photo','voice','file','document','audio','new_message'].includes(k));
    console.log('[BOT_IN_MEDIA]', chatId.substring(0, 10), msgId, 'Types:', mediaKeys.join(','), 'Preview:', JSON.stringify(msg).substring(0, 300));
} else {
    console.log('[BOT_IN]', chatId.substring(0, 10), msgId, JSON.stringify((txt||'').substring(0, 40)));
}
        try {
          if (!String(txt || '').trim()) {
            const __keys = Object.keys(inner || {});
            console.log('[BOT_IN_RAW_INNER]', JSON.stringify({ keys: __keys, inner: inner }).slice(0, 1200));
          }
        } catch {}
        try {
          if (!txt || txt.length === 0) {
            console.log('[BOT_IN_MEDIA]', JSON.stringify(inner).slice(0, 600));
          }
        } catch {}
          await handle(token, chatId, txt, msgId, replyTo);
          // [CHAT_SAVE] ذخیره پیام مشتری در K_CHAT_RUBIKA + افزایش unread
          try {
            const __chatKey = K_CHAT_RUBIKA(chatId);
            const __chatRaw = await AsyncStorage.getItem(__chatKey);
            const __chatList = __chatRaw ? JSON.parse(__chatRaw) : [];
            if (Array.isArray(__chatList)) {
              __chatList.push({ from: 'customer', text: txt, msgId, ts: Date.now() });
              if (__chatList.length > 200) __chatList.splice(0, __chatList.length - 200);
              await AsyncStorage.setItem(__chatKey, JSON.stringify(__chatList));
            }
            const __unreadKey = K_UNREAD_RUBIKA(chatId);
            const __unreadRaw = await AsyncStorage.getItem(__unreadKey);
            const __unreadN = Number(__unreadRaw || 0) || 0;
            await AsyncStorage.setItem(__unreadKey, String(__unreadN + 1));
          } catch (e: any) { console.log('[CHAT_SAVE_ERR]', e && e.message); }
          // [CHAT_MEDIA_COMPLETE] دریافت media از مشتری + ذخیره replyTo
          try {
            const __chatKey2 = K_CHAT_RUBIKA(chatId);
            const __chatRaw2 = await AsyncStorage.getItem(__chatKey2);
            const __chatList2 = __chatRaw2 ? JSON.parse(__chatRaw2) : [];
            if (Array.isArray(__chatList2) && __chatList2.length > 0) {
              const __lastMsg = __chatList2[__chatList2.length - 1];
              // replyTo — اگر مشتری روی پیام قبلی ریپلای کرده
              if (replyTo) __lastMsg.replyTo = String(replyTo);
              // media — اگر پیام file دارد
              try {
                const __innerAny: any = inner as any;
                const __fileObj = __innerAny?.file || __innerAny?.new_message?.file || null;
                if (__fileObj && (__fileObj.file_id || __fileObj.id)) {
                  const __fid = String(__fileObj.file_id || __fileObj.id);
                  let __ftype = String(__fileObj.type || __fileObj.file_type || '');
                  // [MEDIA_TYPE_INFER] اگر type نبود — از پسوند فایل تشخیص بده
                  if (!__ftype || __ftype === 'File') {
                    const __fname = String(__fileObj.file_name || __fileObj.name || '').toLowerCase();
                    if (/\.(ogg|mp3|m4a|wav|opus|aac)$/.test(__fname)) __ftype = 'Voice';
                    else if (/\.(jpg|jpeg|png|gif|webp|bmp)$/.test(__fname)) __ftype = 'Image';
                    else __ftype = 'File';
                  }
                  __lastMsg.fileId = __fid;
                  __lastMsg.fileType = __ftype;
                  __lastMsg.hasMedia = true;
                  // دانلود فایل → dataUri
                  try {
                    const { rubikaDownloadFile } = await import('./lib.assistant.rubika');
                    const __dl = await rubikaDownloadFile(token, __fid);
                    if (__dl.ok && __dl.dataUri) {
                      __lastMsg.mediaUri = __dl.dataUri; // [MEDIA_URI_SAVE]
                      __lastMsg.mediaType = __ftype === 'Voice' ? 'voice' : (__ftype === 'Image' ? 'image' : 'file');
                      console.log('[CHAT_MEDIA_DL]', { __fid, __ftype, len: __dl.dataUri.length });
                    }
                  } catch (e: any) { console.log('[CHAT_MEDIA_DL_ERR]', e && e.message); }
                  console.log('[CHAT_MEDIA]', { __fid, __ftype });
                }
              } catch {}
              await AsyncStorage.setItem(__chatKey2, JSON.stringify(__chatList2));
            }
          } catch (e: any) { console.log('[CHAT_MEDIA_COMPLETE_ERR]', e && e.message); }
          processed++;
        } catch (e: any) { console.log('[HANDLE_ERR]', e && e.message); }
      }

      if (next && next !== off) { off = next; try { await AsyncStorage.setItem(K_OFFSET, next); } catch {} } else break;
    }

    _delay = processed > 0 ? 1500 : 2500;
    return { ok: true, processed };
  } catch (e: any) {
    _delay = 6000;
    console.log('[BOT_CRASH]', e && e.message);
    return { ok: false, processed, error: String((e && e.message) || e) };
  } finally { _busy = false; }
}

// ─── Rate Limit Flag (added for worker compatibility) ───
let _mzRateLimitFlag = false;
export function consumeBotRateLimitFlag(): boolean {
  const v = _mzRateLimitFlag;
  _mzRateLimitFlag = false;
  return v;
}
export function setBotRateLimitFlag(v: boolean): void {
  _mzRateLimitFlag = v;
}


export async function processAdminReplyFromMessengers(customerCode: string, text: string, invoiceNumber?: string): Promise<{ processed: boolean }> {
  try {
    let __pay: any = parsePaymentForm(text);
    if (!__pay.amount || String(__pay.amount).length < 3) {
      const __ft = __extractPaymentFreeText(text);
      if (__ft && __ft.amount) {
        __pay = { ...__pay, amount: String(__ft.amount), bank: __ft.bank || __pay.bank || '', accountHolder: __ft.accountHolder || __pay.accountHolder || '' };
        text = 'مبلغ: ' + __pay.amount + '\nنام بانک: ' + (__pay.bank || '') + '\nصاحب حساب: ' + (__pay.accountHolder || '');
      }
    }
    if (!__pay.amount || String(__pay.amount).length < 3) {
      const __isConf = /تایید|تأیید|confirm|ok|✅/i.test(String(text));
      if (__isConf) {
        try {
          const __cmRaw = await AsyncStorage.getItem('@mizan_customer_chat_map');
          const __cm = __cmRaw ? JSON.parse(__cmRaw) : {};
          const __chatId = String(__cm[customerCode] || '');
          if (__chatId) {
            const __pRaw = await AsyncStorage.getItem(K_PAYMENTS);
            const __pAll = __pRaw ? JSON.parse(__pRaw) : [];
            if (Array.isArray(__pAll)) {
              for (let __i = __pAll.length - 1; __i >= 0; __i--) {
                if (String(__pAll[__i]?.chatId || '') === __chatId) {
                  const __amt = __pAll[__i]?.amount;
                  if (__amt) {
                    text = 'مبلغ: ' + __amt + '\nنام بانک: ' + (__pAll[__i]?.bank || '') + '\nصاحب حساب: ' + (__pAll[__i]?.accountHolder || '');
                    __pay = parsePaymentForm(text);
                    console.log('[PROCESS_ADMIN_MSG_FB] amount:', __amt);
                    break;
                  }
                }
              }
            }
          }
        } catch (e: any) { console.log('[PROCESS_ADMIN_MSG_FB_ERR]', e && e.message); }
      }
    }
    if (!__pay.amount || String(__pay.amount).length < 3) return { processed: false };
    const cfg = await getBotConfig();
    const adm = String((cfg && cfg.rubika_admin_chat_id) || '').trim();
    if (!adm) return { processed: false };
    const cmRaw = await AsyncStorage.getItem('@mizan_customer_chat_map');
    const cm = cmRaw ? JSON.parse(cmRaw) : {};
    const chatId = String(cm[customerCode] || '');
    if (!chatId) { console.log('[PROCESS_ADMIN_MSG] no chatId for', customerCode); return { processed: false }; }
    const mapRaw = await AsyncStorage.getItem('@mizan_admin_msg_map');
    const map = mapRaw ? JSON.parse(mapRaw) : {};
    let adminMsgId = '';
    for (const [k, v] of Object.entries(map || {})) {
      if (String(v) === chatId) { adminMsgId = String(k); break; }
    }
    if (!adminMsgId) { console.log('[PROCESS_ADMIN_MSG] no adminMsgId for chatId', chatId); return { processed: false }; }
    const tk = String((cfg as any)?.rubika_token || '').trim();
    if (!tk) return { processed: false };
    const msgId = 'msg_' + Date.now();
    if (invoiceNumber) { (globalThis as any).__pendingInvoiceNumber = invoiceNumber; }
    await handle(tk, adm, text, msgId, adminMsgId);
    (globalThis as any).__pendingInvoiceNumber = null;
    return { processed: true };
  } catch (e: any) { console.log('[PROCESS_ADMIN_MSG_ERR]', e && e.message); return { processed: false }; }
}