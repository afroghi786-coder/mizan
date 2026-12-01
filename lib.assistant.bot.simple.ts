// ============ دستیار فروش — نسخه ساده و مطمئن ============
import AsyncStorage from './lib.storage';
import { Platform } from 'react-native';
import { getBotConfig } from './lib.assistant';
import { getProducts, generateInvoiceNumber, findCustomerByPhoneOffline, generateCustomerCode } from './lib.offline';

const RUBIKA_BASE = Platform.OS === 'web'
  ? 'https://mizan-rubika-proxy.mizan1740.workers.dev'
  : 'https://botapi.rubika.ir/v3';

const K_OFFSET = '@mz_off_v3';
const K_STATE = (id) => '@mz_st_v3_' + id;
const K_CART = (id) => '@mz_ct_v3_' + id;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function fmt(n) { return Number(n || 0).toLocaleString('en-US'); }
function toLatin(s) {
  const fa = '\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9';
  const ar = '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669';
  return String(s || '').replace(/[\u06F0-\u06F9\u0660-\u0669]/g, (c) => {
    const i = fa.indexOf(c); if (i >= 0) return String(i);
    const j = ar.indexOf(c); return j >= 0 ? String(j) : c;
  });
}
function dig(s) { return toLatin(String(s || '')).replace(/[^0-9]/g, ''); }
function normPhone(raw) {
  let d = dig(raw);
  if (d.startsWith('0093')) d = d.slice(4);
  else if (d.startsWith('93')) d = d.slice(2);
  if (d.startsWith('0')) d = d.slice(1);
  return d.length === 9 ? d : '';
}
function normText(s) { return String(s || '').replace(/\u200c/g, '').trim(); }

let _hitRateLimit = false;
export function consumeBotRateLimitFlag() { const v = _hitRateLimit; _hitRateLimit = false; return v; }
async function api(token, method, body) {
  const url = RUBIKA_BASE + "/" + token + "/" + method;
  for (let a = 0; a < 2; a++) {
    try {
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const tm = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch {} }, 12000) : null;
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}), signal: ctrl ? ctrl.signal : undefined });
      if (tm) clearTimeout(tm);
      const raw = await res.text();
      let d = null; try { d = JSON.parse(raw); } catch {}
      const st = String((d && d.status) || "");
      if (st === "TOO_REQUESTS") { _hitRateLimit = true; return { ok: false, data: d, status: st }; }
      if (!res.ok) { if (a === 0) { await sleep(800); continue; } return { ok: false, data: d, status: "HTTP" + res.status }; }
      return { ok: true, data: d, status: st };
    } catch (e) { if (a === 0) { await sleep(700); continue; } return { ok: false, data: null, status: "NET" }; }
  }
  return { ok: false, data: null, status: "FAIL" };
}
let _lastSendAt = 0;
let _sendCooldownMs = 3000;
async function botSend(token, chatId, text, keypad) {
  const gap = Date.now() - _lastSendAt;
  if (gap < _sendCooldownMs) await sleep(_sendCooldownMs - gap);
  const safeText = String(text || "").trim() || "پیام";
  const buildBody = (withKeypad) => {
    const b = { chat_id: chatId, text: safeText };
    if (withKeypad && keypad && Array.isArray(keypad.rows)) {
      const rows = keypad.rows.map((r, rIdx) => ({ buttons: (Array.isArray(r.buttons) ? r.buttons : []).map((b2, bIdx) => { const l = String(b2.button_text || b2.text || "").trim(); return l ? { id: String(b2.id || b2.value || (rIdx + "_" + bIdx)).slice(0, 32), type: "Simple", button_text: l.slice(0, 30) } : null; }).filter(Boolean) })).filter((r) => r.buttons.length > 0);
      if (rows.length) { b.chat_keypad = { rows }; b.chat_keypad_type = "NEW"; }
    }
    return b;
  };
  let r = await api(token, "sendMessage", buildBody(true));
  let badStatus = !r.ok || r.status === "INVALID_INPUT" || r.status === "ERROR" || r.status === "TOO_REQUESTS";
  if (badStatus && r.status !== "TOO_REQUESTS") {
    r = await api(token, "sendMessage", buildBody(false));
    badStatus = !r.ok || r.status === "INVALID_INPUT" || r.status === "ERROR" || r.status === "TOO_REQUESTS";
  }
  if (r.status === "TOO_REQUESTS") {
    _hitRateLimit = true;
    _sendCooldownMs = Math.min(15000, Math.max(6000, _sendCooldownMs + 3000));
    await sleep(Math.min(6000, _sendCooldownMs));
    r = await api(token, "sendMessage", buildBody(true));
    badStatus = !r.ok || r.status === "INVALID_INPUT" || r.status === "ERROR" || r.status === "TOO_REQUESTS";
    if (badStatus && r.status !== "TOO_REQUESTS") {
      r = await api(token, "sendMessage", buildBody(false));
      badStatus = !r.ok || r.status === "INVALID_INPUT" || r.status === "ERROR" || r.status === "TOO_REQUESTS";
    }
    if (r.status === "TOO_REQUESTS") {
      _sendCooldownMs = Math.min(15000, Math.max(6000, _sendCooldownMs + 2000));
    }
  } else if (!badStatus) {
    _sendCooldownMs = Math.max(3000, Math.floor(_sendCooldownMs * 0.85));
  }
  _lastSendAt = Date.now();
  console.log("[BOT_SEND]", chatId, "ok="+(!badStatus), "st="+r.status, "cd="+_sendCooldownMs, !badStatus ? "" : JSON.stringify(r.data||{}).slice(0,160));
  return !badStatus ? String((r.data && (r.data.message_id || (r.data.result && r.data.result.message_id))) || "") : "";
}
async function getCart(id) {
  try { const r = await AsyncStorage.getItem(K_CART(id)); const a = r ? JSON.parse(r) : []; return Array.isArray(a) ? a : []; } catch { return []; }
}
async function setCart(id, c) { try { await AsyncStorage.setItem(K_CART(id), JSON.stringify(c || [])); } catch {} }
async function getState(id) {
  try { const r = await AsyncStorage.getItem(K_STATE(id)); return r ? JSON.parse(r) : null; } catch { return null; }
}
async function setState(id, s) { try { await AsyncStorage.setItem(K_STATE(id), JSON.stringify(s || {})); } catch {} }
async function clearState(id) { try { await AsyncStorage.removeItem(K_STATE(id)); } catch {} }

