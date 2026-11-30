// lib.assistant.sales.unified.ts
// هسته یکپارچه ربات فروش میزان — ارتباط مستقیم و بدون واسطه با روبیکا و تلگرام (آماده برای واتساپ)

import AsyncStorage from './lib.storage';
import { Platform } from 'react-native';
import { getBotConfig, issueAssistantInvoice } from './lib.assistant';
import { getProducts, generateInvoiceNumber, findCustomerByPhoneOffline, generateCustomerCode } from './lib.offline';

export type BotPlatform = 'rubika' | 'telegram' | 'whatsapp';

const RUBIKA_BASE = Platform.OS === 'web'
  ? 'https://mizan-rubika-proxy.mizan1740.workers.dev'
  : 'https://botapi.rubika.ir/v3';

const TELEGRAM_BASE = 'https://api.telegram.org';

const kState = (platform: BotPlatform, chatId: string) => `@mz_sales_st_${platform}_${chatId}`;
const kCart = (platform: BotPlatform, chatId: string) => `@mz_sales_ct_${platform}_${chatId}`;
const kTgOffset = '@mz_tg_sales_offset_v1';
const kRbOffset = '@mz_rb_sales_offset_v1';

const _userQueues = new Map<string, Promise<void>>();
const _recentMsgDedupe = new Map<string, number>();

function isDuplicateEvent(dedupeKey: string, ttlMs = 2500): boolean {
  const now = Date.now();
  for (const [k, ts] of _recentMsgDedupe.entries()) {
    if (now - ts > ttlMs * 3) _recentMsgDedupe.delete(k);
  }
  const prev = _recentMsgDedupe.get(dedupeKey);
  if (prev && now - prev < ttlMs) return true;
  _recentMsgDedupe.set(dedupeKey, now);
  return false;
}

function enqueueForUser(userKey: string, fn: () => Promise<void>): Promise<void> {
  const prev = _userQueues.get(userKey) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(fn)
    .finally(() => {
      if (_userQueues.get(userKey) === next) {
        _userQueues.delete(userKey);
      }
    });
  _userQueues.set(userKey, next);
  return next;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function fmt(n: any) {
  return Number(n || 0).toLocaleString('en-US');
}

function toLatin(s: any) {
  const fa = '\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9';
  const ar = '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669';
  return String(s || '').replace(/[\u06F0-\u06F9\u0660-\u0669]/g, (c) => {
    const i = fa.indexOf(c);
    if (i >= 0) return String(i);
    const j = ar.indexOf(c);
    return j >= 0 ? String(j) : c;
  });
}

function dig(s: any) {
  return toLatin(String(s || '')).replace(/[^0-9]/g, '');
}

function normPhone(raw: any) {
  let d = dig(raw);
  if (d.startsWith('0093')) d = d.slice(4);
  else if (d.startsWith('93')) d = d.slice(2);
  if (d.startsWith('0')) d = d.slice(1);
  return d.length === 9 ? d : '';
}

function normText(s: any) {
  return String(s || '').replace(/\u200c/g, '').trim();
}

function stripHtml(s: any) {
  return String(s || '').replace(/<[^>]+>/g, '');
}

async function postJson(url: string, body: any, timeoutMs = 12000): Promise<{ ok: boolean; status: number; data: any }> {
  for (let a = 0; a < 2; a++) {
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tm = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch {} }, timeoutMs) : null;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (tm) clearTimeout(tm);
      const raw = await res.text();
      let data: any = null;
      try { data = JSON.parse(raw); } catch {}
      if (!res.ok) {
        if (a === 0) { await sleep(600); continue; }
        return { ok: false, status: res.status, data };
      }
      return { ok: true, status: res.status, data };
    } catch {
      if (a === 0) { await sleep(400); continue; }
      return { ok: false, status: 0, data: null };
    }
  }
  return { ok: false, status: 0, data: null };
}

export interface BotButton {
  text: string;
  value?: string;
}

