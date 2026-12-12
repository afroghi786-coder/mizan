import { Platform, Linking } from 'react-native';
import { supabase } from './lib';
import AsyncStorage from './lib.storage';
import { syncToServer, getQueue, getDirtyTables, removeDirtyTables, setDirtyTables, getSalesGrouped, getPurchasesGrouped } from './lib.offline';

const FN_BASE = 'https://paslxvwlbojdzflbmyoh.supabase.co/functions/v1';
const DEST_KEY = '@mizan_sync_destination';

const TAB_TASKS: { tab: string; keys: string[] }[] = [
  { tab: 'sales', keys: ['@mizan_local_sales_grouped'] },
  { tab: 'purchases', keys: ['@mizan_local_purchases_grouped'] },
  { tab: 'sales_returns', keys: ['@mizan_local_sales_returns'] },
  { tab: 'purchase_returns', keys: ['@mizan_local_purchase_returns'] },
  { tab: 'expenses', keys: ['@mizan_local_expenses'] },
  { tab: 'employees', keys: ['@mizan_local_employees'] },
  { tab: 'salary_payments', keys: ['@mizan_local_salary_payments'] },
  { tab: 'employee_loans', keys: ['@mizan_local_employee_loans'] },
  { tab: 'attendance', keys: ['@mizan_local_attendance'] },
  { tab: 'employee_leaves', keys: ['@mizan_local_employee_leaves'] },
  { tab: 'payroll_batches', keys: ['@mizan_local_payroll_batches'] },
  { tab: 'parties', keys: ['@mizan_local_parties'] },
  { tab: 'partners', keys: ['@mizan_local_partners'] },
  { tab: 'partner_transactions', keys: ['@mizan_local_ptx_'] },
  { tab: 'partner_bank_accounts', keys: ['@mizan_local_pba_'] },
  { tab: 'products', keys: ['@mizan_local_products'] },
  { tab: 'settings', keys: ['@mizan_local_settings'] },
  { tab: 'banks', keys: ['@mizan_local_banks'] },
  { tab: 'shippings', keys: ['@mizan_local_shippings'] },
  { tab: 'stock_adjustments', keys: ['@mizan_local_stock_adjustments'] },
  { tab: 'fx_hawalas', keys: ['@mizan_local_fx_hawalas'] },
  { tab: 'fx_boxes', keys: ['@mizan_local_fx_boxes'] },
  { tab: 'fx_transfers', keys: ['@mizan_local_fx_transfers'] },
  { tab: 'fx_checks', keys: ['@mizan_local_fx_checks'] },
  { tab: 'fx_customers', keys: ['@mizan_local_fx_customers'] },
  { tab: 'fx_partners', keys: ['@mizan_local_fx_partners'] },
  { tab: '_deleted', keys: ['@mizan_tombstones'] },
  { tab: '_audit', keys: ['@mizan_audit_events'] },
];

export type SyncDestination = 'server' | 'private' | 'both';

export async function getSyncDestination(): Promise<SyncDestination> {
  if (Platform.OS !== 'web') return 'private';
  const v = await AsyncStorage.getItem(DEST_KEY);
  if (v === 'server' || v === 'private' || v === 'both') return v;
  return 'private';
}

export async function setSyncDestination(v: SyncDestination) {
  await AsyncStorage.setItem(DEST_KEY, v);
}

const BRIDGE_URL_KEY = '@mizan_bridge_url';
const BRIDGE_SECRET_KEY = '@mizan_bridge_key';

export async function getBridgeConfig() {
  let url = (await AsyncStorage.getItem(BRIDGE_URL_KEY)) || '';
  let key = (await AsyncStorage.getItem(BRIDGE_SECRET_KEY)) || '';

  if (url && key) return { url, key };

  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user?.id) {
      const { data } = await supabase
        .from('google_sheet_connections')
        .select('bridge_url, bridge_key')
        .eq('user_id', user.id)
        .maybeSingle();
      const su = String(data?.bridge_url || '').trim();
      const sk = String(data?.bridge_key || '').trim();
      if (su && sk) {
        await AsyncStorage.setItem(BRIDGE_URL_KEY, su);
        await AsyncStorage.setItem(BRIDGE_SECRET_KEY, sk);
        url = su;
        key = sk;
      } else {
        if (!url && su) { url = su; await AsyncStorage.setItem(BRIDGE_URL_KEY, su); }
        if (!key && sk) { key = sk; await AsyncStorage.setItem(BRIDGE_SECRET_KEY, sk); }
      }
    }
  } catch {}

  return { url, key };
}

export async function setBridgeConfig(url: string, key: string) {
  const u = String(url || '').trim();
  const k = String(key || '').trim();

  await AsyncStorage.setItem(BRIDGE_URL_KEY, u);
  await AsyncStorage.setItem(BRIDGE_SECRET_KEY, k);

  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user?.id) {
      const { data: existing } = await supabase
        .from('google_sheet_connections')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle();

      if (existing) {
        await supabase
          .from('google_sheet_connections')
          .update({
            bridge_url: u || null,
            bridge_key: k || null,
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', user.id);
      } else {
        await supabase
          .from('google_sheet_connections')
          .insert({
            user_id: user.id,
            refresh_token: '',
            bridge_url: u || null,
            bridge_key: k || null,
            updated_at: new Date().toISOString(),
          });
      }
    }
  } catch {}
}

export async function bridgePing() {
  const cfg = await getBridgeConfig();
  if (!cfg.url) throw new Error('آدرس واسط امن وارد نشده است');
  if (!cfg.key) throw new Error('کلید امن واسط وارد نشده است');
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'ping', key: cfg.key }),
  });
  const txt = await res.text();
  let data: any = null;
  try { data = JSON.parse(txt); } catch { data = { raw: txt }; }
  if (!res.ok) throw new Error('خطای واسط: ' + (data?.error || res.status));
  if (!data || data.ok !== true) throw new Error('پاسخ نامعتبر: ' + (data?.error || txt.slice(0, 120)));
  return data;
}

export async function bridgeNextNumber(kind: 'sale' | 'purchase' | 'customer', min: number): Promise<number | null> {
  try {
    const cfg = await getBridgeConfig();
    if (!cfg.url || !cfg.key) return null;
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'next-number', key: cfg.key, kind: kind, min: Number(min) || 1000 }),
    });
    const txt = await res.text();
    let data: any = null;
    try { data = JSON.parse(txt); } catch { data = { raw: txt }; }
    if (!res.ok || !data || data.ok !== true) return null;
    const n = Number(data.next) || 0;
    return n > 0 ? n : null;
  } catch { return null; }
}

export async function bridgePull() {
  const cfg = await getBridgeConfig();
  if (!cfg.url) throw new Error('آدرس واسط امن وارد نشده است');
  if (!cfg.key) throw new Error('کلید امن واسط وارد نشده است');
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'pull', key: cfg.key }),
  });
  const txt = await res.text();
  let data: any = null;
  try { data = JSON.parse(txt); } catch { data = { raw: txt }; }
  if (!res.ok) throw new Error('خطای واسط: ' + (data?.error || res.status));
  if (!data || data.ok !== true) throw new Error('پاسخ نامعتبر: ' + (data?.error || txt.slice(0, 120)));
  return data;
}

export async function bridgeSaveTest() {
  const cfg = await getBridgeConfig();
  if (!cfg.url) throw new Error('آدرس واسط امن وارد نشده است');
  if (!cfg.key) throw new Error('کلید امن واسط وارد نشده است');
  const row = { test: 'ok', at: new Date().toISOString(), device: (await AsyncStorage.getItem('@mizan_device_id')) || '' };
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'save', key: cfg.key, table: '_bridge_test', rows: [row] }),
  });
  const txt = await res.text();
  let data: any = null;
  try { data = JSON.parse(txt); } catch { data = { raw: txt }; }
  if (!res.ok) throw new Error('خطای واسط: ' + (data?.error || res.status));
  if (!data || data.ok !== true) throw new Error('پاسخ نامعتبر: ' + (data?.error || txt.slice(0, 120)));
  return data;
}

export async function bridgeSaveTable(table: string, rows: any[]) {
  const cfg = await getBridgeConfig();
  if (!cfg.url) throw new Error('آدرس واسط امن وارد نشده است');
  if (!cfg.key) throw new Error('کلید امن واسط وارد نشده است');
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'save', key: cfg.key, table: table, rows: rows || [] }),
  });
  const txt = await res.text();
  let data: any = null;
  try { data = JSON.parse(txt); } catch { data = { raw: txt }; }
  if (!res.ok) throw new Error('خطای واسط: ' + (data?.error || res.status));
  if (!data || data.ok !== true) throw new Error('پاسخ نامعتبر: ' + (data?.error || txt.slice(0, 120)));
  return data;
}