const B_HOME = '\u{1F3E0} شروع';
const B_BACK = '\u{1F519} برگشت';
const B_CART = '\u{1F6D2} سبد من';
const B_NEXT = '1\uFE0F\u20E3 کد بعدی';
const B_LIST = '2\uFE0F\u20E3 دیدن محصولات';
const B_DONE = '\u2705 ثبت سفارش';
function row() { const out = []; for (let i = 0; i < arguments.length; i++) out.push({ button_text: String(arguments[i]) }); return { buttons: out }; }

async function showMenu(t, id) {
  await botSend(t, id, '\u{1F44B} خوش آمدید\n\nبرای خرید فقط کد محصول را بفرستید.\nمثل: 125\n\nاگر کد را نمی‌دانید دکمه پایین را بزنید.', { rows: [row(B_LIST), row(B_CART)] });
}

async function showList(t, id, page) {
  let p = []; try { p = (await getProducts()) || []; } catch {}
  if (!p.length) { await botSend(t, id, '\u{1F4E6} هنوز محصولی ثبت نشده است.', { rows: [row(B_HOME)] }); return; }
  const per = 4;
  const tp = Math.max(1, Math.ceil(p.length / per));
  let pg = Number(page || 1); if (pg < 1) pg = 1; if (pg > tp) pg = tp;
  const sl = p.slice((pg - 1) * per, (pg - 1) * per + per);
  let tx = '\u{1F6CD} محصولات (صفحه ' + pg + ' از ' + tp + ')\n\n';
  sl.forEach((x, i) => { tx += (i + 1) + '. ' + x.name + '\n   کد ' + x.code + ' — ' + fmt(x.price) + ' افغانی\n\n'; });
  tx += 'شماره محصول را بفرستید (مثل: 2)';
  const rows = [];
  rows.push({ buttons: sl.map((x, i) => ({ button_text: String(i + 1) })) });
  const nav = [];
  if (pg > 1) nav.push({ button_text: '⬅️' });
  if (pg < tp) nav.push({ button_text: '➡️' });
  if (nav.length) rows.push({ buttons: nav });
  rows.push(row(B_CART));
  await setState(id, { step: 'list', page: pg, codes: sl.map((x) => String(x.code)) });
  await botSend(t, id, tx, { rows });
}

async function showCart(t, id) {
  const c = await getCart(id);
  if (!c.length) { await botSend(t, id, '🛒 سبد شما خالی است.\nکد محصول را بفرستید.', { rows: [row(B_LIST), row(B_HOME)] }); return; }
  let tot = 0; let tx = '🛒 سبد شما:\n\n';
  c.forEach((it, i) => {
    const s = Number(it.price || 0) * Number(it.qty || 0); tot += s;
    tx += (i + 1) + '. ' + it.name + '\n   × ' + it.qty + ' = ' + fmt(s) + '\n\n';
  });
  tx += '\u{1F4B0} جمع: ' + fmt(tot) + ' افغانی';
  const rows = c.map((x, i) => row('\u{1F5D1} حذف ' + (i + 1)));
  rows.push(row(B_DONE)); rows.push(row(B_LIST, B_HOME));
  await botSend(t, id, tx, { rows });
}

