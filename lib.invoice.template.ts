// lib.invoice.template.ts — قالب مشترک فاکتور میزان
export function buildMizanInvoiceHtml(params: {
  invoice: any;
  prods: any[];
  esc: (v: any) => string;
  fmt: (n: any) => string;
  numToWords: (n: number) => string;
  getCurrencySync: () => { label?: string };
}): string {
  const { invoice, prods, esc, fmt, numToWords, getCurrencySync } = params;
  const curLabel = (typeof getCurrencySync === 'function' ? (getCurrencySync().label || '') : '');
  const itemsRows = (invoice.current?.items || []).map((it: any, i: number) => {
    const _u = prods.find((p: any) => String(p.code || '') === String(it.modelCode || ''));
    const bU = it.base_unit || (_u ? _u.base_unit : 'پایه');
    const pU = it.pack_unit || (_u ? _u.pack_unit : 'کارتن');
    const pS = Number(it.pack_size) || (_u ? Number(_u.pack_size) : 0);
    return '<tr>' +
      '<td style="text-align:center">' + (i + 1) + '</td>' +
      '<td style="text-align:center;font-size:11px">' + esc(it.modelCode || '—') + '</td>' +
      '<td style="text-align:right;font-weight:bold">' + esc(it.modelName || '') + '</td>' +
      '<td style="text-align:center">' + esc(it.shelf || '—') + '</td>' +
      '<td style="text-align:center">' + esc(it.quantity || 0) + ' ' + esc(bU) + '</td>' +
      '<td style="text-align:center;color:#0891b2;font-weight:bold">' + (pS > 0 ? ((Number(it.quantity) || 0) / pS).toFixed(2).replace(/\.00$/, '') + ' ' + esc(pU) : '—') + '</td>' +
      '<td style="text-align:center">' + fmt(it.priceUnit || 0) + '</td>' +
      '<td style="text-align:center;font-weight:bold">' + fmt(it.total || 0) + '</td>' +
      '</tr>';
  }).join('');
  let words = '';
  try { if (typeof numToWords === 'function') words = String(numToWords(Number(invoice.totals?.balance || 0)) || ''); } catch {}
  return '<!DOCTYPE html><html dir="rtl" lang="fa"><head><meta charset="UTF-8"><title>فاکتور ' + esc(invoice.current?.invoiceNumber || '') + '</title>' +
    '<style>' +
    '@page { size: A4; margin: 10mm; }' +
    '* { box-sizing: border-box; }' +
    'body { font-family: Tahoma, Arial, sans-serif; font-size: 12px; color: #0f172a; margin:0; padding:0; }' +
    '.header { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:3px solid #d4af37; padding-bottom:8px; margin-bottom:10px; }' +
    '.brand { font-size:24px; font-weight:bold; color:#0f2438; }' +
    '.slogan { font-size:11px; color:#64748b; margin-top:2px; }' +
    '.meta { text-align:left; font-size:11px; color:#475569; line-height:1.7; }' +
    '.title { text-align:center; font-size:20px; font-weight:bold; margin:8px 0 12px; color:#0f2438; }' +
    '.info-grid { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px; }' +
    '.info-item { border:1px solid #cbd5e1; border-radius:6px; padding:6px 10px; font-size:11px; background:#f8fafc; }' +
    '.info-item b { color:#0f2438; }' +
    'table { width:100%; border-collapse:collapse; margin-top:6px; }' +
    'thead th { background:#0f2438; color:#fff; font-size:11px; padding:8px 6px; border:1px solid #0f2438; }' +
    'tbody td { border:1px solid #e2e8f0; padding:7px 6px; font-size:11px; }' +
    'tbody tr:nth-child(even) { background:#f8fafc; }' +
    '.sum-box { margin-top:12px; border:1px solid #cbd5e1; border-radius:6px; padding:8px 12px; background:#f8fafc; }' +
    '.sum-row { display:flex; justify-content:space-between; padding:4px 0; font-size:12px; }' +
    '.sum-row b { color:#0f2438; }' +
    '.words { margin-top:8px; border:1px dashed #059669; background:#f0fdf4; padding:6px; text-align:center; font-size:11px; font-weight:bold; }' +
    '.footer { margin-top:16px; text-align:center; font-size:10px; color:#94a3b8; }' +
    '</style></head><body>' +
    '<div class="header">' +
    '<div><div class="brand">میزان</div><div class="slogan">حساب‌های دقیق، معاملات امن، ذهن آسوده</div></div>' +
    '<div class="meta"><div>📅 ' + esc(invoice.timeString || '') + '</div><div>🔢 شماره فاکتور: ' + esc(invoice.current?.invoiceNumber || '') + '</div></div>' +
    '</div>' +
    '<div class="title">فاکتور فروش</div>' +
    '<div class="info-grid">' +
    '<div class="info-item"><b>👤 مشتری:</b> ' + esc(invoice.customer?.name || '') + '</div>' +
    '<div class="info-item"><b>📞 تلفن:</b> ' + esc(invoice.customer?.phone || '') + '</div>' +
    '<div class="info-item"><b>کد:</b> ' + esc(invoice.customer?.code || '') + '</div>' +
    '<div class="info-item"><b>📍 آدرس:</b> ' + esc(invoice.customer?.address || '—') + '</div>' +
    '<div class="info-item"><b>🚚 باربری:</b> ' + esc(invoice.customer?.shipping || '—') + '</div>' +
    '</div>' +
    '<table><thead><tr>' +
    '<th style="width:5%">#</th><th style="width:15%">کد مدل</th><th style="width:30%">نام مدل</th><th style="width:8%">قفسه</th><th style="width:8%">تعداد پایه</th><th style="width:8%">تعداد کارتن</th><th style="width:16%">قیمت واحد</th><th style="width:18%">جمع</th>' +
    '</tr></thead><tbody>' + itemsRows + '</tbody></table>' +
    '<div class="sum-box">' +
    '<div class="sum-row"><span>جمع فاکتور:</span><b>' + fmt(invoice.current?.sales || 0) + ' ' + esc(curLabel) + '</b></div>' +
    '<div class="sum-row"><span>پرداخت‌شده:</span><b>' + fmt(invoice.current?.payments || 0) + ' ' + esc(curLabel) + '</b></div>' +
    '<div class="sum-row"><span>مانده این فاکتور:</span><b>' + fmt(invoice.current?.balance || 0) + ' ' + esc(curLabel) + '</b></div>' +
    (invoice.previous ? '<div class="sum-row"><span>مانده قبلی:</span><b>' + fmt(invoice.previous.balance || 0) + ' ' + esc(curLabel) + '</b></div>' : '') +
    '<div class="sum-row"><span>مانده نهایی قابل پرداخت:</span><b>' + fmt(invoice.totals?.balance || 0) + ' ' + esc(curLabel) + '</b></div>' +
    '</div>' +
    (words ? '<div class="words">مبلغ به حروف: ' + esc(words) + ' ' + esc(curLabel) + '</div>' : '') +
    '<div class="footer">میزان — ممنون از خرید شما</div>' +
    '</body></html>';
}
