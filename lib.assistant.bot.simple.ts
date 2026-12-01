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
const K_CART = (id: string) => '@mizan_bot_cart_' + id;
const K_STATE = (id: string) => '@mizan_bot_state_' + id;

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

async function api(token: string, method: string, body: any): Promise<{ ok: boolean; status?: string; data?: any }> {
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

let _lastSendAt = 0;
const _minGap = 1200;
async function botSend(token: string, chatId: string, text: string, keypad?: any): Promise<string> {
  const now = Date.now();
  const fireAt = Math.max(now, _lastSendAt + _minGap);
  _lastSendAt = fireAt;
  if (fireAt > now) await sleep(fireAt - now);
  const safeText = String(text || '').trim() || '—';
  const buildBody = (withKeypad: boolean) => {
    const body: any = { chat_id: chatId, text: safeText };
    if (withKeypad && keypad && Array.isArray(keypad.rows)) {
      const rows = keypad.rows.map((r: any) => ({
        buttons: (Array.isArray(r.buttons) ? r.buttons : [])
          .map((b: any) => { const l = String(b.button_text || b.text || '').trim(); return l ? { button_text: l.slice(0, 30) } : null; })
          .filter(Boolean),
      })).filter((r: any) => r.buttons.length > 0);
      if (rows.length) { body.chat_keypad = { rows }; body.chat_keypad_type = 'NEW'; }
    }
    return body;
  };
  let r = await api(token, 'sendMessage', buildBody(true));
  let bad = !r.ok;
  if (bad) { r = await api(token, 'sendMessage', buildBody(false)); bad = !r.ok; }
  const msgId = String((r.data && (r.data.message_id || (r.data.result && r.data.result.message_id))) || '');
  return bad ? '' : msgId;
}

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

function row(...texts: string[]) { return { buttons: texts.map(t => ({ button_text: String(t) })) }; }

async function showMenu(t: string, id: string) {
  await botSend(t, id,
    '👋 خوش آمدید\n\nاز منوی زیر یک گزینه را انتخاب کنید:\n• لیست محصولات\n• فرم سفارش\n• سبد خرید',
    { rows: [row(B_LIST), row(B_FORM), row(B_CART)] }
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
  if (nav.length) rows.push({ buttons: nav.map(t => ({ button_text: t })) });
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
  if (ex) ex.qty = Number(ex.qty || 0) + Number(qty);
  else c.push({ code, name, price: Number(price || 0), qty: Number(qty) });
  await setCart(id, c);
  const tot = c.reduce((s, it) => s + Number(it.price || 0) * Number(it.qty || 0), 0);
  await clearState(id);
  await botSend(t, id, '✅ افزوده شد: ' + name + ' × ' + qty + '\n\n🛒 جمع سبد: ' + fmt(tot) + ' افغانی\n\nادامه انتخاب، سبد یا ثبت نهایی؟',
    { rows: [row(B_LIST), row(B_CART), row(B_DONE)] });
}

async function issueInv(t: string, id: string, st: any, cart: any[]) {
  let cc = '';
  try { const f = await findCustomerByPhoneOffline(st.phone || ''); if (f) cc = String(f.customer_code || f.code || ''); if (!cc) cc = await generateCustomerCode(); } catch { cc = 'M' + Date.now(); }
  let inv = '';
  try { inv = 'BOT-' + (await generateInvoiceNumber()); } catch { inv = 'BOT-' + Date.now(); }
  let tot = 0; cart.forEach((it: any) => { tot += Number(it.price || 0) * Number(it.qty || 0); });
  const items = cart.map((it: any) => ({ code: String(it.code), name: String(it.name), qty: Number(it.qty || 0), priceUnit: Number(it.price || 0), total: Number(it.price || 0) * Number(it.qty || 0) }));
  try {
    await issueAssistantInvoice({
      id: 'inv_' + Date.now(), invoice_number: inv,
      customer_name: String(st.name || ''), customer_phone: String(st.phone || ''),
      customer_address: String(st.address || ''), customer_shipping: String(st.shipping || ''),
      customer_code: cc, items, total_amount: tot, status: 'issued',
      created_at: new Date().toISOString(), source: 'rubika',
    });
  } catch (e: any) { console.log('[INV_ERR]', e && e.message); }
  let tx = '🧾 فاکتور دستیار صادر شد\n\n🔢 شماره: ' + inv + '\n🆔 کد مشتری: ' + cc + '\n\n';
  items.forEach((it, i) => { tx += (i + 1) + '. ' + it.name + '\n   ' + it.qty + ' × ' + fmt(it.priceUnit) + ' = ' + fmt(it.total) + '\n'; });
  tx += '\n💰 مبلغ قابل پرداخت: ' + fmt(tot) + ' افغانی\n\nبرای ثبت واریز، روی همین فاکتور ریپلای بزنید و مبلغ را بفرستید.';
  await botSend(t, id, tx, { rows: [row(B_HOME)] });
  try {
    const cfg = await getBotConfig();
    const adm = String((cfg && cfg.rubika_admin_chat_id) || '').trim();
    if (adm) {
      let at = '📬 فاکتور جدید\n\n🔢 ' + inv + '\n👤 ' + (st.name || '-') + '\n📞 ' + (st.phone || '-') + '\n📍 ' + (st.address || '-') + '\n🚚 ' + (st.shipping || '-') + '\n🆔 ' + cc + '\n\n';
      items.forEach((it) => { at += '• ' + it.name + ' (' + it.code + ') × ' + it.qty + ' = ' + fmt(it.total) + '\n'; });
      at += '\n💰 ' + fmt(tot);
      await botSend(t, adm, at);
    }
  } catch {}
}

const _mzLock = new Map<string, Promise<void>>();
const _mzSeen = new Map<string, number>();
function _mzSkip(id: string, txt: string, mid: string | null): boolean {
  const now = Date.now();
  for (const [k, ts] of _mzSeen) if (now - ts > 60000) _mzSeen.delete(k);
  const key = String(id) + '::' + String(mid || txt || '').trim();
  const prev = _mzSeen.get(key);
  if (prev && now - prev < 4000) return true;
  _mzSeen.set(key, now);
  return false;
}
async function _mzRun(id: string, fn: () => Promise<void>): Promise<void> {
  const key = String(id);
  while (_mzLock.has(key)) await _mzLock.get(key);
  let rel: () => void = () => {};
  const pr = new Promise<void>(r => { rel = r; });
  _mzLock.set(key, pr);
  try { await fn(); } finally { _mzLock.delete(key); rel(); }
}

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

function _mzForm(prods: any[], cfg: any, cartItems?: any[]): string {
  const u = _mzUnits(prods, cfg);
  const cols = ['ردیف', 'کد مدل']; if (u.showPack) cols.push(u.packLabel); if (u.showBase) cols.push(u.baseLabel);
  const head = cols.join(' | '); const sep = '-'.repeat(Math.max(24, head.length + 14));
  const cartArr = Array.isArray(cartItems) ? cartItems : [];
  let rows = '';
  for (let i = 1; i <= 15; i++) {
    const fa = String(i).replace(/[0-9]/g, (d: string) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
    const pad = i < 10 ? ' ' + fa + ' ' : fa;
    const ci = cartArr[i - 1];
    const codeCell = ci && ci.code ? String(ci.code) : '       ';
    const packCell = ci && ci.qty ? String(ci.qty) : '         ';
    const c = [pad, codeCell]; if (u.showPack) c.push(packCell); if (u.showBase) c.push('        ');
    rows += c.join(' | ') + '\n' + sep + '\n';
  }
  return [
    '⚖️ میزان', 'حساب‌ها دقیق، معاملات امن، ذهن آسوده',
    '---------------------------------------',
    '🧾 فرم سفارش فروش',
    '---------------------------------------',
    'نام:', '---------------------------------------',
    'تلفن:', '---------------------------------------',
    'آدرس:', '---------------------------------------',
    'باربری:', '---------------------------------------',
    head, sep, rows.trimEnd(),
    '---------------------------------------',
    'توضیحات:', '---------------------------------------',
    'فرم را کپی کنید، در ستون‌ها پر کنید و بفرستید.',
  ].join('\n');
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
      const codeNorm = toLatin(codeRaw).toLowerCase(); if (!codeNorm) continue;
      const prod = (prods || []).find(p => p && toLatin(String(p.code || '')).trim().toLowerCase() === codeNorm);
      const idx0 = hasNo ? 2 : 1;
      let packQty = 0, baseQty = 0;
      if (u.showPack && u.showBase) { packQty = parseInt(dig(parts[idx0] || '0'), 10) || 0; baseQty = parseInt(dig(parts[idx0 + 1] || '0'), 10) || 0; }
      else if (u.showPack) { packQty = parseInt(dig(parts[idx0] || '0'), 10) || 0; }
      else if (u.showBase) { baseQty = parseInt(dig(parts[idx0] || '0'), 10) || 0; }
      if (packQty <= 0 && baseQty <= 0) packQty = 1;
      const packSize = Number((prod && (prod.pack_size || prod.items_per_pack)) || 1) || 1;
      const unitPrice = Number((prod && (prod.price || prod.sale_price || prod.price_unit)) || 0) || 0;
      const qtyUnits = (packQty * packSize) + baseQty;
      items.push({ code: prod ? String(prod.code) : codeRaw, name: prod ? String(prod.name || prod.title || codeRaw) : ('کد ' + codeRaw), found: Boolean(prod), packQty, baseQty, packLabel: u.packLabel, baseLabel: u.baseLabel, unitPrice, lineTotal: qtyUnits * unitPrice });
    }
  }
  const subtotal = items.reduce((a, b) => a + Number(b.lineTotal || 0), 0);
  return { info, items, subtotal, discount: 0, payable: subtotal, paid: 0, remaining: subtotal };
}

function _mzPreview(draft: any): string {
  const out = ['⚖️ میزان', 'حساب‌ها دقیق، معاملات امن، ذهن آسوده', '---------------------------------------', '🧾 پیش‌نمایش فاکتور فروش (قابل ویرایش)', '---------------------------------------',
    'نام: ' + (draft.info.name || '-'), 'تلفن: ' + (draft.info.phone || '-'), 'آدرس: ' + (draft.info.address || '-'), 'باربری: ' + (draft.info.shipping || '-')];
  if (draft.info.note) out.push('توضیحات: ' + draft.info.note);
  out.push('---------------------------------------');
  draft.items.forEach((it: any, i: number) => {
    const qp: string[] = []; if (it.packQty > 0) qp.push(it.packQty + ' ' + it.packLabel); if (it.baseQty > 0) qp.push(it.baseQty + ' ' + it.baseLabel);
    out.push((i + 1) + ') ' + it.name + ' [' + it.code + ']' + (it.found ? '' : ' (بررسی شود)'));
    out.push('   تعداد: ' + (qp.join(' + ') || '0') + ' | فی: ' + fmt(it.unitPrice) + ' | جمع: ' + fmt(it.lineTotal));
    out.push('---------------------------------------');
  });
  out.push('جمع اقلام: ' + fmt(draft.subtotal), 'تخفیف: ' + fmt(draft.discount), 'قابل پرداخت: ' + fmt(draft.payable), 'پرداخت: ' + fmt(draft.paid), 'مانده: ' + fmt(draft.remaining), '---------------------------------------', 'برای تایید نهایی کلمه «تایید» بفرستید؛ یا فرم اصلاح‌شده را بفرستید.');
  return out.join('\n');
}

async function _mzOrderHook(t: string, id: string, raw: string, low: string, st: any): Promise<boolean> {
  const prods = await getProducts().catch(() => []);
  const cfg = await getBotConfig().catch(() => ({}));
  if (raw === '🧾 فرم سفارش' || raw === 'فرم سفارش' || raw === 'سفارش فروش' || raw === 'فرم') {
    await setState(id, { step: 'mz_form' });
    await botSend(t, id, _mzForm(prods, cfg), { rows: [row(B_HOME)] });
    return true;
  }
  if (st && st.step === 'mz_form') {
    const draft = _mzParse(raw, prods, cfg);
    if (!draft.items.length) { await botSend(t, id, 'هیچ ردیف کالای معتبری در فرم ندیدم.', { rows: [row(B_HOME)] }); return true; }
    await setState(id, { step: 'mz_preview', draft });
    await botSend(t, id, _mzPreview(draft), { rows: [row('تایید', B_HOME)] });
    return true;
  }
  if (st && st.step === 'mz_preview') {
    if (raw === 'تایید' || low === 'confirm') {
      const d = st.draft || { info: {}, items: [] };
      const finalSt = { step: 'done', name: d.info.name || '', phone: d.info.phone || '', address: d.info.address || '', shipping: d.info.shipping || '' };
      const cart = (d.items || []).map((x: any) => ({ code: x.code, name: x.name, qty: (x.packQty || 0) + (x.baseQty || 0), price: x.unitPrice || 0 }));
      await clearState(id);
      await setCart(id, []);
      await issueInv(t, id, finalSt, cart);
      return true;
    }
    const nextDraft = _mzParse(raw, prods, cfg);
    const merged = nextDraft.items.length ? nextDraft : { ...st.draft, info: { ...(st.draft && st.draft.info || {}), ...(nextDraft.info || {}) } };
    await setState(id, { step: 'mz_preview', draft: merged });
    await botSend(t, id, _mzPreview(merged), { rows: [row('تایید', B_HOME)] });
    return true;
  }
  return false;
}

async function handle(t: string, id: string, text: string): Promise<void> {
  return _mzRun(id, async () => {
    if (_mzSkip(id, text, null)) return;
    return _mzHandleInner(t, id, text);
  });
}

async function _mzHandleInner(t: string, id: string, text: string): Promise<void> {
  const raw = normText(text);
  const low = toLatin(raw);
  const st = await getState(id);

  if (await _mzOrderHook(t, id, raw, low, st)) return;

  if (low === '/reset' || low === 'reset' || raw === 'ریست') {
    try { await AsyncStorage.removeItem(K_OFFSET); (globalThis as any).__mzEmptyCount = 0; (globalThis as any).__mzWebhookCleared = false; } catch {}
    await clearState(id);
    await botSend(t, id, '♻️ ربات ریست شد. لطفاً دوباره /start را بزنید.');
    return;
  }

  if (low === '/start' || raw === B_HOME || raw === 'منو') { await clearState(id); await showMenu(t, id); return; }
  if (raw === B_CART) { await clearState(id); await showCart(t, id); return; }
  if (raw === B_LIST) { await showList(t, id, 1); return; }
  if (raw === 'بعدی ➡️') { await showList(t, id, Number((st && st.page) || 1) + 1); return; }
  if (raw === '⬅️ قبلی') { await showList(t, id, Number((st && st.page) || 1) - 1); return; }

  if (raw === B_DONE) {
    const c = await getCart(id);
    if (!c.length) { await botSend(t, id, '🛒 سبد خرید خالی است.', { rows: [row(B_LIST), row(B_HOME)] }); return; }
    await setState(id, { step: 'ask_name' });
    await botSend(t, id, '📝 نام و نام خانوادگی خود را بنویسید.', { rows: [row(B_HOME)] });
    return;
  }

  if (raw.startsWith('🗑️ حذف ')) {
    const i = parseInt(dig(raw.slice(6)), 10) - 1;
    const c = await getCart(id);
    if (i >= 0 && i < c.length) { c.splice(i, 1); await setCart(id, c); }
    await showCart(t, id); return;
  }

  if (st && st.step) {
    if (st.step === 'ask_qty') {
      if (low === '0') { await clearState(id); await botSend(t, id, 'تعداد انتخاب نشد.', { rows: [row(B_LIST), row(B_HOME)] }); return; }
      const n = parseInt(dig(raw), 10);
      if (!n || n <= 0 || n > 999) { await botSend(t, id, '⚠️ عدد بین 1 تا 999 وارد کنید.', { rows: [row('1', '2', '3'), row(B_BACK)] }); return; }
      await addAndNext(t, id, st.code, st.name, st.price, n); return;
    }
    if (st.step === 'list') {
      if (raw === B_BACK) { await clearState(id); await showMenu(t, id); return; }
      const n = parseInt(dig(raw), 10);
      const codes: string[] = Array.isArray(st.codes) ? st.codes : [];
      if (n >= 1 && n <= codes.length) {
        let prods: any[] = []; try { prods = (await getProducts()) || []; } catch {}
        const pr = prods.find(x => String(x.code) === String(codes[n - 1]));
        if (pr) { await setState(id, { step: 'ask_qty', code: String(pr.code), name: String(pr.name), price: Number(pr.price || 0) }); await askQty(t, id, pr.name, pr.price); return; }
      }
      await botSend(t, id, '⚠️ شماره نامعتبر.', { rows: [row(B_LIST), row(B_HOME)] }); return;
    }
    if (st.step === 'ask_name') {
      if (raw.length < 3) { await botSend(t, id, '⚠️ نام کوتاه است.'); return; }
      await setState(id, { step: 'ask_phone', name: raw.slice(0, 60) });
      await botSend(t, id, '📞 ' + raw.slice(0, 30) + ' — شماره تماس؟ (مثال: 0700000000)', { rows: [row(B_HOME)] }); return;
    }
    if (st.step === 'ask_phone') {
      const ph = toLatin(raw).replace(/[^0-9]/g, '');
      if (ph.length < 8) { await botSend(t, id, '⚠️ شماره نامعتبر. مثال: 0700000000'); return; }
      await setState(id, { step: 'ask_address', name: st.name, phone: ph });
      await botSend(t, id, '📍 آدرس؟', { rows: [row(B_HOME)] }); return;
    }
    if (st.step === 'ask_address') {
      if (raw.length < 5) { await botSend(t, id, '⚠️ آدرس کوتاه است.'); return; }
      await setState(id, { step: 'ask_shipping', name: st.name, phone: st.phone, address: raw.slice(0, 200) });
      await botSend(t, id, '🚚 باربری؟ (اگر ندارد: ندارد)', { rows: [row('باربری ندارد'), row(B_HOME)] }); return;
    }
    if (st.step === 'ask_shipping') {
      const c = await getCart(id);
      if (!c.length) { await clearState(id); await showMenu(t, id); return; }
      const finalSt = { step: 'done', name: st.name, phone: st.phone, address: st.address, shipping: raw.slice(0, 80) };
      await clearState(id); await setCart(id, []);
      await issueInv(t, id, finalSt, c); return;
    }
  }

  if (low && /^[0-9A-Za-z_-]{1,20}$/.test(low) && /[0-9]/.test(low)) {
    let prods: any[] = []; try { prods = (await getProducts()) || []; } catch {}
    const pr = prods.find(x => String(x.code).trim().toLowerCase() === low);
    if (pr) { await setState(id, { step: 'ask_qty', code: String(pr.code), name: String(pr.name), price: Number(pr.price || 0) }); await askQty(t, id, pr.name, pr.price); return; }
    await botSend(t, id, '🤔 کد «' + raw + '» یافت نشد.\n\nاز «لیست محصولات» استفاده کنید یا کد را دقیق بفرستید.', { rows: [row(B_LIST), row(B_HOME)] }); return;
  }

  await botSend(t, id, '👋 متوجه نشدم.\n\nاز منوی زیر انتخاب کنید یا کد محصول را بفرستید.', { rows: [row(B_LIST), row(B_FORM), row(B_CART), row(B_HOME)] });
}

let _timer: any = null;
let _busy = false;
let _delay = 1500;
let _errCount = 0;

function schedule() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
  const d = Math.max(500, _delay);
  _timer = setTimeout(async () => {
    _timer = null;
    try { await processRubikaUpdatesSimple(''); _errCount = 0; }
    catch (e: any) { _errCount = (_errCount || 0) + 1; _delay = Math.min(8000, 900 * Math.pow(2, Math.min(_errCount, 4))); }
    finally { _busy = false; schedule(); }
  }, d);
}