export async function bridgeDeleteTable(table: string, keys: string[]) {
  const cfg = await getBridgeConfig();
  if (!cfg.url) throw new Error('آدرس واسط امن وارد نشده است');
  if (!cfg.key) throw new Error('کلید امن واسط وارد نشده است');
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'delete', key: cfg.key, table: table, keys: keys || [] }),
  });
  const txt = await res.text();
  let data: any = null;
  try { data = JSON.parse(txt); } catch { data = { raw: txt }; }
  if (!res.ok) throw new Error('خطای واسط: ' + (data?.error || res.status));
  if (!data || data.ok !== true) throw new Error('پاسخ نامعتبر: ' + (data?.error || txt.slice(0, 120)));
  return data;
}

export async function bridgeUpsertTable(table: string, rows: any[]) {
  const cfg = await getBridgeConfig();
  if (!cfg.url) throw new Error('آدرس واسط امن وارد نشده است');
  if (!cfg.key) throw new Error('کلید امن واسط وارد نشده است');
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'upsert', key: cfg.key, table: table, rows: rows || [] }),
  });
  const txt = await res.text();
  let data: any = null;
  try { data = JSON.parse(txt); } catch { data = { raw: txt }; }
  if (!res.ok) throw new Error('خطای واسط: ' + (data?.error || res.status));
  if (!data || data.ok !== true) throw new Error('پاسخ نامعتبر: ' + (data?.error || txt.slice(0, 120)));
  return data;
}

export async function bridgeSaveAll() {
  const cfg = await getBridgeConfig();
  if (!cfg.url) throw new Error('آدرس واسط امن وارد نشده است');
  if (!cfg.key) throw new Error('کلید امن واسط وارد نشده است');
  const allKeys = await getAllMizanKeys();
  const summary: any[] = [];
  for (const t of TAB_TASKS) {
    const rows: any[] = [];
    for (const key of t.keys) {
      if (key.endsWith('_')) {
        for (const k of allKeys) {
          if (k.startsWith(key)) {
            const v = await AsyncStorage.getItem(k);
            if (v) {
              try {
                const arr = JSON.parse(v);
                if (Array.isArray(arr)) rows.push(...arr);
              } catch {}
            }
          }
        }
      } else {
        const v = await AsyncStorage.getItem(key);
        if (v) {
          try {
            const arr = JSON.parse(v);
            if (Array.isArray(arr)) rows.push(...arr);
            else if (arr && typeof arr === 'object') rows.push(arr);
          } catch {}
        }
      }
    }
    await bridgeSaveTable(t.tab, rows);
    summary.push({ tab: t.tab, rows: rows.length });
  }
  return { ok: true, summary };
}

async function getToken() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || '';
}

async function getAllMizanKeys(): Promise<string[]> {
  try {
    if (Platform.OS === 'web') {
      try {
        return Object.keys(localStorage).filter(k => k.startsWith('@mizan_'));
      } catch {
        return [];
      }
    }
    const keys = await AsyncStorage.getAllKeys();
    return (keys || []).filter((k: string) => k.startsWith('@mizan_'));
  } catch {
    return [];
  }
}

export async function getPrivateConnection() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase
    .from('google_sheet_connections')
    .select('email, spreadsheet_id, updated_at')
    .eq('user_id', user.id)
    .maybeSingle();
  return data || null;
}

export async function startPrivateOAuth() {
  const token = await getToken();
  if (!token) throw new Error('لطفاً وارد شوید');
  const res = await fetch(FN_BASE + '/google-oauth-start', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
  });
  const data: any = await res.json();
  if (!res.ok || !data.authUrl) throw new Error(data.error || 'خطا در شروع اتصال');
  if (Platform.OS === 'web') window.open(data.authUrl, '_blank');
  else await Linking.openURL(data.authUrl);
  return true;
}

export async function syncPrivateTables(onProgress?: (done: number, total: number, tab: string) => void) {
  const token = await getToken();
  if (!token) throw new Error('لطفاً وارد شوید');
  const rawDirty = await AsyncStorage.getItem('@mizan_dirty_tables');
  const hasDirtyKey = rawDirty !== null;
  let dirty: string[] = [];
  if (hasDirtyKey) { try { dirty = JSON.parse(rawDirty as string); } catch { dirty = []; } }
  if (!Array.isArray(dirty)) dirty = [];

  const always = ['_deleted', '_audit', 'partner_transactions', 'partner_bank_accounts'];
  let tablesToSync: { tab: string; keys: string[] }[] = [];
  if (!hasDirtyKey) {
    tablesToSync = TAB_TASKS;
  } else {
    const set = new Set([...dirty.map(String), ...always]);
    tablesToSync = TAB_TASKS.filter(t => set.has(t.tab));
  }

  if (!tablesToSync.length) {
    return [];
  }

  const total = tablesToSync.length;
  let done = 0;
  const results: any[] = [];
  const allKeys = await getAllMizanKeys();
  for (const t of tablesToSync) {
    const miniBackup: any = { app: 'mizan', keys: {} };
    for (const key of t.keys) {
      if (key.endsWith('_')) {
        for (const k of allKeys) {
          if (k.startsWith(key)) {
            const v = await AsyncStorage.getItem(k);
            if (v) miniBackup.keys[k] = v;
          }
        }
      } else {
        const v = await AsyncStorage.getItem(key);
        if (v) miniBackup.keys[key] = v;
      }
    }
    const res = await fetch(FN_BASE + '/google-sheets-sync', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ backup: miniBackup, tables: [t.tab] }),
    });
    const data: any = await res.json();
    const ok = res.ok && data && data.ok !== false;
    results.push({ tab: t.tab, ok, data });
    done++;
    if (onProgress) onProgress(done, total, t.tab);
  }

  // PHASE_D_SHEET_DELETE — حذف واقعی ردیف‌های tombstone از شیت
  try {
    const _rawT = await AsyncStorage.getItem('@mizan_tombstones');
    let _arrT: any[] = [];
    try { _arrT = _rawT ? JSON.parse(_rawT) : []; } catch { _arrT = []; }
    if (Array.isArray(_arrT) && _arrT.length) {
      // __SYNCED_TOMBSTONES__: خواندن لیست مواردی که قبلاً از شیت حذف شده‌اند
      let _syncedSet = new Set<string>();
      try {
        const _rawSync = await AsyncStorage.getItem('@mizan_tombstones_synced');
        if (_rawSync) {
          const _syncedArr = JSON.parse(_rawSync);
          for (const _sk of _syncedArr) _syncedSet.add(String(_sk));
        }
      } catch {}

      const _byTable: Record<string, string[]> = {};
      for (const _t of _arrT) {
        if (!_t) continue;
        const _tab = String(_t.table || '').trim();
        const _k = String(_t.key || '').trim();
        if (!_tab || !_k) continue;
        if (_tab === '_deleted' || _tab === '_audit') continue;
        if (_tab !== 'sales' && _tab !== 'purchases') continue;
        // __SYNCED_TOMBSTONES__: اگر قبلاً از شیت حذف شده، دوباره تلاش نکن
        const _fullKey = _tab + '||' + _k;
        if (_syncedSet.has(_fullKey)) continue;
        if (!_byTable[_tab]) _byTable[_tab] = [];
        _byTable[_tab].push(_k);
      }
      for (const _tab of Object.keys(_byTable)) {
        const _keys = _byTable[_tab];
        if (!_keys.length) continue;
        try {
          await bridgeDeleteTable(_tab, _keys);
          results.push({ tab: _tab, ok: true, deleted: _keys.length, _phaseD: true });
        } catch (e: any) {
          results.push({ tab: _tab, ok: false, error: e?.message || String(e), _phaseD: true });
        }
      }
    }
  } catch {}

  const successful = results.filter(r => r.ok).map(r => r.tab);
  if (!hasDirtyKey) {
    const failed = tablesToSync.filter(t => !successful.includes(t.tab)).map(t => t.tab);
    await setDirtyTables(failed);
  } else if (successful.length) {
    await removeDirtyTables(successful);
  }
  return results;
}