async function askQty(t, id, name, price) {
  await botSend(t, id, '\u2705 ' + name + '\n\u{1F4B0} ' + fmt(price) + ' افغانی\n\nچند عدد می‌خواهید؟ عدد بفرستید (مثل: 2)\nاگر نمی‌خواهید «0» بفرستید.',
    { rows: [row('1', '2', '3'), row('0'), row(B_BACK)] });
}

async function addAndNext(t, id, code, name, price, qty) {
  const c = await getCart(id);
  const ex = c.find((x) => String(x.code) === String(code));
  if (ex) ex.qty = Number(ex.qty || 0) + Number(qty);
  else c.push({ code, name, price: Number(price || 0), qty: Number(qty) });
  await setCart(id, c);
  const tot = c.reduce((s, it) => s + Number(it.price || 0) * Number(it.qty || 0), 0);
  await clearState(id);
  await botSend(t, id, '\u2705 ثبت شد: ' + name + ' × ' + qty + '\n\n🛒 جمع سبد: ' + fmt(tot) + ' افغانی\n\nمحصول دیگری هم می‌خواهید؟',
    { rows: [row(B_NEXT), row(B_CART, B_DONE)] });
}

async function issueInv(t, id, st, cart) {
  const phone = String(st.phone || '');
  let cc = '';
  try { const f = await findCustomerByPhoneOffline(phone); if (f) cc = String(f.customer_code || f.code || ''); if (!cc) cc = await generateCustomerCode(); } catch { cc = 'M' + Date.now(); }
  let inv = '';
  try { inv = 'BOT-' + (await generateInvoiceNumber()); } catch { inv = 'BOT-' + Date.now(); }
  let tot = 0; cart.forEach((it) => { tot += Number(it.price || 0) * Number(it.qty || 0); });
  const items = cart.map((it) => ({ code: String(it.code), name: String(it.name), qty: Number(it.qty || 0), priceUnit: Number(it.price || 0), total: Number(it.price || 0) * Number(it.qty || 0) }));
  try {
    const am = await import('./lib.assistant');
    await am.issueAssistantInvoice({
      id: 'inv_' + Date.now(), invoice_number: inv, customer_name: String(st.name || ''),
      customer_phone: phone, customer_address: String(st.address || ''), customer_shipping: String(st.shipping || ''),
      customer_code: cc, items, total_amount: tot, status: 'issued',
      created_at: new Date().toISOString(), source: 'rubika',
    });
  } catch (e) { console.log('[INV_ERR]', e && e.message); }
  let tx = '\u{1F9FE} سفارش شما ثبت شد\n\n\u{1F522} شماره سفارش: ' + inv + '\n\u{1F194} کد مشتری: ' + cc + '\n\n';
  items.forEach((it, i) => { tx += (i + 1) + '. ' + it.name + '\n   ' + it.qty + ' × ' + fmt(it.priceUnit) + ' = ' + fmt(it.total) + '\n'; });
  tx += '\n\u{1F4B0} مبلغ کل: ' + fmt(tot) + ' افغانی\n\nبا تشکر از خرید شما 🙏';
  await botSend(t, id, tx, { rows: [row(B_HOME)] });
  try {
    const cfg = await getBotConfig();
    const adm = String((cfg && cfg.rubika_admin_chat_id) || '').trim();
    if (adm) {
      let at = '\u{1F4EC} سفارش جدید\n\n\u{1F522} ' + inv + '\n\u{1F464} ' + (st.name || '-') + '\n\u{1F4DE} ' + phone + '\n\u{1F4CD} ' + (st.address || '-') + '\n\u{1F69A} ' + (st.shipping || '-') + '\n\n';
      items.forEach((it) => { at += '• ' + it.name + ' (' + it.code + ') × ' + it.qty + ' = ' + fmt(it.total) + '\n'; });
      at += '\n\u{1F4B0} ' + fmt(tot);
      await botSend(t, adm, at);
    }
  } catch {}
}