export function startBotPolling(token: string) {
  stopBotPolling();
  if (!token) { console.log('[BOT_SIMPLE] NO TOKEN — polling not started'); return; }
  _delay = 800; _errCount = 0; console.log('[BOT_SIMPLE] STARTED');
  schedule();
}

export function stopBotPolling() {
  if (_timer) { clearTimeout(_timer); _timer = null; console.log('[BOT_SIMPLE] STOPPED'); }
}

export async function processRubikaUpdatesSimple(tokenIn: string): Promise<{ ok: boolean; processed: number; error?: string }> {
  if (_busy) return { ok: true, processed: 0 };
  _busy = true;
  let processed = 0;
  try {
    let token = String(tokenIn || '').trim();
    if (!token) { const cfg = await getBotConfig(); token = String((cfg && cfg.rubika_token) || '').trim(); }
    if (!token) { _delay = 5000; return { ok: false, processed: 0, error: 'NO_TOKEN' }; }

    if (!(globalThis as any).__mzWebhookCleared) {
      try { await api(token, 'updateBotEndpoints', { url: '' }); (globalThis as any).__mzWebhookCleared = true; } catch {}
    }

    let off = ''; try { off = String((await AsyncStorage.getItem(K_OFFSET)) || ''); } catch {}

    for (let it = 0; it < 4; it++) {
      const body: any = { limit: 50 }; if (off) body.offset_id = off;
      const r = await api(token, 'getUpdates', body);
      if (!r.ok) {
        _errCount = (_errCount || 0) + 1;
        _delay = Math.min(8000, 1200 * Math.pow(2, Math.min(_errCount, 4)));
        break;
      }
      const ups = (r.data && r.data.data && Array.isArray(r.data.data.updates)) ? r.data.data.updates : [];
      if (!ups.length) {
        const cnt = ((globalThis as any).__mzEmptyCount || 0) + 1;
        (globalThis as any).__mzEmptyCount = cnt;
        if (cnt >= 15) { try { await AsyncStorage.removeItem(K_OFFSET); (globalThis as any).__mzEmptyCount = 0; } catch {} }
        break;
      }
      (globalThis as any).__mzEmptyCount = 0;
      const tasks: Promise<void>[] = [];
      for (const u of ups) {
        try {
          const msg = u.new_message || u.message || null;
          const cb = u.callback_query || null;
          const chatId = String(u.chat_id || (msg && msg.chat_id) || (cb && cb.chat_id) || '');
          if (!chatId || chatId.charAt(0) === 'c') continue;
          const txt = normText((msg && (msg.text || msg.caption)) || '');
          if (!txt) continue;
          tasks.push(handle(token, chatId, txt).then(() => { processed++; }).catch((e: any) => console.log('[HANDLE_ERR]', e && e.message)));
        } catch (e: any) { console.log('[HANDLE_ERR]', e && e.message); }
      }
      if (tasks.length) await Promise.allSettled(tasks);
      const next = String((r.data && (r.data.next_offset_id || (r.data.data && r.data.data.next_offset_id))) || '').trim();
      if (next && next !== off) { off = next; try { await AsyncStorage.setItem(K_OFFSET, next); } catch {} }
      else break;
    }
    _delay = processed > 0 ? 900 : 1800;
    return { ok: true, processed };
  } catch (e: any) { _delay = 5000; return { ok: false, processed, error: String((e && e.message) || e) }; }
  finally { _busy = false; }
}