export async function pullBridgeTables(onProgress?: (done: number, total: number, tab: string) => void) {
  const cfg = await getBridgeConfig();
  if (!cfg.url || !cfg.key) throw new Error('واسط امن تنظیم نشده است');
  const data = await bridgePull();
  const tables = data?.tables || {};
  const total = PULL_TABLES.length;
  let done = 0;
  let added = 0, updated = 0, removed = 0;

  for (const tab of PULL_TABLES) {
    const rows = tables[tab] || [];
    let r = { added: 0, updated: 0, removed: 0 };
    if (tab === '_deleted') r = await mergeTombstones(rows);
    else if (tab === '_audit') r = await mergeAuditEvents(rows);
    else if (tab === 'sales') r = await mergeGroupedInvoices('@mizan_local_sales_grouped', rows);
    else if (tab === 'purchases') r = await mergeGroupedInvoices('@mizan_local_purchases_grouped', rows);
    else if (tab === 'partner_transactions') r = await mergePartnerPrefixed('@mizan_local_ptx_', rows);
    else if (tab === 'partner_bank_accounts') r = await mergePartnerPrefixed('@mizan_local_pba_', rows);
    else if (PULL_LOCAL_KEYS[tab]) r = await mergeList(PULL_LOCAL_KEYS[tab], rows);

    added += r.added; updated += r.updated; removed += r.removed;
    // __REBUILD_ALL_SALES_FULL__
    if (tab === 'sales') {
      try {
        const _g = await AsyncStorage.getItem('@mizan_local_sales_grouped');
        const _s = await AsyncStorage.getItem('@mizan_local_sales');
        const _grouped = _g ? JSON.parse(_g) : [];
        const _rows = _s ? JSON.parse(_s) : [];
        const _all = [..._rows, ..._grouped];
        await AsyncStorage.setItem('@mizan_local_all_sales_full', JSON.stringify(_all));
        await AsyncStorage.setItem('@mizan_local_all_sales_for_lookup', JSON.stringify(_all));
        console.log('[REBUILD] all_sales_full rebuilt:', _all.length);
      } catch {}
    }
    if (tab === 'purchases') {
      try {
        const _g = await AsyncStorage.getItem('@mizan_local_purchases_grouped');
        const _s = await AsyncStorage.getItem('@mizan_local_purchases');
        const _grouped = _g ? JSON.parse(_g) : [];
        const _rows = _s ? JSON.parse(_s) : [];
        const _all = [..._rows, ..._grouped];
        await AsyncStorage.setItem('@mizan_local_all_purchases_full', JSON.stringify(_all));
      } catch {}
    }
    done++;
    if (onProgress) onProgress(done, total, tab);
  }

    // PHASE_D_IN_PULL — حذف واقعی ردیف‌های tombstone از شیت بعد از هر pull
  try {
    const _rawT = await AsyncStorage.getItem('@mizan_tombstones');
    let _arrT: any[] = [];
    try { _arrT = _rawT ? JSON.parse(_rawT) : []; } catch { _arrT = []; }
    if (Array.isArray(_arrT) && _arrT.length) {
      const _byTable: Record<string, string[]> = {};
      for (const _t of _arrT) {
        if (!_t) continue;
        const _tab = String(_t.table || '').trim();
        const _k = String(_t.key || '').trim();
        if (!_tab || !_k) continue;
        if (_tab === '_deleted' || _tab === '_audit') continue;
        // فقط فروش و خرید مثل قبل خودکار از شیت حذف شوند
        if (_tab !== 'sales' && _tab !== 'purchases') continue;
        if (!_byTable[_tab]) _byTable[_tab] = [];
        _byTable[_tab].push(_k);
      }
      for (const _tab of Object.keys(_byTable)) {
        const _keys = _byTable[_tab];
        if (!_keys.length) continue;
        try {
          await bridgeDeleteTable(_tab, _keys);
          console.log('[PULL_DELETE] حذف از شیت:', _tab, 'کلیدها:', _keys.length);
          // __SYNCED_TOMBSTONES__: ثبت به عنوان "سینک‌شده" (بدون حذف از لیست بازیابی)
          try {
            for (const _k of _keys) _syncedSet.add(_tab + '||' + _k);
            await AsyncStorage.setItem('@mizan_tombstones_synced', JSON.stringify(Array.from(_syncedSet)));
          } catch {}
        } catch (e: any) {
          console.log('[PULL_DELETE] خطا در حذف:', _tab, e?.message || e);
        }
      }
    }
  } catch (e: any) {
    console.log('[PULL_DELETE] خطای کلی:', e?.message || e);
  }

return { ok: true, added, updated, removed, totalTables: total };
}

export async function syncBridgeTables(onProgress?: (done: number, total: number, tab: string) => void) {
  const cfg = await getBridgeConfig();
  if (!cfg.url || !cfg.key) throw new Error('آدرس یا کلید پل تنظیم نشده است');

  const rawDirty = await AsyncStorage.getItem('@mizan_dirty_tables');
  const hasDirtyKey = rawDirty !== null;
  let dirty: string[] = [];
  if (hasDirtyKey) { try { dirty = JSON.parse(rawDirty as string); } catch { dirty = []; } }
  if (!Array.isArray(dirty)) dirty = [];

  const always = ['_deleted', '_audit', 'partner_transactions', 'partner_bank_accounts'];
  let tablesToSync: { tab: string; keys: string[] }[] = [];
  if (!hasDirtyKey) {
    tablesToSync = TAB_TASKS;
  } else {
    const set = new Set([...dirty.map(String), ...always]);
    tablesToSync = TAB_TASKS.filter(t => set.has(t.tab));
  }

  const results: any[] = [];
  let done = 0;
  const total = tablesToSync.length;

  if (tablesToSync.length) {
    const allKeys = await getAllMizanKeys();
    for (const t of tablesToSync) {
      const rows: any[] = [];
      for (const key of t.keys) {
        if (key.endsWith('_')) {
          const baseName = key.replace('@mizan_local_', '');
          for (const k of allKeys) {
            if (k.startsWith(key) || k.includes('_local_' + baseName)) {
              const v = await AsyncStorage.getItem(k);
              if (v) {
                try {
                  const arr = JSON.parse(v);
                  if (Array.isArray(arr)) rows.push(...arr);
                } catch {}
              }
            }
          }
        } else {
          const v = await AsyncStorage.getItem(key);
          if (v) {
            try {
              const arr = JSON.parse(v);
              if (Array.isArray(arr)) rows.push(...arr);
              else if (arr && typeof arr === 'object') rows.push(arr);
            } catch {}
          }
        }
      }
      try {
        const useSave = (t.tab === '_deleted' || t.tab === '_audit');
        if (useSave) {
          await bridgeSaveTable(t.tab, rows);
        } else {
          let finalRows = rows;
          if (t.tab === 'sales') {
            try {
              const grouped = await getSalesGrouped();
              const map: Record<string, any> = {};
              for (const r of finalRows || []) { const k = String(r.invoice || r.invoice_number || r.local_id || ''); if (k) map[k] = r; }
              for (const g of grouped || []) { const k = String(g.invoice || g.local_id || ''); if (k) map[k] = g; }
              finalRows = Object.values(map);
            } catch {}
          }
          if (t.tab === 'purchases') {
            try {
              const grouped = await getPurchasesGrouped();
              const map: Record<string, any> = {};
              for (const r of finalRows || []) { const k = String(r.invoice || r.invoice_number || r.local_id || ''); if (k) map[k] = r; }
              for (const g of grouped || []) { const k = String(g.invoice || g.local_id || ''); if (k) map[k] = g; }
              finalRows = Object.values(map);
            } catch {}
          }

          // SYNC_NO_REUPLOAD — filter out any tombstoned rows before upload
          try {
            const tombstones = await getTombstones();
            const tombSet = new Set<string>();
            for (const tomb of tombstones || []) {
              const k = String(tomb?.key || '').trim();
              if (k) tombSet.add(k);
            }
            if (tombSet.size > 0) {
              finalRows = (finalRows || []).filter((r: any) => {
                const raw = String(r?.invoice || r?.invoice_number || r?.local_id || r?.id || r?.code || '').trim();
                if (!raw) return true;
                if (tombSet.has(raw)) return false;
                if (raw.startsWith('grp_sale_') && tombSet.has(raw.slice(9))) return false;
                if (raw.startsWith('grp_purchase_') && tombSet.has(raw.slice(13))) return false;
                return true;
              });
            }
          } catch {}
          await bridgeUpsertTable(t.tab, finalRows);
        }
        results.push({ tab: t.tab, ok: true, rows: rows.length });
      } catch (e: any) {
        results.push({ tab: t.tab, ok: false, error: e?.message || String(e) });
      }
      done++;
      if (onProgress) onProgress(done, total, t.tab);
    }
  }

  // FORCE_PARTNER_TABLES — هم کلید عادی هم namespaced
  try {
    const allKeys2 = await getAllMizanKeys();
    const forceTabs = [
      { tab: 'partner_transactions', prefix: '@mizan_local_ptx_', base: 'ptx_' },
      { tab: 'partner_bank_accounts', prefix: '@mizan_local_pba_', base: 'pba_' },
    ];
    for (const f of forceTabs) {
      const rows: any[] = [];
      for (const k of allKeys2) {
        if (!k.startsWith(f.prefix) && !k.includes('_local_' + f.base)) continue;
        const v = await AsyncStorage.getItem(k);
        if (!v) continue;
        try { const arr = JSON.parse(v); if (Array.isArray(arr)) rows.push(...arr); } catch {}
      }
      if (rows.length) {
        await bridgeUpsertTable(f.tab, rows);
        results.push({ tab: f.tab, ok: true, rows: rows.length, forced: true });
      }
    }
  } catch (e: any) {
    results.push({ tab: 'partner_force', ok: false, error: e?.message || String(e) });
  }

  const successful = results.filter(r => r.ok).map(r => r.tab);
  if (!hasDirtyKey) {
    const failed = tablesToSync.filter(t => !successful.includes(t.tab)).map(t => t.tab);
    await setDirtyTables(failed);
  } else if (successful.length) {
    await removeDirtyTables(successful);
  }

  return results;
}