async function handle(t, id, text) {
  return await _mzRun(id, async () => { if (_mzSkip(id, text, null)) return; return await _mzHandleInner(t, id, text); });
}
async function _mzHandleInner(t, id, text) {
  const raw = normText(text);
  const low = toLatin(raw);
  const st = await getState(id);
  if (await _mzOrderHook(t, id, raw, low, st)) return;

  if (low === '/start' || raw === B_HOME || raw === 'منو') { await clearState(id); await showMenu(t, id); return; }
  if (raw === B_CART) { await clearState(id); await showCart(t, id); return; }
  if (raw === B_LIST) { await showList(t, id, 1); return; }
  if (raw === '➡️') { await showList(t, id, Number((st && st.page) || 1) + 1); return; }
  if (raw === '⬅️') { await showList(t, id, Number((st && st.page) || 1) - 1); return; }

  if (raw === B_DONE) {
    const c = await getCart(id);
    if (!c.length) { await botSend(t, id, '⚠️ سبد خالی است.', { rows: [row(B_LIST), row(B_HOME)] }); return; }
    await setState(id, { step: 'ask_name' });
    await botSend(t, id, '\u{1F4DD} نام و نام خانوادگی خود را بنویسید.', { rows: [row(B_HOME)] });
    return;
  }

  if (raw.indexOf('\u{1F5D1} حذف ') === 0) {
    const i = parseInt(dig(raw.slice(5)), 10) - 1;
    const c = await getCart(id);
    if (i >= 0 && i < c.length) { c.splice(i, 1); await setCart(id, c); }
    await showCart(t, id); return;
  }

  if (st && st.step) {
    if (st.step === 'ask_qty') {
      if (low === '0') { await clearState(id); await botSend(t, id, 'باشه، اضافه نشد.', { rows: [row(B_NEXT), row(B_HOME)] }); return; }
      const n = parseInt(dig(raw), 10);
      if (!n || n <= 0 || n > 999) { await botSend(t, id, '\u26A0\uFE0F عدد بین 1 تا 999 بفرستید.', { rows: [row('1', '2', '3'), row(B_BACK)] }); return; }
      await addAndNext(t, id, st.code, st.name, st.price, n); return;
    }
    if (st.step === 'list') {
      if (raw === B_BACK) { await clearState(id); await showMenu(t, id); return; }
      const n = parseInt(dig(raw), 10);
      const codes = Array.isArray(st.codes) ? st.codes : [];
      if (n >= 1 && n <= codes.length) {
        let p = []; try { p = (await getProducts()) || []; console.log('[BOT_PROD] count='+p.length); } catch (pe) { console.log('[BOT_PROD_ERR]', pe && pe.message); }
        const pr = p.find((x) => String(x.code) === String(codes[n - 1]));
        if (pr) { await setState(id, { step: 'ask_qty', code: String(pr.code), name: String(pr.name), price: Number(pr.price || 0) }); await askQty(t, id, pr.name, pr.price); return; }
      }
      await botSend(t, id, '\u26A0\uFE0F شماره معتبر نیست.', { rows: [row(B_LIST), row(B_HOME)] }); return;
    }
    if (st.step === 'ask_name') {
      if (raw.length < 3) { await botSend(t, id, '\u26A0\uFE0F نام کامل را بنویسید.'); return; }
      await setState(id, { step: 'ask_phone', name: raw.slice(0, 60) });
      await botSend(t, id, '\u{1F4DE} ' + raw.slice(0, 30) + ' جان، شماره تلفن را بنویسید.\nمثل: 0700000000', { rows: [row(B_HOME)] }); return;
    }
    if (st.step === 'ask_phone') {
      const ph = normPhone(raw);
      if (!ph) { await botSend(t, id, '\u26A0\uFE0F شماره درست نیست. مثل: 0700000000'); return; }
      await setState(id, { step: 'ask_address', name: st.name, phone: '0' + ph });
      await botSend(t, id, '\u{1F4CD} آدرس خود را بنویسید.\nشهر و ولسوالی هم بنویسید.', { rows: [row(B_HOME)] }); return;
    }
    if (st.step === 'ask_address') {
      if (raw.length < 5) { await botSend(t, id, '\u26A0\uFE0F آدرس کامل را بنویسید.'); return; }
      await setState(id, { step: 'ask_shipping', name: st.name, phone: st.phone, address: raw.slice(0, 200) });
      await botSend(t, id, '\u{1F69A} با کدام باربری بفرستیم؟\nنام باربری را بنویسید.', { rows: [row('بدون باربری'), row(B_HOME)] }); return;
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
    let p = []; try { p = (await getProducts()) || []; } catch {}
    const pr = p.find((x) => String(x.code).trim() === low);
    if (pr) { await setState(id, { step: 'ask_qty', code: String(pr.code), name: String(pr.name), price: Number(pr.price || 0) }); await askQty(t, id, pr.name, pr.price); return; }
    await botSend(t, id, '\u{1F914} کد «' + raw + '» را پیدا نکردم.\n\nکد را دوباره بفرستید یا دکمه پایین را بزنید.',
      { rows: [row(B_LIST), row(B_HOME)] }); return;
  }

  await botSend(t, id, '\u{1F44B} متوجه نشدم.\n\nبرای خرید فقط کد محصول را بفرستید (مثل: 125).\nاگر کد را نمی‌دانید دکمه پایین را بزنید.',
    { rows: [row(B_LIST), row(B_CART), row(B_HOME)] });
}

// ============ حلقه polling ============
let _timer = null;
let _busy = false;
let _delay = 1500;
let _errCount = 0;
function schedule() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
  const d = Math.max(500, _delay);
  _timer = setTimeout(async () => {
    _timer = null;
    try {
      await processRubikaUpdatesSimple('');
      _errCount = 0;
    } catch (e) {
      _errCount = (_errCount || 0) + 1;
      _delay = Math.min(8000, 900 * Math.pow(2, Math.min(_errCount, 4)));
      console.log('[TICK_ERR]', e && e.message, '| next=' + _delay);
    } finally {
      _busy = false;
      schedule();
    }
  }, d);
}