async function sendPlatformMessage(
  platform: BotPlatform,
  token: string,
  chatId: string,
  text: string,
  buttonRows?: BotButton[][]
): Promise<void> {
  const t = String(token || '').trim();
  const c = String(chatId || '').trim();
  if (!t || !c) return;

  const cleanRows = Array.isArray(buttonRows)
    ? buttonRows
        .map((r) => (Array.isArray(r) ? r.filter((b) => b && String(b.text || '').trim()) : []))
        .filter((r) => r.length > 0)
    : [];

  if (platform === 'rubika') {
    const url = `${RUBIKA_BASE}/${t}/sendMessage`;
    if (cleanRows.length > 0) {
      const inlineRows = cleanRows.map((r) => ({
        buttons: r.map((b, idx) => ({
          id: String(b.value || b.text || idx).slice(0, 64),
          type: 'Simple',
          button_text: String(b.text).slice(0, 30),
        })),
      }));
      const withInline = await postRubikaWithRetry(url, { chat_id: c, text, inline_keypad: { rows: inlineRows } });
      if (withInline && withInline.ok && (!withInline.data || withInline.data.status !== 'ERROR')) return;
    }
    await postRubikaWithRetry(url, { chat_id: c, text });
    return;
  }

  if (platform === 'telegram') {
    const url = `${TELEGRAM_BASE}/bot${t}/sendMessage`;
    if (cleanRows.length > 0) {
      const inlineKeyboard = cleanRows.map((r) =>
        r.map((b) => ({
          text: String(b.text).slice(0, 40),
          callback_data: String(b.value || b.text).slice(0, 64),
        }))
      );
      const withInline = await postJson(url, {
        chat_id: c,
        text: stripHtml(text),
        reply_markup: { inline_keyboard: inlineKeyboard },
      });
      if (withInline.ok && withInline.data && withInline.data.ok !== false) return;
    }
    await postJson(url, { chat_id: c, text: stripHtml(text) });
  }
}