// __AUTO_SYNC__: سینک خودکار هر ۱۵ ثانیه (فقط در وب و ویندوز)
let _autoSyncTimer: any = null;
let _autoSyncRunning = false;
if (typeof window !== 'undefined') {
  window.addEventListener('mizan:sync-settings-changed', () => { startAutoSync(); });
window.addEventListener('mizan:sync-interval-changed', () => { startAutoSync(); });
}

export async function startAutoSync() {
  // __RESTART_FULL__: تایمر قبلی را کاملاً پاک کن
  if (_autoSyncTimer) {
    clearInterval(_autoSyncTimer);
    _autoSyncTimer = null;
    _autoSyncRunning = false;
  }
  try {
    const dest = await getSyncDestination();
    // __FIX_AUTOSYNC_OFFLINE__: اگر آفلاین بود، ۲ ثانیه بعد دوباره تلاش کن (تایمر را نکش)
    if (dest === 'offline') {
      console.log('[AUTO_SYNC] حالت آفلاین - تلاش مجدد در ۲ ثانیه...');
      setTimeout(() => startAutoSync(), 2000);
      return;
    }
    // __CHECK_BRIDGE__: اگر تنظیمات واسط امن آماده نبود، ۳ ثانیه بعد دوباره تلاش کن
    try {
      const cfg = await getBridgeConfig();
      if (!cfg.url || !cfg.key) {
        console.log('[AUTO_SYNC] تنظیمات واسط امن آماده نیست، ۳ ثانیه دیگر تلاش می‌کنم...');
        setTimeout(() => startAutoSync(), 3000);
        return;
      }
    } catch {}
    
    const rawInt = await AsyncStorage.getItem('@mizan_sync_interval');
    const rawUnit = await AsyncStorage.getItem('@mizan_sync_interval_unit');
    let intervalMs = 15000;
    if (rawInt && rawUnit) {
      const val = Number(rawInt);
      if (val > 0) {
        if (rawUnit === 's') intervalMs = val * 1000;
        else if (rawUnit === 'm') intervalMs = val * 60 * 1000;
        else if (rawUnit === 'h') intervalMs = val * 3600 * 1000;
      }
    }
    
    console.log('[AUTO_SYNC] تایمر فعال شد - هر ' + (intervalMs/1000) + ' ثانیه');
    window.__autosync_status = 'active';
    
    _autoSyncTimer = setInterval(async () => {
      if (_autoSyncRunning) return;
      _autoSyncRunning = true;
      try {
        const dest2 = await getSyncDestination();
        if (dest2 === 'offline') {
          _autoSyncRunning = false;
          return;
        }
        console.log('[AUTO_SYNC] اجرای خودکار سینک (مثل دکمه دستی)...');
        window.__autosync_status = 'syncing...';
        await syncByDestination(); // دقیقاً همان تابعی که دکمه دستی اجرا می‌کند
        window.__autosync_status = 'last sync: ' + new Date().toLocaleTimeString();
      } catch (e: any) {
        console.log('[AUTO_SYNC] خطا:', e?.message || e);
        window.__autosync_status = 'error: ' + e?.message;
      } finally {
        _autoSyncRunning = false;
      }
    }, intervalMs);
  } catch (e: any) {
    console.log('[AUTO_SYNC] خطا در راه‌اندازی:', e?.message || e);
    window.__autosync_status = 'init error';
  }
}

// گوش دادن به تغییر تنظیمات برای ریستارت تایمر
if (typeof window !== 'undefined') {
  window.addEventListener('mizan:sync-settings-changed', () => {
    try { startAutoSync(); } catch {}
  });
}

// گوش دادن به تغییر تنظیمات برای ریستارت تایمر
if (typeof window !== 'undefined') {
  window.addEventListener('mizan:sync-settings-changed', () => {
    try { startAutoSync(); } catch {}
  });
}

export function stopAutoSync() {
  if (_autoSyncTimer) {
    clearInterval(_autoSyncTimer);
    _autoSyncTimer = null;
    console.log('[AUTO_SYNC] متوقف شد');
  }
}

export async function syncNow() {
  try {
    const cfg = await getBridgeConfig();
    if (!cfg.url || !cfg.key) return { ok: 0, fail: 0 };
    const results = await syncBridgeTables();
    const ok = results.filter((r: any) => r.ok).length;
    return { ok, fail: results.length - ok };
  } catch { return { ok: 0, fail: 0 }; }
}

export async function markTableDirty(table: string) {
  try {
    const raw = await AsyncStorage.getItem('@mizan_dirty_tables');
    let arr: string[] = [];
    try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    if (!arr.includes(table)) {
      arr.push(table);
      await AsyncStorage.setItem('@mizan_dirty_tables', JSON.stringify(arr));
    }
  } catch {}
}

export async function syncByDestination(onProgress?: (done: number, total: number) => void) {
  const dest = await getSyncDestination();
  const cfg = await getBridgeConfig();
  const useBridge = !!(cfg.url && cfg.key);

  if (dest === 'private') {
    // ابتدا صف غیرتجاری (مثل بازار زنده صرافی) به Supabase می‌رود.
    // تجاری داخل syncToServer حذف می‌شود و به Supabase نمی‌رود.
    const serverRes = await syncToServer(onProgress);

    if (!useBridge) {
      if (Platform.OS !== 'web') {
        throw new Error('برای سینک در گوشی، ابتدا واسط امن را تنظیم کنید');
      }
      await pullPrivateTables((d, t) => onProgress?.(d, t));
      const rows = await syncPrivateTables((d, t) => onProgress?.(d, t));
      const ok = rows.filter(r => r.ok).length;
      return { ok: serverRes.ok + ok, fail: serverRes.fail + (rows.length - ok) };
    }
    await pullBridgeTables((d, t) => onProgress?.(d, t));
    const rows = await syncBridgeTables((d, t) => onProgress?.(d, t));
    const ok = rows.filter(r => r.ok).length;
    return { ok: serverRes.ok + ok, fail: serverRes.fail + (rows.length - ok) };
  }

  if (dest === 'server') {
    // بخش غیرتجاری (مثل بازار زنده صرافی) به Supabase می‌رود.
    const serverRes = await syncToServer(onProgress);

    // بخش تجاری حتی با مقصد سرور، فقط به Google Sheets می‌رود.
    if (!useBridge) {
      if (Platform.OS !== 'web') {
        return serverRes;
      }
      await pullPrivateTables((d, t) => onProgress?.(d, t));
      const rows = await syncPrivateTables((d, t) => onProgress?.(d, t));
      const pOk = rows.filter(r => r.ok).length;
      return { ok: serverRes.ok + pOk, fail: serverRes.fail + (rows.length - pOk) };
    }
    await pullBridgeTables((d, t) => onProgress?.(d, t));
    const rows = await syncBridgeTables((d, t) => onProgress?.(d, t));
    const pOk = rows.filter(r => r.ok).length;
    return { ok: serverRes.ok + pOk, fail: serverRes.fail + (rows.length - pOk) };
  }

  const serverRes = await syncToServer(onProgress);
  if (useBridge) {
    await pullBridgeTables((d, t) => onProgress?.(d, t));
    const rows = await syncBridgeTables((d, t) => onProgress?.(d, t));
    const pOk = rows.filter(r => r.ok).length;
    return { ok: serverRes.ok + pOk, fail: serverRes.fail + (rows.length - pOk) };
  }
  if (Platform.OS !== 'web') {
    return serverRes;
  }
  await pullPrivateTables((d, t) => onProgress?.(d, t));
  const rows = await syncPrivateTables((d, t) => onProgress?.(d, t));
  const pOk = rows.filter(r => r.ok).length;
  return { ok: serverRes.ok + pOk, fail: serverRes.fail + (rows.length - pOk) };

  try { if (typeof window !== 'undefined') window.dispatchEvent(new Event('mizan:sync-refresh')); } catch {}
}