export function startBotPolling(token) {
  stopBotPolling();
  if (!token) { console.log('[BOT_SIMPLE] NO TOKEN — polling not started'); return; }
  _delay = 800;
  _errCount = 0;
  console.log('[BOT_SIMPLE] STARTED with token ' + String(token).slice(0, 5) + '...');
  schedule();
}

export function stopBotPolling() {
  if (_timer) { clearTimeout(_timer); _timer = null; console.log('[BOT_SIMPLE] STOPPED'); }
}

export async function processRubikaUpdatesSimple(tokenIn) {
  if (_busy) return { ok: true, processed: 0 };
  _busy = true;
  let processed = 0;
  try {
    let token = String(tokenIn || '').trim();
    if (!token) {
      const cfg = await getBotConfig();
      token = String((cfg && cfg.rubika_token) || '').trim();
      console.log('[BOT_SIMPLE] token from config: ' + (token ? 'FOUND len=' + token.length : 'EMPTY'));
    }
    if (!token) { _delay = 5000; return { ok: false, processed: 0, error: 'NO_TOKEN' }; }

    if (!globalThis.__mzWebhookCleared) {
      try { await api(token, 'updateBotEndpoints', { url: '' }); globalThis.__mzWebhookCleared = true; console.log('[BOT_SIMPLE] webhook cleared'); } catch (we) { console.log('[BOT_SIMPLE][WEBHOOK_ERR]', String(we && we.message || we)); }
    }

    let off = '';
    try { off = String((await AsyncStorage.getItem(K_OFFSET)) || ''); } catch {}
    let had = false;

    for (let it = 0; it < 4; it++) {
      const body = { limit: 50 };
      if (off) body.offset_id = off;
      let r;
      try { r = await api(token, 'getUpdates', body); }
      catch (ge) {
        _errCount = (_errCount || 0) + 1;
        _delay = Math.min(8000, 1200 * Math.pow(2, Math.min(_errCount, 4)));
        console.log('[BOT_SIMPLE][GETUPD_ERR]', String(ge && ge.message || ge), '| next=' + _delay);
        break;
      }
      if (!r.ok) {
        _errCount = (_errCount || 0) + 1;
        _delay = r.status === 'TOO_REQUESTS'
          ? Math.min(15000, 2000 * Math.pow(2, Math.min(_errCount, 3)))
          : Math.min(8000, 1200 * Math.pow(2, Math.min(_errCount, 4)));
        console.log('[BOT_SIMPLE][FAIL] status=' + r.status + ' body=' + JSON.stringify(r.data).slice(0, 300), '| next=' + _delay);
        break;
      }
      const ups = (r.data && r.data.data && Array.isArray(r.data.data.updates)) ? r.data.data.updates : [];
      if (!ups.length) break;
      had = true;
      console.log('[BOT_SIMPLE] got ' + ups.length + ' updates');

      for (let k = 0; k < ups.length; k++) {
        const u = ups[k];
        try {
          const msg = u.new_message || u.message || null;
          const cb = u.callback_query || null;
          const chatId = String(u.chat_id || (msg && msg.chat_id) || (cb && cb.chat_id) || '');
          if (!chatId || chatId.charAt(0) === 'c') continue;
          const txt = normText((msg && (msg.text || msg.caption)) || '');
          if (!txt) continue;
          console.log('[BOT_SIMPLE] msg from ' + chatId + ': ' + txt.slice(0, 30));
          await handle(token, chatId, txt);
          processed++;
        } catch (e) { console.log('[HANDLE_ERR]', e && e.message); }
      }

      const next = String((r.data && (r.data.next_offset_id || (r.data.data && r.data.data.next_offset_id))) || '').trim();
      if (next && next !== off) { off = next; try { await AsyncStorage.setItem(K_OFFSET, next); } catch {} }
      else break;
    }

    _delay = processed > 0 ? 1200 : 4500;
    return { ok: true, processed };
  } catch (e) {
    _delay = 5000;
    return { ok: false, processed, error: String((e && e.message) || e) };
  } finally {
    _busy = false;
  }
}