async function readCart(platform: BotPlatform, chatId: string): Promise<any[]> {
  try {
    const raw = await AsyncStorage.getItem(kCart(platform, chatId));
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function writeCart(platform: BotPlatform, chatId: string, cart: any[]): Promise<void> {
  try {
    await AsyncStorage.setItem(kCart(platform, chatId), JSON.stringify(cart || []));
  } catch {}
}

async function readState(platform: BotPlatform, chatId: string): Promise<any | null> {
  try {
    const raw = await AsyncStorage.getItem(kState(platform, chatId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function writeState(platform: BotPlatform, chatId: string, st: any): Promise<void> {
  try {
    await AsyncStorage.setItem(kState(platform, chatId), JSON.stringify(st || {}));
  } catch {}
}

async function clearState(platform: BotPlatform, chatId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(kState(platform, chatId));
  } catch {}
}

function formatProductCard(pr: any): string {
  const code = String(pr.code || pr.model_code || '').trim();
  const name = String(pr.name || pr.model_name || 'کالا').trim();
  const price = Number(pr.price ?? pr.price_unit ?? pr.sell_price ?? 0) || 0;
  const baseUnit = String(pr.base_unit || pr.baseUnit || pr.unit || 'عدد').trim() || 'عدد';
  const packUnit = String(pr.pack_unit || pr.packUnit || 'بسته').trim() || 'بسته';
  const packSize = Number(pr.pack_size ?? pr.packSize ?? pr.items_per_pack ?? 0) || 0;

  return [
    `🏷 نام کالا: ${name}`,
    `🔢 کد مدل: ${code}`,
    `💰 قیمت: ${fmt(price)} افغانی`,
    `📦 واحد پایه: ${baseUnit}`,
    packSize > 0
      ? `📫 واحد بسته: ${packUnit} (${fmt(packSize)} ${baseUnit})`
      : `📫 واحد بسته: ${packUnit}`,
  ].join('\n');
}

async function showMainMenu(platform: BotPlatform, token: string, chatId: string) {
  const msg =
    '👋 خوش آمدید به فروشگاه میزان\n\n' +
    'برای سفارش، کد مدل کالا را بفرستید (مثلاً 101)\n' +
    'یا از دکمه‌های زیر استفاده کنید:';
  await sendPlatformMessage(platform, token, chatId, msg, [
    [{ text: '📋 فهرست کالاها', value: 'cmd_list' }],
    [{ text: '🛒 سبد خرید من', value: 'cmd_cart' }, { text: '✅ ثبت سفارش', value: 'cmd_checkout' }],
  ]);
}

async function showProductList(platform: BotPlatform, token: string, chatId: string, page = 1) {
  let products: any[] = [];
  try { products = (await getProducts()) || []; } catch {}
  if (!products.length) {
    await sendPlatformMessage(platform, token, chatId, '📦 در حال حاضر کالایی ثبت نشده است.', [
      [{ text: '🏠 منوی اصلی', value: 'cmd_home' }],
    ]);
    return;
  }

  const perPage = 4;
  const totalPages = Math.max(1, Math.ceil(products.length / perPage));
  const pg = Math.min(Math.max(1, Number(page || 1)), totalPages);
  const slice = products.slice((pg - 1) * perPage, (pg - 1) * perPage + perPage);

  let text = `🛍 کالاها (صفحه ${pg} از ${totalPages}):\n\n`;
  slice.forEach((p, idx) => {
    const code = String(p.code || p.model_code || '').trim();
    const name = String(p.name || p.model_name || 'کالا').trim();
    const price = Number(p.price ?? p.price_unit ?? p.sell_price ?? 0) || 0;
    const baseUnit = String(p.base_unit || p.baseUnit || p.unit || 'عدد').trim() || 'عدد';
    const packUnit = String(p.pack_unit || p.packUnit || 'بسته').trim() || 'بسته';
    text += `${idx + 1}) ${name} [کد: ${code}]\n`;
    text += `   قیمت: ${fmt(price)} | پایه: ${baseUnit} | بسته: ${packUnit}\n\n`;
  });
  text += 'شماره ردیف (1 تا ' + slice.length + ') یا کد مدل را بفرستید:';

  const numRow: BotButton[] = slice.map((_, idx) => ({
    text: String(idx + 1),
    value: `pick_${idx + 1}`,
  }));
  const navRow: BotButton[] = [];
  if (pg > 1) navRow.push({ text: '⬅️ قبلی', value: 'cmd_prev' });
  if (pg < totalPages) navRow.push({ text: 'بعدی ➡️', value: 'cmd_next' });

  await writeState(platform, chatId, {
    step: 'select_from_list',
    page: pg,
    codes: slice.map((x) => String(x.code || x.model_code || '').trim()),
  });

  const rows: BotButton[][] = [numRow];
  if (navRow.length) rows.push(navRow);
  rows.push([{ text: '🛒 سبد خرید', value: 'cmd_cart' }, { text: '🏠 منو', value: 'cmd_home' }]);

  await sendPlatformMessage(platform, token, chatId, text, rows);
}

async function promptProductQuantity(platform: BotPlatform, token: string, chatId: string, pr: any) {
  const baseUnit = String(pr.base_unit || pr.baseUnit || pr.unit || 'عدد').trim() || 'عدد';
  const packUnit = String(pr.pack_unit || pr.packUnit || 'بسته').trim() || 'بسته';
  const packSize = Number(pr.pack_size ?? pr.packSize ?? pr.items_per_pack ?? 0) || 0;

  const card = formatProductCard(pr);
  const askText =
    card +
    '\n\n' +
    `چند ${baseUnit} نیاز دارید؟ یک عدد بفرستید (مثلاً 2) یا روی دکمه بزنید:`;

  const quickRow: BotButton[] = [{ text: '1', value: '1' }, { text: '2', value: '2' }, { text: '5', value: '5' }];
  if (packSize > 0) {
    quickRow.push({ text: `1 ${packUnit} (${packSize})`, value: String(packSize) });
  }

  await sendPlatformMessage(platform, token, chatId, askText, [
    quickRow,
    [{ text: '0 (لغو)', value: '0' }, { text: '🏠 منو', value: 'cmd_home' }],
  ]);
}

async function addItemToCart(platform: BotPlatform, token: string, chatId: string, pr: any, qty: number) {
  const code = String(pr.code || pr.model_code || '').trim();
  const name = String(pr.name || pr.model_name || 'کالا').trim();
  const price = Number(pr.price ?? pr.price_unit ?? pr.sell_price ?? 0) || 0;
  const baseUnit = String(pr.base_unit || pr.baseUnit || pr.unit || 'عدد').trim() || 'عدد';
  const packUnit = String(pr.pack_unit || pr.packUnit || 'بسته').trim() || 'بسته';

  const cart = await readCart(platform, chatId);
  const existing = cart.find((x) => String(x.code) === code);
  if (existing) {
    existing.qty = Number(existing.qty || 0) + Number(qty);
  } else {
    cart.push({ code, name, price, qty: Number(qty), base_unit: baseUnit, pack_unit: packUnit });
  }
  await writeCart(platform, chatId, cart);
  await clearState(platform, chatId);

  const total = cart.reduce((s, it) => s + Number(it.price || 0) * Number(it.qty || 0), 0);
  const text =
    `✅ به سبد اضافه شد: ${name} × ${qty} ${baseUnit}\n` +
    `💰 جمع فعلی سبد: ${fmt(total)} افغانی\n\n` +
    'کد کالای بعدی را بفرستید یا سفارش را ثبت کنید:';

  await sendPlatformMessage(platform, token, chatId, text, [
    [{ text: '✅ ثبت سفارش', value: 'cmd_checkout' }, { text: '🛒 سبد خرید', value: 'cmd_cart' }],
    [{ text: '📋 فهرست کالاها', value: 'cmd_list' }, { text: '🏠 منو', value: 'cmd_home' }],
  ]);
}

async function showCartSummary(platform: BotPlatform, token: string, chatId: string) {
  const cart = await readCart(platform, chatId);
  if (!cart.length) {
    await sendPlatformMessage(platform, token, chatId, '🛒 سبد خرید شما خالی است. کد محصول را بفرستید.', [
      [{ text: '📋 فهرست کالاها', value: 'cmd_list' }, { text: '🏠 منو', value: 'cmd_home' }],
    ]);
    return;
  }

  let total = 0;
  let text = '🛒 اقلام سبد خرید شما:\n\n';
  cart.forEach((it, idx) => {
    const line = Number(it.price || 0) * Number(it.qty || 0);
    total += line;
    const u = it.base_unit || 'عدد';
    text += `${idx + 1}. ${it.name} — ${it.qty} ${u} × ${fmt(it.price)} = ${fmt(line)}\n`;
  });
  text += `\n💰 جمع کل: ${fmt(total)} افغانی`;

  const delRow: BotButton[] = cart.slice(0, 4).map((_, idx) => ({
    text: `🗑 حذف ${idx + 1}`,
    value: `del_${idx + 1}`,
  }));

  const rows: BotButton[][] = [];
  if (delRow.length) rows.push(delRow);
  rows.push([{ text: '✅ ثبت سفارش', value: 'cmd_checkout' }]);
  rows.push([{ text: '📋 فهرست کالاها', value: 'cmd_list' }, { text: '🏠 منو', value: 'cmd_home' }]);

  await sendPlatformMessage(platform, token, chatId, text, rows);
}

function buildFinancialSummary(grossTotal: number, discount: number, paid: number): string {
  const cleanGross = Math.max(0, Number(grossTotal || 0));
  const cleanDisc = Math.max(0, Number(discount || 0));
  const payable = Math.max(0, cleanGross - cleanDisc);
  const cleanPaid = Math.max(0, Number(paid || 0));
  const balance = payable - cleanPaid;
  const balText =
    balance < 0
      ? `بستانکاری ${fmt(Math.abs(balance))} افغانی`
      : `${fmt(balance)} افغانی`;

  return [
    '──────────────',
    '📊 خلاصه مالی فاکتور:',
    `• جمع اقلام: ${fmt(cleanGross)} افغانی`,
    `• تخفیف فاکتور: ${cleanDisc > 0 ? '-' + fmt(cleanDisc) + ' افغانی' : '—'}`,
    `• قابل پرداخت: ${fmt(payable)} افغانی`,
    `• پرداخت‌شده: ${fmt(cleanPaid)} افغانی`,
    `• مانده فاکتور: ${balText}`,
  ].join('\n');
}

async function finalizeOrder(platform: BotPlatform, token: string, chatId: string, st: any, cart: any[]) {
  const phone = String(st.phone || '').trim();
  const isReturning = !!st.isReturningCustomer;
  let customerCode = String(st.customerCode || '').trim();

  try {
    if (!customerCode) {
      const found = await findCustomerByPhoneOffline(phone);
      if (found) customerCode = String(found.customer_code || found.code || '');
    }
    if (!customerCode) customerCode = await generateCustomerCode();
  } catch {
    customerCode = 'M' + Date.now();
  }

  let invoiceNumber = '';
  try {
    invoiceNumber = 'BOT-' + (await generateInvoiceNumber());
  } catch {
    invoiceNumber = 'BOT-' + Date.now();
  }

  const items = cart.map((it) => {
    const qty = Number(it.qty || 0);
    const priceUnit = Number(it.price || 0);
    return {
      code: String(it.code || ''),
      name: String(it.name || ''),
      qty,
      priceUnit,
      total: qty * priceUnit,
      base_unit: it.base_unit || 'عدد',
      pack_unit: it.pack_unit || 'بسته',
    };
  });

  const grossTotal = items.reduce((s, x) => s + x.total, 0);
  const discount = 0;
  const paid = 0;
  const netTotal = Math.max(0, grossTotal - discount);

  try {
    await issueAssistantInvoice({
      id: 'ainv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      platform,
      invoice_number: invoiceNumber,
      customer_code: customerCode,
      customer_name: String(st.name || ''),
      phone,
      address: String(st.address || ''),
      shipping: String(st.shipping || ''),
      items,
      total: netTotal,
      paid,
      note: `سفارش مستقیم از ${platform === 'rubika' ? 'روبیکا' : 'تلگرام'}${isReturning ? ' (مشتری قدیمی)' : ''}`,
      status: 'issued',
    });
  } catch (e) {
    console.log('[UNIFIED_BOT][ISSUE_INV_ERR]', e);
  }

  const summaryBlock = buildFinancialSummary(grossTotal, discount, paid);

  let custMsg =
    `🧾 فاکتور سفارش شما ثبت شد\n\n` +
    `🔢 شماره فاکتور: ${invoiceNumber}\n` +
    `🆔 کد مشتری: ${customerCode}${isReturning ? ' (مشتری قدیمی)' : ''}\n` +
    `👤 مشتری: ${st.name || '-'}\n` +
    `🚚 باربری: ${st.shipping || '-'}\n\n`;

  items.forEach((it, i) => {
    custMsg += `${i + 1}. ${it.name} (${it.qty} ${it.base_unit}) × ${fmt(it.priceUnit)} = ${fmt(it.total)}\n`;
  });
  custMsg += `\n${summaryBlock}\n\nبا سپاس از خرید شما 🙏`;

  await sendPlatformMessage(platform, token, chatId, custMsg, [[{ text: '🏠 منوی اصلی', value: 'cmd_home' }]]);

  try {
    const cfg: any = await getBotConfig();
    const adminId =
      platform === 'rubika'
        ? String(cfg?.rubika_admin_chat_id || '').trim()
        : String(cfg?.telegram_admin_chat_id || '').trim();
    if (adminId) {
      let adminMsg =
        `🔔 سفارش جدید (${platform === 'rubika' ? 'روبیکا' : 'تلگرام'})\n\n` +
        `🔢 فاکتور: ${invoiceNumber}\n` +
        `🆔 کد مشتری: ${customerCode} — ${isReturning ? 'مشتری قدیمی' : 'مشتری جدید'}\n` +
        `👤 مشتری: ${st.name || '-'}\n` +
        `📞 تلفن: ${phone || '-'}\n` +
        `📍 آدرس: ${st.address || '-'}\n` +
        `🚚 باربری: ${st.shipping || '-'}\n\n`;
      items.forEach((it) => {
        adminMsg += `• ${it.name} [کد ${it.code}] × ${it.qty} ${it.base_unit} = ${fmt(it.total)}\n`;
      });
      adminMsg += `\n${summaryBlock}`;
      await sendPlatformMessage(platform, token, adminId, adminMsg);
    }
  } catch {}
}

export 

async function postRubikaWithRetry(url, body) {
  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await postJson(url, body);
    const isTransientErr =
      !res ||
      !res.ok ||
      res.status === 0 ||
      res.status === 429 ||
      (typeof res.status === 'number' && res.status >= 500);
    const apiErr = Boolean(res && res.data && res.data.status === 'ERROR');
    if (!isTransientErr && !apiErr) return res;
    if (attempt < maxRetries) {
      const delayMs = 1500 * (attempt + 1) + Math.floor(Math.random() * 400);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    } else {
      return res;
    }
  }
}

async function processIncomingMessage(platform: BotPlatform, token: string, chatId: string, rawInput: any) {
  const cid = String(chatId || '').trim();
  const tok = String(token || '').trim();
  if (!cid || !tok) return;

  const userKey = `${platform}:${cid}`;
  await enqueueForUser(userKey, async () => {
    const raw = normText(rawInput);
    const low = toLatin(raw);
    if (!low) return;
const st = await readState(platform, cid); console.log("[RB_PROC]", cid, low, st ? st.step : "none");

    if (low === '/start' || low === 'cmd_home' || raw === 'منو' || raw === '🏠 منوی اصلی' || raw === '🏠 منو') {
      await clearState(platform, cid);
      await showMainMenu(platform, tok, cid);
      return;
    }

    if (low === 'cmd_list' || raw === '📋 فهرست کالاها') {
      await showProductList(platform, tok, cid, 1);
      return;
    }

    if (low === 'cmd_next' || raw === 'بعدی ➡️') {
      await showProductList(platform, tok, cid, Number(st?.page || 1) + 1);
      return;
    }

    if (low === 'cmd_prev' || raw === '⬅️ قبلی') {
      await showProductList(platform, tok, cid, Number(st?.page || 1) - 1);
      return;
    }

    if (low === 'cmd_cart' || raw === '🛒 سبد خرید من' || raw === '🛒 سبد خرید') {
      await clearState(platform, cid);
      await showCartSummary(platform, tok, cid);
      return;
    }

    if (low.startsWith('del_') || raw.startsWith('🗑 حذف ')) {
      const idx = parseInt(dig(low.startsWith('del_') ? low.slice(4) : raw.slice(5)), 10) - 1;
      const cart = await readCart(platform, cid);
      if (idx >= 0 && idx < cart.length) {
        cart.splice(idx, 1);
        await writeCart(platform, cid, cart);
      }
      await showCartSummary(platform, tok, cid);
      return;
    }

    if (low === 'cmd_checkout' || raw === '✅ ثبت سفارش') {
      const cart = await readCart(platform, cid);
      if (!cart.length) {
        await sendPlatformMessage(platform, tok, cid, '⚠️ سبد خرید شما خالی است. ابتدا کالا اضافه کنید.', [
          [{ text: '📋 فهرست کالاها', value: 'cmd_list' }, { text: '🏠 منو', value: 'cmd_home' }],
        ]);
        return;
      }
      await writeState(platform, cid, { step: 'ask_name' });
      await sendPlatformMessage(platform, tok, cid, '📝 نام و نام خانوادگی خود را بنویسید:', [
        [{ text: '🏠 منو', value: 'cmd_home' }],
      ]);
      return;
    }

    if (st && st.step) {
      if (st.step === 'select_from_list') {
        const pickNum = low.startsWith('pick_') ? parseInt(dig(low.slice(5)), 10) : parseInt(dig(low), 10);
        const codes: string[] = Array.isArray(st.codes) ? st.codes : [];
        if (pickNum >= 1 && pickNum <= codes.length) {
          const code = codes[pickNum - 1];
          let products: any[] = [];
          try { products = (await getProducts()) || []; } catch {}
          const pr = products.find((x) => String(x.code || x.model_code || '').trim() === code);
          if (pr) {
            await writeState(platform, cid, { step: 'ask_qty', product: pr });
            await promptProductQuantity(platform, tok, cid, pr);
            return;
          }
        }
        await sendPlatformMessage(platform, tok, cid, '⚠️ شماره معتبر نیست. یک عدد از لیست بفرستید یا کد مدل را وارد کنید.', [
          [{ text: '📋 فهرست کالاها', value: 'cmd_list' }, { text: '🏠 منو', value: 'cmd_home' }],
        ]);
        return;
      }

      if (st.step === 'ask_qty') {
        const qty = parseInt(dig(low), 10);
        if (low === '0' || qty === 0) {
          await clearState(platform, cid);
          await sendPlatformMessage(platform, tok, cid, 'لغو شد. کد کالای دیگری بفرستید یا به منو برگردید.', [
            [{ text: '📋 فهرست کالاها', value: 'cmd_list' }, { text: '🏠 منو', value: 'cmd_home' }],
          ]);
          return;
        }
        if (!qty || qty < 1 || qty > 9999) {
          await sendPlatformMessage(platform, tok, cid, '⚠️ لطفاً یک عدد صحیح بین 1 تا 9999 بفرستید.');
          return;
        }
        await addItemToCart(platform, tok, cid, st.product, qty);
        return;
      }

      if (st.step === 'ask_name') {
        if (raw.length < 2) {
          await sendPlatformMessage(platform, tok, cid, '⚠️ لطفاً نام کامل خود را بنویسید.');
          return;
        }
        await writeState(platform, cid, { step: 'ask_phone', name: raw.slice(0, 80) });
        await sendPlatformMessage(platform, tok, cid, '📞 شماره تماس خود را بفرستید (مثلاً 0700000000):');
        return;
      }

      if (st.step === 'ask_phone') {
        const ph = normPhone(low);
        if (!ph) {
          await sendPlatformMessage(platform, tok, cid, '⚠️ شماره تلفن معتبر نیست. مثل: 0700000000');
          return;
        }
        const fullPhone = '0' + ph;
        let existingCustomer: any = null;
        try { existingCustomer = await findCustomerByPhoneOffline(fullPhone); } catch {}

        if (existingCustomer) {
          const savedName = String(existingCustomer.name || existingCustomer.customer_name || st.name || '').trim();
          const savedAddr = String(existingCustomer.address || existingCustomer.customer_address || '').trim();
          const savedShip = String(existingCustomer.shipping || existingCustomer.customer_shipping || '').trim();
          const custCode = String(existingCustomer.customer_code || existingCustomer.code || '').trim();

          await writeState(platform, cid, {
            step: 'confirm_returning_info',
            name: savedName || st.name,
            phone: fullPhone,
            address: savedAddr,
            shipping: savedShip,
            customerCode: custCode,
            isReturningCustomer: true,
          });

          const infoMsg =
            '✨ مشتری قدیمی شناسایی شد!\n\n' +
            `🆔 کد مشتری: ${custCode || '—'}\n` +
            `👤 نام: ${savedName || st.name || '—'}\n` +
            `📍 آدرس قبلی: ${savedAddr || 'ثبت نشده'}\n` +
            `🚚 باربری قبلی: ${savedShip || 'ثبت نشده'}\n\n` +
            'آیا همین مشخصات برای این سفارش تایید است؟';

          await sendPlatformMessage(platform, tok, cid, infoMsg, [
            [{ text: '✅ تایید اطلاعات قبلی', value: 'cmd_confirm_saved' }],
            [{ text: '✏️ وارد کردن آدرس و باربری جدید', value: 'cmd_new_info' }],
          ]);
          return;
        }

        await writeState(platform, cid, {
          step: 'ask_address',
          name: st.name,
          phone: fullPhone,
          isReturningCustomer: false,
        });
        await sendPlatformMessage(platform, tok, cid, '📍 آدرس دقیق تحویل (شهر/ولسوالی و نشانی) را بنویسید:');
        return;
      }

      if (st.step === 'confirm_returning_info') {
        if (low === 'cmd_confirm_saved' || raw === '✅ تایید اطلاعات قبلی' || raw === 'تایید') {
          if (st.address) {
            const cart = await readCart(platform, cid);
            if (!cart.length) {
              await clearState(platform, cid);
              await showMainMenu(platform, tok, cid);
              return;
            }
            const finalState = {
              name: st.name,
              phone: st.phone,
              address: st.address,
              shipping: st.shipping || 'بدون باربری',
              customerCode: st.customerCode,
              isReturningCustomer: true,
            };
            await clearState(platform, cid);
            await writeCart(platform, cid, []);
            await finalizeOrder(platform, tok, cid, finalState, cart);
            return;
          }
          await writeState(platform, cid, {
            step: 'ask_address',
            name: st.name,
            phone: st.phone,
            customerCode: st.customerCode,
            isReturningCustomer: true,
          });
          await sendPlatformMessage(platform, tok, cid, '📍 آدرس دقیق تحویل را بنویسید:');
          return;
        }

        await writeState(platform, cid, {
          step: 'ask_address',
          name: st.name,
          phone: st.phone,
          customerCode: st.customerCode,
          isReturningCustomer: true,
        });
        await sendPlatformMessage(platform, tok, cid, '📍 آدرس جدید تحویل (شهر/ولسوالی و نشانی) را بنویسید:');
        return;
      }

      if (st.step === 'ask_address') {
        if (raw.length < 4) {
          await sendPlatformMessage(platform, tok, cid, '⚠️ لطفاً آدرس کامل را بنویسید.');
          return;
        }
        await writeState(platform, cid, {
          step: 'ask_shipping',
          name: st.name,
          phone: st.phone,
          address: raw.slice(0, 240),
          customerCode: st.customerCode,
          isReturningCustomer: !!st.isReturningCustomer,
        });
        await sendPlatformMessage(platform, tok, cid, '🚚 باربری یا نحوه ارسال موردنظر را بنویسید:', [
          [{ text: 'بدون باربری', value: 'بدون باربری' }],
        ]);
        return;
      }

      if (st.step === 'ask_shipping') {
        const cart = await readCart(platform, cid);
        if (!cart.length) {
          await clearState(platform, cid);
          await showMainMenu(platform, tok, cid);
          return;
        }
        const finalState = {
          name: st.name,
          phone: st.phone,
          address: st.address,
          shipping: raw.slice(0, 100) || 'بدون باربری',
          customerCode: st.customerCode,
          isReturningCustomer: !!st.isReturningCustomer,
        };
        await clearState(platform, cid);
        await writeCart(platform, cid, []);
        await finalizeOrder(platform, tok, cid, finalState, cart);
        return;
      }
    }

    if (/^[0-9A-Za-z_-]{1,24}$/.test(low)) {
      let products: any[] = [];
      try { products = (await getProducts()) || []; } catch {}
      const found = products.find(
        (x) => String(x.code || x.model_code || '').trim().toLowerCase() === low.toLowerCase()
      );
      if (found) {
        await writeState(platform, cid, { step: 'ask_qty', product: found });
        await promptProductQuantity(platform, tok, cid, found);
        return;
      }
      await sendPlatformMessage(platform, tok, cid, `🤔 کالایی با کد «${raw}» پیدا نشد. کد را دوباره بفرستید یا فهرست را ببینید:`, [
        [{ text: '📋 فهرست کالاها', value: 'cmd_list' }, { text: '🏠 منو', value: 'cmd_home' }],
      ]);
      return;
    }

    await sendPlatformMessage(platform, tok, cid, 'برای ثبت سفارش، کد مدل کالا را بفرستید یا یکی از دکمه‌های زیر را بزنید:', [
      [{ text: '📋 فهرست کالاها', value: 'cmd_list' }, { text: '🛒 سبد خرید', value: 'cmd_cart' }],
      [{ text: '✅ ثبت سفارش', value: 'cmd_checkout' }, { text: '🏠 منو', value: 'cmd_home' }],
    ]);
  });
}

// ─── حلقه مستقیم روبیکا ───────────────────────────────────────────────────────
let _rbTimer: any = null;
let _rbRunning = false;
let _rbClearedWebhook = false;

export function stopRubikaSalesLoop() {
  _rbRunning = false;
  if (_rbTimer) {
    clearTimeout(_rbTimer);
    _rbTimer = null;
  }
}
export async function pollRubikaOnce(): Promise<number> {
  const cfg: any = await getBotConfig();
  const token = String(cfg?.rubika_token || '').trim();
  if (!cfg?.rubika_enabled || !token) return 0;

  if (!_rbClearedWebhook) {
    _rbClearedWebhook = true;
    await postJson(`${RUBIKA_BASE}/${token}/updateBotEndpoints`, { url: '' }, 8000);
  }

  let offset = '';
  try { offset = (await AsyncStorage.getItem(kRbOffset)) || ''; } catch {}

  const body: any = { limit: 20 };
  if (offset) body.offset_id = offset;

  const res = await postJson(`${RUBIKA_BASE}/${token}/getUpdates`, body, 12000);
  if (!res.ok || !res.data) return 0;

  const list = Array.isArray(res.data?.data?.updates)
    ? res.data.data.updates
    : Array.isArray(res.data?.updates)
    ? res.data.updates
    : [];

  let count = 0;
  for (const u of list) {
    const nextOff = String(u?.offset_id || u?.next_offset_id || '');
    if (nextOff) {
      try { await AsyncStorage.setItem(kRbOffset, nextOff); } catch {}
    }
    const msg = u?.new_message || u?.message || null;
    const cb = u?.callback_query || u?.inline_message || u?.button_callback || null;
    const chatId = String(
      u?.chat_id ||
      msg?.chat_id ||
      msg?.sender_id ||
      cb?.chat_id ||
      cb?.sender_id ||
      cb?.message?.chat_id ||
      ''
    ).trim();
    const text = String(
      cb?.data ||
      cb?.aux_data ||
      cb?.command_id ||
      cb?.button_id ||
      msg?.text ||
      u?.text ||
      ''
    ).trim();
    if (chatId && text) {
      const evId = String(nextOff || cb?.message_id || msg?.message_id || '');
      if (!isDuplicateEvent(`rb:${chatId}:${evId}:${text}`, 2000)) {
        count++;
        processIncomingMessage('rubika', token, chatId, text).catch(() => {});
      }
    }
  }
  return count;
}

export function startRubikaSalesLoop() {
  stopRubikaSalesLoop();
  _rbRunning = true;
  const tick = async () => {
    if (!_rbRunning) return;
    let delay = 1400;
    try {
      const n = await pollRubikaOnce();
      delay = n > 0 ? 400 : 1400;
    } catch {
      delay = 2500;
    }
    if (_rbRunning) _rbTimer = setTimeout(tick, delay);
  };
  _rbTimer = setTimeout(tick, 300);
}

// ─── حلقه مستقیم تلگرام ────────────────────────────────────────────────────────
let _tgTimer: any = null;
let _tgRunning = false;

export function stopTelegramSalesLoop() {
  _tgRunning = false;
  if (_tgTimer) {
    clearTimeout(_tgTimer);
    _tgTimer = null;
  }
}

export async function pollTelegramOnce(): Promise<number> {
  const cfg: any = await getBotConfig();
  const token = String(cfg?.telegram_token || '').trim();
  if (!cfg?.telegram_enabled || !token) return 0;

  let offset = 0;
  try {
    const raw = await AsyncStorage.getItem(kTgOffset);
    offset = raw ? parseInt(raw, 10) || 0 : 0;
  } catch {}

  const url = `${TELEGRAM_BASE}/bot${token}/getUpdates?timeout=0${offset ? `&offset=${offset}` : ''}`;
  const res = await postJson(url, {}, 12000);
  if (!res.ok || !res.data || res.data.ok === false) return 0;

  const updates = Array.isArray(res.data.result) ? res.data.result : [];
  let maxId = offset;
  let count = 0;

  for (const u of updates) {
    const uid = Number(u?.update_id || 0);
    if (uid >= maxId) maxId = uid + 1;

    const cb = u?.callback_query || null;
    const msg = u?.message || cb?.message || null;
    const chatId = String(msg?.chat?.id || cb?.from?.id || '').trim();
    const text = String(cb?.data || msg?.text || '').trim();

    if (cb?.id) {
      postJson(`${TELEGRAM_BASE}/bot${token}/answerCallbackQuery`, { callback_query_id: cb.id }, 4000).catch(() => {});
    }
    if (chatId && text) {
      const evId = String(uid || cb?.id || msg?.message_id || text);
      if (!isDuplicateEvent(`tg:${chatId}:${evId}:${text}`, 2000)) {
        count++;
        processIncomingMessage('telegram', token, chatId, text).catch(() => {});
      }
    }
  }

  if (maxId > offset) {
    try { await AsyncStorage.setItem(kTgOffset, String(maxId)); } catch {}
  }

  return count;
}

export function startTelegramSalesLoop() {
  stopTelegramSalesLoop();
  _tgRunning = true;
  const tick = async () => {
    if (!_tgRunning) return;
    let delay = 1400;
    try {
      const n = await pollTelegramOnce();
      delay = n > 0 ? 400 : 1400;
    } catch {
      delay = 2500;
    }
    if (_tgRunning) _tgTimer = setTimeout(tick, delay);
  };
  _tgTimer = setTimeout(tick, 300);
}

// ─── راه‌اندازی هم‌زمان پیام‌رسان‌های فعال ───────────────────────────────────
export function startUnifiedSalesBots() {
  startRubikaSalesLoop();
  startTelegramSalesLoop();
}

export function stopUnifiedSalesBots() {
  stopRubikaSalesLoop();
  stopTelegramSalesLoop();
}