export async function clearAuditInSheet() {
  const token = await getToken();
  if (!token) throw new Error('لطفاً وارد شوید');
  const res = await fetch(FN_BASE + '/google-sheets-clear-audit', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const data: any = await res.json();
  if (!res.ok || data?.ok !== true) {
    throw new Error(data?.error || data?.detail || 'خطا در پاک کردن تاریخچه شیت');
  }
  return true;
}

export async function disconnectPrivate() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('google_sheet_connections').delete().eq('user_id', user.id);
}


const PULL_TABLES = [
  '_deleted','_audit','sales','purchases',
  'sales_returns','purchase_returns',
  'expenses','employees','salary_payments','employee_loans','attendance',
  'employee_leaves','payroll_batches','parties','partners','partner_transactions',
  'partner_bank_accounts','products','settings','banks','shippings','stock_adjustments',
  'fx_hawalas','fx_boxes','fx_transfers','fx_checks','fx_customers','fx_partners',
];

const PULL_LOCAL_KEYS: Record<string, string> = {
  expenses: '@mizan_local_expenses',
  employees: '@mizan_local_employees',
  salary_payments: '@mizan_local_salary_payments',
  employee_loans: '@mizan_local_employee_loans',
  attendance: '@mizan_local_attendance',
  employee_leaves: '@mizan_local_employee_leaves',
  payroll_batches: '@mizan_local_payroll_batches',
  parties: '@mizan_local_parties',
  partners: '@mizan_local_partners',
  products: '@mizan_local_products',
  sales_returns: '@mizan_local_sales_returns',
  purchase_returns: '@mizan_local_purchase_returns',
  settings: '@mizan_local_settings',
  banks: '@mizan_local_banks',
  shippings: '@mizan_local_shippings',
  stock_adjustments: '@mizan_local_stock_adjustments',
  fx_hawalas: '@mizan_local_fx_hawalas',
  fx_boxes: '@mizan_local_fx_boxes',
  fx_transfers: '@mizan_local_fx_transfers',
  fx_checks: '@mizan_local_fx_checks',
  fx_customers: '@mizan_local_fx_customers',
  fx_partners: '@mizan_local_fx_partners',
};

function keyOfRow(r: any): string {
  return String(r?.local_id || r?.id || r?.code || r?.name || '');
}

function tsOf(v: any): number {
  const t = Date.parse(String(v || ''));
  return isNaN(t) ? 0 : t;
}

async function getTombstones(): Promise<Record<string, string>> {
  const raw = await AsyncStorage.getItem('@mizan_tombstones');
  let arr: any[] = [];
  try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
  const map: Record<string, string> = {};
  if (Array.isArray(arr)) {
    for (const t of arr) {
      if (t && t.key) map[String(t.key)] = String(t.deleted_at || t.deletedAt || '');
    }
  }
  return map;
}

async function saveTombstones(map: Record<string, string>) {
  const arr = Object.keys(map).map(k => ({ key: k, deleted_at: map[k] }));
  await AsyncStorage.setItem('@mizan_tombstones', JSON.stringify(arr));
}

async function getTombstonesForTable(table: string): Promise<Record<string, string>> {
  const raw = await AsyncStorage.getItem('@mizan_tombstones');
  let arr: any[] = [];
  try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
  const map: Record<string, string> = {};
  if (Array.isArray(arr)) {
    for (const t of arr) {
      if (t && t.table === table && t.key) {
        map[String(t.key)] = String(t.deleted_at || t.deletedAt || '');
      }
    }
  }
  return map;
}

async function saveTombstonesForTable(table: string, map: Record<string, string>) {
  const raw = await AsyncStorage.getItem('@mizan_tombstones');
  let arr: any[] = [];
  try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
  if (!Array.isArray(arr)) arr = [];
  const others = arr.filter((t: any) => !(t && t.table === table));
  const mine = Object.keys(map).map(k => ({ table: table, key: k, deleted_at: map[k] }));
  await AsyncStorage.setItem('@mizan_tombstones', JSON.stringify([...others, ...mine]));
}


// ═══ گزارش تضاد ═══
const CONFLICTS_KEY = '@mizan_conflicts';
const CONFLICTS_MAX = 200;

const OP_TABLE: Record<string, string> = {
  createProduct: 'products', updateProduct: 'products', deleteProduct: 'products',
  createSale: 'sales', updateSale: 'sales', deleteSale: 'sales',
  createPurchase: 'purchases', updatePurchase: 'purchases', deletePurchase: 'purchases',
  createExpense: 'expenses', updateExpense: 'expenses', deleteExpense: 'expenses',
  createEmployee: 'employees', updateEmployee: 'employees', deleteEmployee: 'employees',
  createAttendance: 'attendance', updateAttendance: 'attendance', deleteAttendance: 'attendance',
  createSalaryPayment: 'salary_payments', updateSalaryPayment: 'salary_payments', deleteSalaryPayment: 'salary_payments',
  createLoan: 'employee_loans', updateLoan: 'employee_loans', deleteLoan: 'employee_loans',
  createLeave: 'employee_leaves', updateLeave: 'employee_leaves', deleteLeave: 'employee_leaves',
  createBatch: 'payroll_batches', updateBatch: 'payroll_batches', deleteBatch: 'payroll_batches',
  createParty: 'parties', updateParty: 'parties', deleteParty: 'parties',
  createPartner: 'partners', updatePartner: 'partners', deletePartner: 'partners',
  createPBA: 'partner_bank_accounts', deletePBA: 'partner_bank_accounts',
  createPTX: 'partner_transactions', deletePTX: 'partner_transactions',
  createBank: 'banks', updateBank: 'banks', deleteBank: 'banks',
  createShipping: 'shippings', updateShipping: 'shippings', deleteShipping: 'shippings',
  createStockAdjustment: 'stock_adjustments', deleteStockAdjustment: 'stock_adjustments',
  updateSettings: 'settings',
};

function extractKeys(payload: any): string[] {
  const out = new Set<string>();
  if (typeof payload === 'string') { if (payload) out.add(payload); return Array.from(out); }
  if (payload && typeof payload === 'object') {
    const fields = ['local_id','id','code','_localId','invoice','invoiceNumber','invoice_number','employee_code','partner_code','source_id'];
    for (const f of fields) {
      const v = (payload as any)[f];
      if (v !== undefined && v !== null && v !== '') out.add(String(v));
    }
    const p = (payload as any).p;
    if (p && typeof p === 'object') {
      if (p.local_id) out.add(String(p.local_id));
      if (p.code) out.add(String(p.code));
    }
  }
  return Array.from(out);
}

async function getPendingKeysByTable(): Promise<Record<string, Set<string>>> {
  const map: Record<string, Set<string>> = {};
  try {
    const q = await getQueue();
    for (const item of q || []) {
      const t = OP_TABLE[item?.op];
      if (!t) continue;
      const keys = extractKeys(item?.payload);
      if (!keys.length) continue;
      if (!map[t]) map[t] = new Set();
      for (const k of keys) map[t].add(k);
    }
  } catch {}
  return map;
}

async function recordConflict(table: string, key: string, local: any, sheet: any) {
  try {
    const raw = await AsyncStorage.getItem(CONFLICTS_KEY);
    let arr: any[] = [];
    try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    const dedup = String(table) + '|' + String(key) + '|' + String((sheet as any)?.updated_at || (sheet as any)?.updatedAt || '');
    if (arr.some((x: any) => x && x.dedup === dedup)) return;
    const dev = (await AsyncStorage.getItem('@mizan_device_id')) || '';
    arr.push({
      table: String(table),
      key: String(key),
      local: local || null,
      sheet: sheet || null,
      at: new Date().toISOString(),
      device_id: dev,
      resolved: false,
      dedup: dedup,
    });
    if (arr.length > CONFLICTS_MAX) arr = arr.slice(arr.length - CONFLICTS_MAX);
    await AsyncStorage.setItem(CONFLICTS_KEY, JSON.stringify(arr));
  } catch {}
}

function _conflictLocalKey(table: string): string {
  if (table === 'partner_transactions') return '@mizan_local_ptx_';
  if (table === 'partner_bank_accounts') return '@mizan_local_pba_';
  if (table === 'sales') return '@mizan_local_sales_grouped';
  if (table === 'purchases') return '@mizan_local_purchases_grouped';
  return '@mizan_local_' + table;
}