// MIZAN_V4_START
const _mzLock=new Map(),_mzSeen=new Map();
function _mzSkip(id,txt,mid){const now=Date.now();for(const[k,ts]of _mzSeen)if(now-ts>60000)_mzSeen.delete(k);const k=String(id)+'::'+String(mid||txt||'').trim();const p=_mzSeen.get(k);if(p&&now-p<4000)return true;_mzSeen.set(k,now);return false;}
async function _mzRun(id,fn){const k=String(id);while(_mzLock.has(k))await _mzLock.get(k);let rel;const pr=new Promise(r=>rel=r);_mzLock.set(k,pr);try{return await fn()}finally{_mzLock.delete(k);rel()}}
function _mzUnits(prods,cfg){const m=(cfg&&cfg.order_mode)||'both';const sp=Array.isArray(prods)?prods.find(x=>x&&(x.pack_unit||x.base_unit||x.uom_label)):null;return{mode:m,packLabel:String((sp&&(sp.pack_unit||sp.uom_label))||'\u0628\u0633\u062a\u0647').trim()||'\u0628\u0633\u062a\u0647',baseLabel:String((sp&&(sp.base_unit||sp.unit_name))||'\u067e\u0627\u06cc\u0647').trim()||'\u067e\u0627\u06cc\u0647',showPack:m==='carton'||m==='both',showBase:m==='pair'||m==='both'}}
function _mzForm(prods,cfg){const u=_mzUnits(prods,cfg);const cols=['\u0631\u062f\u06cc\u0641','\u06a9\u062f \u0645\u062f\u0644'];if(u.showPack)cols.push(u.packLabel);if(u.showBase)cols.push(u.baseLabel);const head=cols.join(' | ');const sep='-'.repeat(Math.max(24,head.length+14));let rows='';for(let i=1;i<=15;i++){const fa=String(i).replace(/[0-9]/g,d=>'\u06f0\u06f1\u06f2\u06f3\u06f4\u06f5\u06f6\u06f7\u06f8\u06f9'[Number(d)]);const pad=i<10?' '+fa+' ':fa;const c=[pad,'       '];if(u.showPack)c.push('         ');if(u.showBase)c.push('        ');rows+=c.join(' | ')+'\n'+sep+'\n'}return['\u2696\ufe0f \u0645\u06cc\u0632\u0627\u0646','\u062d\u0633\u0627\u0628\u200c\u0647\u0627 \u062f\u0642\u06cc\u0642\u060c \u0645\u0639\u0627\u0645\u0644\u0627\u062a \u0627\u0645\u0646\u060c \u0630\u0647\u0646 \u0622\u0633\u0648\u062f\u0647','---------------------------------------','\u{1F9FE} \u0641\u0631\u0645 \u0633\u0641\u0627\u0631\u0634 \u0641\u0631\u0648\u0634','---------------------------------------','\u0646\u0627\u0645:','---------------------------------------','\u062a\u0644\u0641\u0646:','---------------------------------------','\u0622\u062f\u0631\u0633:','---------------------------------------','\u0628\u0627\u0631\u0628\u0631\u06cc:','---------------------------------------',head,sep,rows.trimEnd(),'---------------------------------------','\u062a\u0648\u0636\u06cc\u062d\u0627\u062a:','---------------------------------------','\u0641\u0631\u0645 \u0631\u0627 \u06a9\u067e\u06cc \u06a9\u0646\u06cc\u062f\u060c \u062f\u0631 \u0633\u062a\u0648\u0646\u200c\u0647\u0627 \u067e\u0631 \u06a9\u0646\u06cc\u062f \u0648 \u0628\u0641\u0631\u0633\u062a\u06cc\u062f.','(\u062e\u0644\u0627\u0635\u0647 \u0645\u0627\u0644\u06cc \u067e\u0633 \u0627\u0632 \u0628\u0631\u0631\u0633\u06cc \u0627\u0642\u0644\u0627\u0645 \u0646\u0645\u0627\u06cc\u0634 \u062f\u0627\u062f\u0647 \u0645\u06cc\u0620\u0648\u062f)'].join('\n')}
function _mzParse(rawText,prods,cfg){const u=_mzUnits(prods,cfg);const lines=String(rawText||'').split(/\r?\n/);const info={name:'',phone:'',address:'',shipping:'',note:''};const items=[];for(const line of lines){const t=line.trim();if(!t||/^[-=]+$/.test(t))continue;let m;if((m=t.match(/^\u0646\u0627\u0645\s*[:\uff1a]\s*(.*)$/))){info.name=m[1].trim();continue;}if((m=t.match(/^\u062a\u0644\u0641\u0646\s*[:\uff1a]\s*(.*)$/))){info.phone=m[1].trim();continue;}if((m=t.match(/^\u0622\u062f\u0631\u0633\s*[:\uff1a]\s*(.*)$/))){info.address=m[1].trim();continue;}if((m=t.match(/^\u0628\u0627\u0631\u0628\u0631\u06cc\s*[:\uff1a]\s*(.*)$/))){info.shipping=m[1].trim();continue;}if((m=t.match(/^\u062a\u0648\u0636\u06cc\u062d\u0627\u062a\s*[:\uff1a]\s*(.*)$/))){info.note=m[1].trim();continue;}if(t.includes('|')&&!t.startsWith('\u0631\u062f\u06cc\u0641')){const parts=t.split('|').map(x=>x.trim());const hasNo=parts.length>=2&&/^[0-9]+$/.test(toLatin(parts[0]));const codeRaw=hasNo?(parts[1]||''):(parts[0]||'');const codeNorm=toLatin(codeRaw).toLowerCase();if(!codeNorm)continue;const prod=(prods||[]).find(p=>p&&toLatin(String(p.code||'')).trim().toLowerCase()===codeNorm);const idx0=hasNo?2:1;let packQty=0,baseQty=0;if(u.showPack&&u.showBase){packQty=parseInt(dig(parts[idx0]||'0'),10)||0;baseQty=parseInt(dig(parts[idx0+1]||'0'),10)||0;}else if(u.showPack){packQty=parseInt(dig(parts[idx0]||'0'),10)||0;}else if(u.showBase){baseQty=parseInt(dig(parts[idx0]||'0'),10)||0;}if(packQty<=0&&baseQty<=0)packQty=1;const packSize=Number((prod&&(prod.pack_size||prod.items_per_pack))||1)||1;const unitPrice=Number((prod&&(prod.price||prod.sale_price||prod.price_unit))||0)||0;const qtyUnits=(packQty*packSize)+baseQty;items.push({code:prod?String(prod.code):codeRaw,name:prod?String(prod.name||prod.title||codeRaw):('\u06a9\u062f '+codeRaw),found:Boolean(prod),packQty,baseQty,packLabel:u.packLabel,baseLabel:u.baseLabel,unitPrice,lineTotal:qtyUnits*unitPrice});}}const subtotal=items.reduce((a,b)=>a+Number(b.lineTotal||0),0);return{info,items,subtotal,discount:0,payable:subtotal,paid:0,remaining:subtotal}}
function _mzPreview(draft){const out=['\u2696\ufe0f \u0645\u06cc\u0632\u0627\u0646','\u062d\u0633\u0627\u0628\u200c\u0647\u0627 \u062f\u0642\u06cc\u0642\u060c \u0645\u0639\u0627\u0645\u0644\u0627\u062a \u0627\u0645\u0646\u060c \u0630\u0647\u0646 \u0622\u0633\u0648\u062f\u0647','---------------------------------------','\u{1F9FE} \u067e\u06cc\u0634\u200c\u0646\u0645\u0627\u06cc\u0634 \u0641\u0627\u06a9\u062a\u0648\u0631 \u0641\u0631\u0648\u0634 (\u0642\u0627\u0628\u0644 \u0648\u06cc\u0631\u0627\u06cc\u0634)','---------------------------------------','\u0646\u0627\u0645: '+(draft.info.name||'-'),'\u062a\u0644\u0641\u0646: '+(draft.info.phone||'-'),'\u0622\u062f\u0631\u0633: '+(draft.info.address||'-'),'\u0628\u0627\u0631\u0628\u0631\u06cc: '+(draft.info.shipping||'-')];if(draft.info.note)out.push('\u062a\u0648\u0636\u06cc\u062d\u0627\u062a: '+draft.info.note);out.push('---------------------------------------');draft.items.forEach((it,i)=>{const qp=[];if(it.packQty>0)qp.push(it.packQty+' '+it.packLabel);if(it.baseQty>0)qp.push(it.baseQty+' '+it.baseLabel);out.push((i+1)+') '+it.name+' ['+it.code+']'+(it.found?'':' (\u0628\u0631\u0631\u0633\u06cc \u0634\u0648\u062f)'));out.push('   \u062a\u0639\u062f\u0627\u062f: '+(qp.join(' + ')||'0')+' | \u0641\u06cc: '+fmt(it.unitPrice)+' | \u062c\u0645\u0639: '+fmt(it.lineTotal));out.push('---------------------------------------');});out.push('\u062c\u0645\u0639 \u0627\u0642\u0644\u0627\u0645: '+fmt(draft.subtotal),'\u062a\u062e\u0641\u06cc\u0641: '+fmt(draft.discount),'\u0642\u0627\u0628\u0644 \u067e\u0631\u062f\u0627\u062e\u062a: '+fmt(draft.payable),'\u067e\u0631\u062f\u0627\u062e\u062a: '+fmt(draft.paid),'\u0645\u0627\u0646\u062f\u0647: '+fmt(draft.remaining),'---------------------------------------','\u0628\u0631\u0627\u06cc \u062a\u0627\u06cc\u06cc\u062f \u0646\u0647\u0627\u06cc\u06cc \u06a9\u0644\u0645\u0647 \u00ab\u062a\u0627\u06cc\u06cc\u062f\u00bb \u0628\u0641\u0631\u0633\u062a\u06cc\u062f\u061b \u06cc\u0627 \u0641\u0631\u0645 \u0627\u0635\u0644\u0627\u062d\u200c\u0634\u062f\u0647 \u0631\u0627 \u0628\u0641\u0631\u0633\u062a\u06cc\u062f.');return out.join('\n')}
async function _mzSendFinal(token,chatId,caption,payload){try{const r=await api(token,'sendPhoto',{chat_id:chatId,caption,photo:payload});if(r&&r.ok)return r;}catch{}return await botSend(token,chatId,caption)}
async function _mzOrderHook(t,id,raw,low,st){const prods=await getProducts().catch(()=>[]);const cfg=await getBotConfig().catch(()=>({}));if(raw==="\u0641\u0631\u0645 \u0633\u0641\u0627\u0631\u0634"||raw==="\u0633\u0641\u0627\u0631\u0634 \u0641\u0631\u0648\u0634"||raw==="\u0641\u0631\u0645"){await setState(id,{step:"mz_form"});await botSend(t,id,_mzForm(prods,cfg),{rows:[row(B_HOME)]});return true;}if(st&&st.step==="mz_form"){const draft=_mzParse(raw,prods,cfg);if(!draft.items.length){await botSend(t,id,"\u0647\u06cc\u0686 \u0631\u062f\u06cc\u0641 \u06a9\u0627\u0644\u0627\u06cc \u0645\u0639\u062a\u0628\u0631\u06cc \u062f\u0631 \u0641\u0631\u0645 \u0646\u062f\u06cc\u062f\u0645.",{rows:[row(B_HOME)]});return true;}await setState(id,{step:"mz_preview",draft});await botSend(t,id,_mzPreview(draft),{rows:[row("\u062a\u0627\u06cc\u06cc\u062f",B_HOME)]});return true;}if(st&&st.step==="mz_preview"){if(raw==="\u062a\u0627\u06cc\u06cc\u062f"||low==="confirm"){const d=st.draft||{info:{},items:[]};const finalSt={step:"done",name:d.info.name||"",phone:d.info.phone||"",address:d.info.address||"",shipping:d.info.shipping||""};const cart=(d.items||[]).map(x=>({code:x.code,name:x.name,qty:(x.packQty||0)+(x.baseQty||0),price:x.unitPrice||0}));await clearState(id);await issueInv(t,id,finalSt,cart);const adm=String((cfg&&cfg.rubika_admin_chat_id)||"").trim();if(adm){await _mzSendFinal(t,adm,_mzPreview(d),{items:d.items,payable:d.payable});}return true;}const nextDraft=_mzParse(raw,prods,cfg);const merged=nextDraft.items.length?nextDraft:{...st.draft,info:{...(st.draft&&st.draft.info||{}),...(nextDraft.info||{})}};await setState(id,{step:"mz_preview",draft:merged});await botSend(t,id,_mzPreview(merged),{rows:[row("\u062a\u0627\u06cc\u06cc\u062f",B_HOME)]});return true;}return false;}
// MIZAN_V4_WIRED
// MIZAN_V4_END