async function _removeQueueFor(table: string, key: string) {
  try {
    const raw = await AsyncStorage.getItem('@mizan_queue');
    let q: any[] = [];
    try { q = raw ? JSON.parse(raw) : []; } catch { q = []; }
    if (!Array.isArray(q)) q = [];
    const k = String(key);
    const filtered = q.filter((it: any) => {
      const p = it?.payload;
      if (!p) return true;
      const fields = ['local_id','id','code','_localId','invoice','invoiceNumber','invoice_number','employee_code','partner_code','source_id'];
      for (const f of fields) {
        if (p[f] !== undefined && String(p[f]) === k) return false;
      }
      if (p.p && typeof p.p === 'object') {
        if (p.p.local_id && String(p.p.local_id) === k) return false;
        if (p.p.code && String(p.p.code) === k) return false;
      }
      return true;
    });
    await AsyncStorage.setItem('@mizan_queue', JSON.stringify(filtered));
  } catch {}
}

async function _writeLocalRow(table: string, key: string, value: any, mode: 'replace' | 'delete') {
  const localKey = _conflictLocalKey(table);

  if (table === 'partner_transactions') {
    const pc = String(value?.partner_code || '').trim();
    if (!pc) return;
    const realKey = localKey + pc;
    const raw = await AsyncStorage.getItem(realKey);
    let arr: any[] = [];
    try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    const filtered = arr.filter((x: any) => String(x.local_id || x.id || '') !== String(key));
    if (mode === 'replace' && value) filtered.push(value);
    await AsyncStorage.setItem(realKey, JSON.stringify(filtered));
    return;
  }

  if (table === 'partner_bank_accounts') {
    const pc = String(value?.partner_code || '').trim();
    if (!pc) return;
    const realKey = localKey + pc;
    const raw = await AsyncStorage.getItem(realKey);
    let arr: any[] = [];
    try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    const filtered = arr.filter((x: any) => String(x.local_id || x.id || '') !== String(key));
    if (mode === 'replace' && value) filtered.push(value);
    await AsyncStorage.setItem(realKey, JSON.stringify(filtered));
    return;
  }

  if (table === 'settings') {
    if (mode === 'replace' && value) await AsyncStorage.setItem(localKey, JSON.stringify(value));
    return;
  }

  const raw = await AsyncStorage.getItem(localKey);
  let arr: any[] = [];
  try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
  if (!Array.isArray(arr)) arr = [];
  const filtered = arr.filter((x: any) => String(x.local_id || x.id || x.code || x.invoice || x.invoice_number || '') !== String(key));
  if (mode === 'replace' && value) filtered.push(value);
  await AsyncStorage.setItem(localKey, JSON.stringify(filtered));
}

async function _markConflictResolved(index: number) {
  try {
    const raw = await AsyncStorage.getItem(CONFLICTS_KEY);
    let arr: any[] = [];
    try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    if (index >= 0 && index < arr.length) {
      arr[index] = { ...arr[index], resolved: true, resolved_at: new Date().toISOString() };
    }
    await AsyncStorage.setItem(CONFLICTS_KEY, JSON.stringify(arr));
  } catch {}
}

export async function applyConflictSheet(index: number): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(CONFLICTS_KEY);
    let arr: any[] = [];
    try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    const c = arr[index];
    if (!c || !c.table || !c.key || !c.sheet) return false;

    await _writeLocalRow(c.table, c.key, c.sheet, 'replace');
    await _removeQueueFor(c.table, c.key);
    await _markConflictResolved(index);
    return true;
  } catch { return false; }
}

export async function keepLocalConflict(index: number): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(CONFLICTS_KEY);
    let arr: any[] = [];
    try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    const c = arr[index];
    if (!c) return false;
    await _markConflictResolved(index);
    return true;
  } catch { return false; }
}

export async function getConflicts(): Promise<any[]> {
  try {
    const raw = await AsyncStorage.getItem(CONFLICTS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

export async function clearConflicts(): Promise<void> {
  try { await AsyncStorage.setItem(CONFLICTS_KEY, '[]'); } catch {}
}

async function mergeList(localKey: string, sheetRows: any[]) {
  const table = localKey.replace('@mizan_local_', '');

  // __SPECIAL_RETURNS__: برای برگشت‌ها و تعدیلات، فیلدهای مهم را کپی کن
  if (table === 'sales_returns' || table === 'purchase_returns' || table === 'stock_adjustments') {
    const rawLocal = await AsyncStorage.getItem(localKey);
    let localArr: any[] = [];
    try { localArr = rawLocal ? JSON.parse(rawLocal) : []; } catch { localArr = []; }
    if (!Array.isArray(localArr)) localArr = [];
    const localMap = new Map<string, any>();
    for (const r of localArr) {
      const k = String(r.local_id || r.id || r.return_number || r.adjustment_id || '');
      if (k) localMap.set(k, r);
    }
    for (const row of sheetRows || []) {
      const k = String(row.local_id || row.id || row.return_number || row.adjustment_id || '');
      if (!k) continue;
      const existing = localMap.get(k);
      if (!existing) {
        localMap.set(k, row);
      } else {
        localMap.set(k, { ...existing, ...row });
      }
    }
    await AsyncStorage.setItem(localKey, JSON.stringify(Array.from(localMap.values())));
    return { added: 0, updated: 0, removed: 0 };
  }

  if (table === 'parties') {
    const rawLocal = await AsyncStorage.getItem(localKey);
    let localArr: any[] = [];
    try { localArr = rawLocal ? JSON.parse(rawLocal) : []; } catch { localArr = []; }
    if (!Array.isArray(localArr)) localArr = [];
    const phoneMap = new Map<string, any>();
    for (const p of localArr) {
      const ph = String(p.phone || '').replace(/[^0-9]/g, '');
      if (ph) phoneMap.set(ph, p);
    }
    for (const sheetRow of sheetRows || []) {
      const ph = String(sheetRow.phone || '').replace(/[^0-9]/g, '');
      if (!ph) continue;
      const localParty = phoneMap.get(ph);
      if (localParty && localParty.code && String(localParty.code).startsWith('OFF_')) {
        if (sheetRow.code && !String(sheetRow.code).startsWith('OFF_')) {
          localParty.code = sheetRow.code;
          localParty.local_id = sheetRow.local_id || localParty.local_id;
        }
      }
    }
    await AsyncStorage.setItem(localKey, JSON.stringify(localArr));
  }

  if (localKey === '@mizan_local_settings') {
    const rawS = await AsyncStorage.getItem(localKey);
    let existing: any = null;
    try { existing = rawS ? JSON.parse(rawS) : null; } catch { existing = null; }
    if (existing && typeof existing === 'object' && !Array.isArray(existing) && Object.keys(existing).length > 0) {
      return { added: 0, updated: 0, removed: 0 };
    }
    const first = (sheetRows || [])[0];
    if (!first) return { added: 0, updated: 0, removed: 0 };
    await AsyncStorage.setItem(localKey, JSON.stringify(first));
    return { added: 1, updated: 0, removed: 0 };
  }

  const raw = await AsyncStorage.getItem(localKey);
  let localArr: any[] = [];
  try { localArr = raw ? JSON.parse(raw) : []; } catch { localArr = []; }
  if (!Array.isArray(localArr)) localArr = [];

  const localMap = new Map<string, any>();
  for (const r of localArr) {
    const k = keyOfRow(r);
    if (k) localMap.set(k, r);
  }

  const tombstones = await getTombstonesForTable(table);
  const pendingByTable = await getPendingKeysByTable();
  const pending = pendingByTable[table] || new Set<string>();
  let added = 0, updated = 0, removed = 0;

  for (const [k, r] of Array.from(localMap.entries())) {
    const tombAt = tombstones[k] || '';
    if (tombAt) {
      const localUp = (r as any)?.updated_at || (r as any)?.updatedAt || '';
      if (!localUp || tsOf(tombAt) >= tsOf(localUp)) {
        localMap.delete(k);
        removed++;
      }
    }
  }

  for (const row of sheetRows || []) {
    const k = keyOfRow(row);
    if (!k) continue;

    const sheetDel = row.deleted_at || row.deletedAt || '';
    if (sheetDel) {
      const old = tombstones[k] || '';
      if (!old || tsOf(sheetDel) > tsOf(old)) tombstones[k] = sheetDel;
      if (localMap.has(k)) { localMap.delete(k); removed++; }
      continue;
    }

    const tombAt = tombstones[k] || '';
    if (tombAt) {
      const sheetUp = row.updated_at || row.updatedAt || '';
      if (!sheetUp || tsOf(tombAt) >= tsOf(sheetUp)) continue;
    }

    const existing = localMap.get(k);
    if (!existing) {
      localMap.set(k, row);
      added++;
      continue;
    }

    const localUp = existing.updated_at || existing.updatedAt || '';
    const sheetUp = row.updated_at || row.updatedAt || '';
    const sheetIsNewer = sheetUp && (!localUp || tsOf(sheetUp) > tsOf(localUp));

    if (pending.has(k)) {
      if (sheetIsNewer) {
        await recordConflict(table, k, existing, row);
        console.log('[mergeList] conflict kept local for', table, k);
      }
      continue;
    }

    if (sheetIsNewer) {
      localMap.set(k, { ...existing, ...row });
      updated++;
    }
  }

  await saveTombstonesForTable(table, tombstones);
  if (added || updated || removed) {
    await AsyncStorage.setItem(localKey, JSON.stringify(Array.from(localMap.values())));
  }
  return { added, updated, removed };
}

async function mergePartnerPrefixed(prefix: string, rows: any[]) {
  const byPartner: Record<string, any[]> = {};
  for (const r of rows || []) {
    const pc = String(r.partner_code || '').trim();
    if (!pc) continue;
    if (!byPartner[pc]) byPartner[pc] = [];
    byPartner[pc].push(r);
  }
  let added = 0, updated = 0, removed = 0;
  for (const pc of Object.keys(byPartner)) {
    const res = await mergeList(prefix + pc, byPartner[pc]);
    added += res.added; updated += res.updated; removed += res.removed;
  }
  return { added, updated, removed };
}

function invoiceKeyOf(r: any): string {
  return String(r?.local_id || r?.invoice || r?.invoice_number || '');
}

async function getPendingInvoiceKeys(): Promise<Set<string>> {
  const keys = new Set<string>();
  try {
    const q = await getQueue();
    for (const it of q || []) {
      const p = it?.payload;
      if (!p) continue;
      const inv = String(p.invoiceNumber || p.invoice_number || p.invoice || '');
      if (inv) keys.add(inv);
      if (p.local_id) keys.add(String(p.local_id));
    }
  } catch {}
  return keys;
}

function buildGroupedFromSheet(rows: any[]): any[] {
  const map: Record<string, any> = {};
  for (const r of rows || []) {
    const inv = String(r.invoice || '').trim();
    if (!inv) continue;
    const key = String(r.local_id || inv);
    if (!map[key]) {
      map[key] = {
        invoice: inv,
        date: r.date_reg || r.date_factor || r.date || '',
        name: r.name || '',
        phone: r.phone || '',
        customerCode: r.customerCode || r.customer_code || '',
        supplierCode: r.supplierCode || r.supplier_code || '',
        total: 0,
        paid: 0,
        invoiceDiscount: 0,
        manual: r.manual || r.manual_invoice || '',
        bank: r.bank || r.bank_name || '',
        holder: r.holder || r.account_holder || '',
        holderCode: r.holderCode || r.account_holder_code || r.payer_code || '',
        depositDate: r.depositDate || r.deposit_date || '',
        shipping: r.shipping || '',
        note: r.note || r.description || '',
        description: r.description || '',
        local_id: r.local_id || inv,
        updated_at: r.updated_at || '',
        deleted_at: r.deleted_at || '',
        device_id: r.device_id || '',
        items: [],
      };
    }
    // __SMART_FIELDS__: هر فیلد را از هر ردیفی که مقدار دارد بگیر
    if (r.date) map[key].date = r.date;
    if (r.name) map[key].name = r.name;
    if (r.phone) map[key].phone = r.phone;
    if (r.customerCode || r.customer_code) map[key].customerCode = r.customerCode || r.customer_code;
    if (r.supplierCode || r.supplier_code) map[key].supplierCode = r.supplierCode || r.supplier_code;
    if (r.bank || r.bank_name) map[key].bank = r.bank || r.bank_name;
    if (r.holder || r.account_holder) map[key].holder = r.holder || r.account_holder;
    if (r.holderCode || r.account_holder_code || r.payer_code) map[key].holderCode = r.holderCode || r.account_holder_code || r.payer_code;
    if (r.shipping) map[key].shipping = r.shipping;
    if (r.note || r.description) map[key].note = r.note || r.description;
    if (r.manual || r.manual_invoice) map[key].manual = r.manual || r.manual_invoice;
    if (r.depositDate || r.deposit_date) map[key].depositDate = r.depositDate || r.deposit_date;
    if (r.invoiceDiscount || r.invoice_discount) map[key].invoiceDiscount = Number(r.invoiceDiscount ?? r.invoice_discount ?? 0) || 0;
    if (r.paid) map[key].paid = Number(r.paid) || 0;
    if (r.total) map[key].total = Number(r.total) || 0;

    let rowItems = r.items;
    if (typeof rowItems === 'string') {
      try { rowItems = JSON.parse(rowItems); } catch { rowItems = null; }
    }
    if (Array.isArray(rowItems) && rowItems.length) {
      for (const it2 of rowItems) {
        map[key].items.push({
          modelCode: it2.modelCode || it2.model_code || '',
          modelName: it2.modelName || it2.model_name || '',
          quantity: Number(it2.quantity) || 0,
          priceUnit: Number(it2.priceUnit != null ? it2.priceUnit : it2.price_unit) || 0,
          payment: Number(it2.payment) || 0,
          discount: Number(it2.discount ?? it2.discount_base_unit ?? 0) || 0,
          description: it2.description || '',
          shelf: it2.shelf || '',
        });
      }
      continue;
    }
    const it = {
      modelCode: r.model_code || '',
      modelName: r.model_name || '',
      quantity: Number(r.quantity) || 0,
      priceUnit: Number(r.price_unit) || 0,
      payment: Number(r.payment) || 0,
      discount: Number(r.discount ?? r.discount_base_unit ?? 0) || 0,
      description: r.description || '',
      shelf: r.shelf || '',
    };
    if (it.modelCode || it.modelName || it.quantity || it.priceUnit) {
      map[key].items.push(it);
    }
  }
  // __CALC_TOTAL__: محاسبه total و paid از items (اگر خالی بود)
  for (const key of Object.keys(map)) {
    const g = map[key];
    if (!g.total || g.total === 0) {
      g.total = (g.items || []).reduce((sum: number, it: any) => {
        const q = Number(it.quantity) || 0;
        const p = Number(it.priceUnit) || 0;
        const d = Number(it.discount) || 0;
        return sum + Math.max(0, q * p - q * d);
      }, 0) - (Number(g.invoiceDiscount) || 0);
    }
    if (!g.paid || g.paid === 0) {
      g.paid = (g.items || []).reduce((sum: number, it: any) => sum + (Number(it.payment) || 0), 0);
    }
  }
  return Object.values(map);
}

async function mergeGroupedInvoices(localKey: string, rows: any[]) {
  // __FILTER_TOMBSTONES__: حذف فاکتورهای تومبستون‌شده قبل از ادغام
  try {
    const _rawT = await AsyncStorage.getItem('@mizan_tombstones');
    let _tombArr: any[] = [];
    try { _tombArr = _rawT ? JSON.parse(_rawT) : []; } catch { _tombArr = []; }
    const _tombKeys = new Set<string>();
    for (const _t of _tombArr) {
      if (_t && String(_t.table || '') === 'sales') {
        const k = String(_t.key || '').trim();
        if (k) _tombKeys.add(k);
      }
    }
    if (_tombKeys.size > 0) {
      rows = (rows || []).filter((r: any) => {
        const inv = String(r?.invoice || r?.invoice_number || r?.local_id || '').trim();
        return !_tombKeys.has(inv);
      });
    }
  } catch {}

  const table = localKey.includes('purchases') ? 'purchases' : 'sales';
  const sheetGroups = buildGroupedFromSheet(rows);
  const raw = await AsyncStorage.getItem(localKey);
  let localArr: any[] = [];
  try { localArr = raw ? JSON.parse(raw) : []; } catch { localArr = []; }
  if (!Array.isArray(localArr)) localArr = [];

  const pendingInvoices = await getPendingInvoiceKeys();
  const localMap = new Map<string, any>();
  for (const r of localArr) {
    const k = invoiceKeyOf(r);
    if (k) localMap.set(k, r);
  }

  const tombstones = await getTombstonesForTable(table);
  let added = 0, updated = 0, removed = 0;

  for (const [k, r] of Array.from(localMap.entries())) {
    const tombAt = tombstones[k] || '';
    if (tombAt) {
      const localUp = (r as any)?.updated_at || (r as any)?.updatedAt || '';
      if (!localUp || tsOf(tombAt) >= tsOf(localUp)) {
        localMap.delete(k);
        removed++;
      }
    }
  }

  for (const g of sheetGroups) {
    const k = invoiceKeyOf(g);
    if (!k) continue;
    const isPending = pendingInvoices.has(String(g.invoice || '')) || pendingInvoices.has(k);

    const sheetDel = g.deleted_at || '';
    if (sheetDel) {
      const old = tombstones[k] || '';
      if (!old || tsOf(sheetDel) > tsOf(old)) tombstones[k] = sheetDel;
      if (!isPending && localMap.has(k)) { localMap.delete(k); removed++; }
      continue;
    }

    const tombAt = tombstones[k] || '';
    if (tombAt) {
      const sheetUp = g.updated_at || g.updatedAt || '';
      if (!sheetUp || tsOf(tombAt) >= tsOf(sheetUp)) continue;
    }

    const existing = localMap.get(k);
    if (!existing) {
      localMap.set(k, g);
      added++;
      continue;
    }

    const localUp = tsOf(existing.updated_at || existing.updatedAt);
    const sheetUp = tsOf(g.updated_at || g.updatedAt);
    const sheetIsNewer = sheetUp > localUp;

    if (isPending) {
      if (sheetIsNewer) {
        await recordConflict(table, k, existing, g);
        console.log('[mergeGroupedInvoices] conflict kept local for', table, k);
      }
      continue;
    }

    if (sheetIsNewer) {
      // __SMART_MERGE__: فیلدهای خالی g را نادیده بگیر (مشکل فیلدهای خالی)
      const merged = { ...existing };
      for (const key of Object.keys(g)) {
        const val = (g as any)[key];
        if (val !== null && val !== undefined && val !== '') {
          (merged as any)[key] = val;
        }
      }
      // __FIX_ITEMS__: اگر g.items خالی بود، items قبلی را نگه دار
      if (!Array.isArray((g as any).items) || (g as any).items.length === 0) {
        (merged as any).items = (existing as any).items || [];
      }
      localMap.set(k, merged);
      updated++;
    }
  }

  await saveTombstonesForTable(table, tombstones);
  if (added || updated || removed) {
    await AsyncStorage.setItem(localKey, JSON.stringify(Array.from(localMap.values())));
  }
  return { added, updated, removed };


  // PHASE_A_RAW_CLEANUP — پاک‌سازی رکوردهای حذف‌شده از حافظه محلی خام
  try {
    const _rawKey = table === 'purchases' ? '@mizan_local_purchases' : '@mizan_local_sales';
    const _rawData = await AsyncStorage.getItem(_rawKey);
    let _rawArr: any[] = [];
    try { _rawArr = _rawData ? JSON.parse(_rawData) : []; } catch { _rawArr = []; }
    if (Array.isArray(_rawArr) && _rawArr.length) {
      const _tombKeys = Object.keys(tombstones);
      if (_tombKeys.length) {
        const _tombSet = new Set(_tombKeys);
        const _cleaned = _rawArr.filter((x: any) => {
          const inv = String(x.invoice_number || '').trim();
          return !inv || !_tombSet.has(inv);
        });
        if (_cleaned.length !== _rawArr.length) {
          await AsyncStorage.setItem(_rawKey, JSON.stringify(_cleaned));
        }
      }
    }
  } catch {}
}

async function mergeTombstones(rows: any[]) {
  const raw = await AsyncStorage.getItem('@mizan_tombstones');
  let local: any[] = [];
  try { local = raw ? JSON.parse(raw) : []; } catch { local = []; }
  if (!Array.isArray(local)) local = [];

  const map: Record<string, any> = {};
  for (const t of local) {
    if (t && t.table && t.key) map[String(t.table) + '|' + String(t.key)] = t;
  }

  let added = 0, updated = 0;

  for (const r of rows || []) {
    if (!r || !r.table || !r.key) continue;
    const k = String(r.table) + '|' + String(r.key);
    const old = map[k];
    const oldTs = old ? Date.parse(String(old.deleted_at || '')) : 0;
    const newTs = Date.parse(String(r.deleted_at || ''));

    // خواندن device_label و snapshot از ردیف شیت _deleted
    const _devLabel = String(r.device_label || (old && old.device_label) || '');
    let _parsedSnap: any = null;
    try {
      const _rawSnap = r.snapshot || (old && old.snapshot);
      if (_rawSnap) {
        if (typeof _rawSnap === 'string') {
          try { _parsedSnap = JSON.parse(_rawSnap); } catch { _parsedSnap = null; }
        } else if (typeof _rawSnap === 'object') {
          _parsedSnap = _rawSnap;
        }
      }
    } catch {}

    const _oldHasSnap = !!(old && old.snapshot);
    const _newHasSnap = !!_parsedSnap;
    const _oldHasLabel = !!(old && old.device_label);
    const _newHasLabel = !!_devLabel;

    const _shouldUpdate =
      !old ||
      (newTs && newTs > oldTs) ||
      (!_oldHasSnap && _newHasSnap) ||
      (!_oldHasLabel && _newHasLabel);

    if (_shouldUpdate) {
      let _m = r.meta || (old && old.meta);
      if (typeof _m === 'string') {
        try { _m = JSON.parse(_m); } catch { _m = undefined; }
      }

      const _entry: any = {
        table: String(r.table),
        key: String(r.key),
        deleted_at: r.deleted_at || (old && old.deleted_at) || new Date().toISOString(),
        device_id: r.device_id || (old && old.device_id) || '',
        device_label: _devLabel || '',
      };

      if (_m) _entry.meta = _m;
      if (_parsedSnap) _entry.snapshot = _parsedSnap;

      map[k] = _entry;
      if (old) updated++; else added++;
    }
  }

  await AsyncStorage.setItem('@mizan_tombstones', JSON.stringify(Object.values(map)));
  return { added, updated, removed: 0 };
}

async function mergeAuditEvents(rows: any[]) {
  const raw = await AsyncStorage.getItem('@mizan_audit_events');
  let local: any[] = [];
  try { local = raw ? JSON.parse(raw) : []; } catch { local = []; }
  if (!Array.isArray(local)) local = [];

  const map = new Map<string, any>();
  for (const ev of local) {
    const id = String(ev?.id || '');
    if (!id) continue;
    map.set(id, ev);
  }

  let added = 0, updated = 0;

  for (const r of rows || []) {
    if (!r || !r.id) continue;
    const id = String(r.id);
    const existing = map.get(id);
    if (!existing) { map.set(id, r); added++; continue; }
    const oldAt = String(existing.at || '');
    const newAt = String(r.at || '');
    if (newAt && (!oldAt || newAt > oldAt)) {
      map.set(id, { ...existing, ...r });
      updated++;
    }
  }

  const merged = Array.from(map.values()).sort((a: any, b: any) => String(a.at || '').localeCompare(String(b.at || '')));
  const trimmed = merged.length > 500 ? merged.slice(merged.length - 500) : merged;
  await AsyncStorage.setItem('@mizan_audit_events', JSON.stringify(trimmed));
  return { added, updated, removed: 0 };
}

export async function pullPrivateTables(onProgress?: (done: number, total: number, tab: string) => void) {
  const token = await getToken();
  if (!token) throw new Error('لطفاً وارد شوید');
  const res = await fetch(FN_BASE + '/google-sheets-pull', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tables: PULL_TABLES }),
  });
  const data: any = await res.json();
  if (!res.ok || !data?.tables) throw new Error(data?.error || 'خطا در دریافت');

  let added = 0, updated = 0, removed = 0;
  let done = 0;
  const total = PULL_TABLES.length;

  for (const tab of PULL_TABLES) {
    const rows = data.tables[tab] || [];
    let r = { added: 0, updated: 0, removed: 0 };
    if (tab === '_deleted') r = await mergeTombstones(rows);
    else if (tab === '_audit') r = await mergeAuditEvents(rows);
    else if (tab === 'sales') r = await mergeGroupedInvoices('@mizan_local_sales_grouped', rows);
    else if (tab === 'purchases') r = await mergeGroupedInvoices('@mizan_local_purchases_grouped', rows);
    else if (tab === 'partner_transactions') r = await mergePartnerPrefixed('@mizan_local_ptx_', rows);
    else if (tab === 'partner_bank_accounts') r = await mergePartnerPrefixed('@mizan_local_pba_', rows);
    else if (PULL_LOCAL_KEYS[tab]) r = await mergeList(PULL_LOCAL_KEYS[tab], rows);
    added += r.added; updated += r.updated; removed += r.removed;
    done++;
    if (onProgress) onProgress(done, total, tab);
  }

  return { ok: true, added, updated, removed, totalTables: total };
}
