import { getProducts as mzGetProducts , getPartners } from './lib.offline';
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Modal, TextInput, Image, KeyboardAvoidingView, Platform } from 'react-native';
import { getProducts } from './lib.offline';
import { getParties, getBanks, getShippings } from './lib.offline';
import { rubikaSendMessage, buildChannelPostText, rubikaSendPhoto, resetBotOffset, rubikaRemoveWebhook, forceFixBot, getBotLastError } from './lib.assistant.rubika';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from './lib.storage';
import {
  getBotConfig, getWatcherConfig, getWatcherSources, getAdsConfig,
  getOrders, getRateSnapshots, getRateSummary, getAdsQueue, getAdsHistory,
  getAssistantInvoices, updateAssistantInvoice, approveAssistantInvoice, deleteAssistantInvoice, transferAssistantInvoice, issueAssistantInvoice,
} from './lib.assistant';
import DateField from './lib.datefield';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { toStorageDateFull } from './lib.offline';


// --- Autocomplete سبک برای انتخاب مدل (مستقل، بدون وابستگی به App.tsx) ---
const InlineAutocomplete = ({ value, onChange, onSelect, options, placeholder, width }: any) => {
  const [open, setOpen] = React.useState(false);
  const q = String(value || '').trim().toLowerCase();
  const list = React.useMemo(() => {
    const arr = Array.isArray(options) ? options.filter(Boolean).map((x: any) => String(x)) : [];
    const f = q ? arr.filter((o: string) => o.toLowerCase().includes(q)) : arr;
    console.log('[AUTOCOMPLETE] لیست فیلتر شده:', f.length, 'از', arr.length);
    return f; // حذف محدودیت 50 تایی
  }, [options, q]);

/* OPEN_EDIT_REMOVED */
  return (
    <View style={{ width: width || 180, position: 'relative', zIndex: 50 }}>
      <View style={{ flexDirection: 'row-reverse', alignItems: 'center' }}>
        <TextInput
          style={{ flex: 1, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 4, padding: 4, fontSize: 11, textAlign: 'right', backgroundColor: '#fff' }}
          value={String(value || '')}
          onChangeText={(v: string) => { onChange(v); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 250)}
          placeholder={placeholder || 'نام مدل...'}
          placeholderTextColor="#94a3b8"
        />
        <TouchableOpacity onPress={() => setOpen(!open)} style={{ paddingHorizontal: 4, paddingVertical: 6 }}>
          <Text style={{ fontSize: 10, color: '#64748b' }}>▾</Text>
        </TouchableOpacity>
      </View>
      {open && list.length > 0 && (
        <View style={{ position: 'absolute', top: 32, right: 0, width: 230, backgroundColor: '#fff', borderWidth: 1, borderColor: '#7c3aed', borderRadius: 4, maxHeight: 190, zIndex: 9999, elevation: 9999 }}>
          <ScrollView nestedScrollEnabled={true} keyboardShouldPersistTaps="handled">
            {list.map((opt: string, idx: number) => (
              <TouchableOpacity
                key={idx}
                onPress={() => { onSelect(opt); setOpen(false); }}
                style={{ paddingVertical: 7, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', backgroundColor: idx % 2 === 0 ? '#fff' : '#f8fafc' }}
              >
                <Text style={{ fontSize: 11, color: '#1e293b', textAlign: 'right' }}>{opt}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
};


const AUDIT_KEY = '@mizan_audit_events';

// [BOT_LOG] درگاه لاگ برای نمایش روی صفحه
const BOT_LOG = [];
if (typeof globalThis !== 'undefined') {
  const orig = console.log;
  console.log = function() {
    try {
      const parts = [];
      for (let i = 0; i < arguments.length; i++) parts.push(typeof arguments[i] === 'string' ? arguments[i] : JSON.stringify(arguments[i]));
      const line = new Date().toLocaleTimeString('en-US') + ' │ ' + parts.join(' ');
      if (line.indexOf('[BOT_') >= 0 || line.indexOf('[SALES_V2') >= 0 || line.indexOf('[HANDLE_ERR') >= 0 || line.indexOf('[TICK_ERR') >= 0 || line.indexOf('[API_') >= 0) {
        BOT_LOG.unshift(line);
        if (BOT_LOG.length > 40) BOT_LOG.length = 40;
      }
    } catch {}
    return orig.apply(console, arguments);
  };
}

export default function AssistantHome({ showToast, InvoiceHost }: any) {
  const [__netOnline, setNetOnline] = React.useState(true);
  React.useEffect(() => {
    const t = setInterval(() => {
      try {
        const st = (globalThis as any).__mizanNetState;
        if (st) setNetOnline(!!st.online);
      } catch {}
    }, 2000);
    return () => clearInterval(t);
  }, []);

  // Outbox retry — پیام‌هایی که در زمان قطعی ارسال نشدند
  React.useEffect(() => {
    const t = setInterval(async () => {
      try {
        const __obRaw = await AsyncStorage.getItem('@mizan_outbox_rubika');
        const __ob = __obRaw ? JSON.parse(__obRaw) : [];
        if (!Array.isArray(__ob) || __ob.length === 0) return;
        const st = (globalThis as any).__mizanNetState;
        if (st && !st.online) return;
        const { getBotConfig } = await import('./lib.assistant');
        const cfg = await getBotConfig();
        const token = String(cfg?.rubika_token || '').trim();
        if (!token) return;
        const { rubikaSendMessage } = await import('./lib.assistant.rubika');
        const remaining: any[] = [];
        for (const item of __ob) {
          try {
            const r = await rubikaSendMessage(token, item.chatId, item.text);
            if (r && r.ok) {
              const chatKey = '@mizan_chat_rubika_' + item.customerCode;
              try {
                const chatRaw = await AsyncStorage.getItem(chatKey);
                const chatList = chatRaw ? JSON.parse(chatRaw) : [];
                chatList.push({ from: 'admin', text: item.text, msgId: r.message_id || '', ts: Date.now(), ...(item.replyTarget ? { replyTo: item.replyTarget } : {}) });
                await AsyncStorage.setItem(chatKey, JSON.stringify(chatList));
              } catch {}
            } else {
              remaining.push(item);
            }
          } catch { remaining.push(item); }
        }
        if (remaining.length !== __ob.length) {
          await AsyncStorage.setItem('@mizan_outbox_rubika', JSON.stringify(remaining));
        }
      } catch {}
    }, 5000);
    return () => clearInterval(t);
  }, []);


  // [SALES_UNIFIED] راه‌اندازی هم‌زمان و مستقیم ربات فروش برای پیام‌رسان‌های فعال
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { getBotConfig } = await import('./lib.assistant');
        const cfg: any = await getBotConfig();
        if (!alive) return;
        const hasRubika = !!(cfg?.rubika_enabled && String(cfg?.rubika_token || '').trim());
        const hasTelegram = !!(cfg?.telegram_enabled && String(cfg?.telegram_token || '').trim());
        if (!hasRubika && !hasTelegram) {
          console.log('[SALES_UNIFIED] no active platform token');
          return;
        }
        // [REMOVED] startUnifiedSalesBots() — کد قدیمی حذف شد
console.log('[SALES_UNIFIED] started', { hasRubika, hasTelegram });
      } catch (e: any) {
        console.log('[SALES_UNIFIED_INIT_ERR]', e?.message || e);
      }
    })();

  

    return () => {
      alive = false;
      // [REMOVED] stopUnifiedSalesBots() — کد قدیمی حذف شد
};
  }, []);

  const [loading, setLoading] = useState(true);
  const [botLogTick, setBotLogTick] = useState(0);
  const [section, setSection] = useState('dashboard');
  const [messenger, setMessenger] = useState<'rubika' | 'telegram' | 'whatsapp'>('rubika');

  const [bot, setBot] = useState<any>({});
  const [watcher, setWatcher] = useState<any>({});
  const [sources, setSources] = useState<any[]>([]);
  const [ads, setAds] = useState<any>({});
  const [orders, setOrders] = useState<any[]>([]);
  const [assistantInvoices, setAssistantInvoices] = useState<any[]>([]);
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersStatus, setOrdersStatus] = useState('all');
  const [ordersSearch, setOrdersSearch] = useState('');
  const [editInv, setEditInv] = useState<any>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editShipping, setEditShipping] = useState('');
  const [editItems, setEditItems] = useState<any[]>([]);
  const [editSaving, setEditSaving] = useState(false);

  const openEditModal = (inv: any) => {
    console.log('[OPEN_EDIT] Raw items from DB:', inv.items);
    setEditInv({ ...inv, invoiceDiscount: Number(inv.invoiceDiscount || inv.invoice_discount || 0) });
    setEditName(String(inv.customer_name || inv.name || ''));
    setEditPhone(String(inv.phone || ''));
    setEditAddress(String(inv.customer_address || inv.address || ''));
    setEditShipping(String(inv.customer_shipping || inv.shipping || ''));

    const mappedItems = (Array.isArray(inv.items) ? inv.items : []).map((r: any) => ({
      rowId: r.id || r.rowId || null,
      modelCode: r.code || r.modelCode || '',      // ✅ نگاشت حیاتی
      modelName: r.name || r.modelName || '',      // ✅ نگاشت حیاتی
      quantity: r.qty || r.quantity || 0,
      priceUnit: r.priceUnit || 0,
      discount: r.discount || 0,
      payment: r.payment || 0,
      description: r.description || '',
      depositDate: r.depositDate || r.deposit_date || '',
      bankName: r.bankName || r.bank_name || '',
      accountHolder: r.accountHolder || r.account_holder || '',
      accountNumber: r.accountNumber || r.account_number || r.accountHolderCode || r.account_holder_code || '',
      shipping: r.shipping || r.customer_shipping || '',
      base_unit: r.base_unit || 'عدد',
      pack_unit: r.pack_unit || 'بسته',
      pack_size: Number(r.pack_size) || 0,
      entered_unit: 'base',
      entered_qty: r.qty || r.quantity || 0,
      _deleted: false,
      _new: false
    }));
    console.log('[OPEN_EDIT] Mapped items to State:', mappedItems[0]);
    setEditItems(mappedItems);
  };

  ;
  const [mzProds, setMzProds] = React.useState<any[]>([]);

  const [partiesList, setPartiesList] = React.useState<any[]>([]);
  const [banksList, setBanksList] = React.useState<any[]>([]);
  const [shippingsList, setShippingsList] = React.useState<any[]>([]);
  const [partnersList, setPartnersList] = React.useState<any[]>([]);

  React.useEffect(() => {
    (async () => {
      try {
        const p = await getParties(); setPartiesList(Array.isArray(p) ? p : []);
        const b = await getBanks(); setBanksList(Array.isArray(b) ? b : []);
        const s = await getShippings(); setShippingsList(Array.isArray(s) ? s : []);
        const partners = await getPartners(); 
        console.log('[PARTNERS] تعداد شرکا:', Array.isArray(partners) ? partners.length : 0);
        setPartnersList(Array.isArray(partners) ? partners : []);
        console.log('[RESOURCES LOADED] parties:', partiesList.length, 'banks:', banksList.length, 'shippings:', shippingsList.length);
      } catch (e) { console.error('[RESOURCES ERR]', e); }
    })();
  }, []);
  React.useEffect(() => {
    (async () => { 
      try { 
        const p = await mzGetProducts(); 
        const arr = Array.isArray(p) ? p : [];
        console.log('[AUTOCOMPLETE] تعداد محصولات خوانده‌شده:', arr.length);
        if (arr.length > 0) console.log('[AUTOCOMPLETE] نمونه:', arr.slice(0, 3));
        setMzProds(arr); 
      } catch (e) { 
        console.error('[AUTOCOMPLETE] خطا در خواندن محصولات:', e);
      } 
    })();
  }, []);

  // --- توابع ویرایش (Scope ایمن: بعد از Stateها) ---
  const parseNum = (v: string) => Number(String(v).replace(/[^0-9.-]/g, '')) || 0;
  const fmt = (n: number) => Number(n || 0).toLocaleString('en-US');

  const delEditRow = (i: number) => { 
    const n = [...editItems]; 
    n[i]._deleted = !n[i]._deleted; 
    setEditItems(n); 
  };

  const addEditRow = () => { 
    setEditItems([...editItems, { 
      rowId: null, modelCode: '', modelName: '', quantity: 0, priceUnit: 0, payment: 0, 
      discount: 0, description: '', depositDate: new Date().toISOString().split('T')[0], 
      bankName: '', accountHolder: '', accountHolderCode: '', shipping: '', 
      base_unit: 'عدد', pack_unit: 'بسته', pack_size: 0, entered_unit: 'base', entered_qty: 0, 
      _deleted: false, _new: true 
    }]); 
  };

  const updEditRow = (i: number, f: string, v: any) => {
    setEditItems((prev: any[]) => {
      const n = Array.isArray(prev) ? [...prev] : [];
      if (n[i]) {
        (n[i] as any)[f] = v;
      }
      return n;
    });
  }
  const setModel = (i: number, v: string) => {
    console.log('[SET_MODEL] انتخاب شد:', v, '| تعداد محصولات:', mzProds.length);
    const p = (mzProds || []).find((x: any) => String(x.name || '').trim() === String(v).trim());
    console.log('[SET_MODEL] محصول پیدا شد:', p ? p.name : 'NULL');
    
    setEditItems((prev: any[]) => {
      const n = Array.isArray(prev) ? [...prev] : [];
      const row: any = { ...(n[i] || {}) };
      row.modelName = v;
      if (p) {
        row.modelCode = p.code || '';
        row.priceUnit = Number(p.price) || 0;
        row.base_unit = p.base_unit || 'عدد';
        row.pack_unit = p.pack_unit || 'بسته';
        row.pack_size = Number(p.pack_size) || 0;
        row.entered_unit = 'base';
        console.log('[SET_MODEL] فیلدها پر شدند:', { code: row.modelCode, price: row.priceUnit });
      } else {
        console.warn('[SET_MODEL] محصول پیدا نشد!');
      }
      n[i] = row;
      return n;
    });
  };
;

  const __editRowsLive = editItems.filter((r: any) => !r._deleted);
  const editItemsTotal = __editRowsLive.reduce((a: number, r: any) => 
    a + Math.max(0, (Number(r.quantity) || 0) * (Number(r.priceUnit) || 0) - (Number(r.quantity) || 0) * (Number(r.discount) || 0)), 0);
  const editDiscount = Math.max(0, Number(editInv?.invoiceDiscount) || 0);
  const editPayable = Math.max(0, editItemsTotal - editDiscount);
  const editPaid = __editRowsLive.reduce((a: number, r: any) => a + (Number(r.payment) || 0), 0);
  const editBalance = editPayable - editPaid;

  const saveAssistantEdit = async () => {
    if (!editInv) return;
    setEditSaving(true);
    try {
      const validRows = editItems.filter((r: any) => !r._deleted);
      const rowTotal = validRows.reduce((a: number, r: any) => {
        const line = (Number(r.quantity) || 0) * (Number(r.priceUnit) || 0);
        const disc = (Number(r.quantity) || 0) * (Number(r.discount) || 0);
        return a + Math.max(0, line - disc);
      }, 0);
      const finalTotal = Math.max(0, rowTotal - editDiscount);
      const finalPaid = validRows.reduce((a: number, r: any) => a + (Number(r.payment) || 0), 0);
      
      await updateAssistantInvoice(editInv.id, {
        customer_name: editName.trim(),
        phone: editPhone.trim(),
        customer_address: editAddress.trim(),
        customer_shipping: editShipping.trim(),
        invoiceDiscount: editDiscount,
        items: validRows.map((r: any) => ({
          code: r.modelCode,
          name: r.modelName,
          qty: Number(r.quantity) || 0,
          priceUnit: Number(r.priceUnit) || 0,
          discount: Number(r.discount) || 0,
          payment: Number(r.payment) || 0,
          description: r.description,
          depositDate: r.depositDate,
          bankName: r.bankName,
          accountHolder: r.accountHolder,
          accountNumber: r.accountNumber || r.accountHolderCode || '',
          shipping: r.shipping
        })),
        total: finalTotal,
        paid: finalPaid,
        invoiceDiscount: editDiscount,
      });
      
      setAssistantInvoices(await getAssistantInvoices());
      showToast?.('✅ سفارش با موفقیت ویرایش شد');
      closeEditModal();
    } catch (e: any) {
      showToast?.(e?.message || 'خطا در ذخیره ویرایش', true);
    } finally {
      setEditSaving(false);
    }
  };
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [rateSummary, setRateSummary] = useState<any>({});
  const [adsQueue, setAdsQueue] = useState<any[]>([]);
  const [adsHistory, setAdsHistory] = useState<any[]>([]);
  const [auditCount, setAuditCount] = useState(0);
  
  
  const [showProductModal, setShowProductModal] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [productResults, setProductResults] = useState<any[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [productQty, setProductQty] = useState('');
  const [productColor, setProductColor] = useState('');
  const [productMaterial, setProductMaterial] = useState('');
  const [productSize, setProductSize] = useState('');
  const [productNote, setProductNote] = useState('');
  const [productImageUris, setProductImageUris] = useState<string[]>([]);
  const [productSending, setProductSending] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [b, w, s, a, o, r, rs, q, h] = await Promise.all([
          getBotConfig(), getWatcherConfig(), getWatcherSources(), getAdsConfig(),
          getAssistantInvoices(), getRateSnapshots(), getRateSummary(), getAdsQueue(), getAdsHistory(),
        ]);
        setBot(b || {});
        setWatcher(w || {});
        setSources(Array.isArray(s) ? s : []);
        setAds(a || {});
        setAssistantInvoices(Array.isArray(o) ? o : []);
        setSnapshots(Array.isArray(r) ? r : []);
        setRateSummary(rs || {});
        setAdsQueue(Array.isArray(q) ? q : []);
        setAdsHistory(Array.isArray(h) ? h : []);
        const au = await AsyncStorage.getItem(AUDIT_KEY);
        if (au) { const arr = JSON.parse(au); setAuditCount(Array.isArray(arr) ? arr.length : 0); }
      } catch {}
      setLoading(false);
    })();
  }, []);

  const addTestInvoice = async () => {
    try {
      const inv = await issueAssistantInvoice({
        platform: 'test',
        invoice_number: '',
        customer_name: 'مشتری آزمایشی',
        phone: '0700000000',
        address: 'آدرس آزمایشی',
        shipping: 'باربری آزمایشی',
        items: [
          { code: 'TEST-001', name: 'کالای آزمایشی', color: 'مشکی', qty_pairs: 1, qty_cartons: 1, price_unit: 1000, shelf: 'A1' },
        ],
        total: 1000,
        paid: 0,
      });
      setAssistantInvoices(await getAssistantInvoices());
      showToast?.('🧪 فاکتور آزمایشی ثبت شد — ' + (inv?.id || ''));
    } catch (e: any) {
      showToast?.(e?.message || 'خطا در ثبت آزمایشی', true);
    }
  };

  const PRODUCT_POST_QUEUE = '@mizan_product_post_queue';

  const enqueueProductPost = async (payload: any) => {
    try {
      const raw = await AsyncStorage.getItem(PRODUCT_POST_QUEUE);
      let arr: any[] = [];
      try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
      if (!Array.isArray(arr)) arr = [];
      arr.push({ id: 'pp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), payload, at: new Date().toISOString() });
      await AsyncStorage.setItem(PRODUCT_POST_QUEUE, JSON.stringify(arr));
    } catch {}
  };

  const flushProductPostQueue = async () => {
    try {
      if (!bot.rubika_token || !bot.rubika_channel_id) return 0;
      const raw = await AsyncStorage.getItem(PRODUCT_POST_QUEUE);
      let arr: any[] = [];
      try { arr = raw ? JSON.parse(raw) : []; } catch { arr = []; }
      if (!Array.isArray(arr) || !arr.length) return 0;
      const remaining: any[] = [];
      let sent = 0;
      for (const item of arr) {
        let ok = false;
        const imgs = item.imageUris || item.payload?.imageUris || [];
        if (imgs.length > 0) {
          ok = true;
          for (let i = 0; i < imgs.length; i++) {
            const r = await rubikaSendPhoto(bot.rubika_token, bot.rubika_channel_id, imgs[i], i === 0 ? item.payload.caption : '');
            if (!r.ok) { ok = false; break; }
          }
        } else {
          const r = await rubikaSendMessage(bot.rubika_token, bot.rubika_channel_id, item.payload.caption);
          ok = !!r.ok;
        }
        if (ok) sent++; else remaining.push(item);
      }
      await AsyncStorage.setItem(PRODUCT_POST_QUEUE, JSON.stringify(remaining));
      return sent;
    } catch { return 0; }
  };;

  /* OPEN_EDIT_REMOVED */

  const closeEditModal = () => {
    setEditInv(null);
    setEditSaving(false);
  };

  const saveEditModal = async () => {
    if (!editInv) return;
    setEditSaving(true);
    try {
      const total = editItems.reduce((s: number, it: any) => s + Number(it.total || (Number(it.priceUnit || 0) * Number(it.qty || 0))), 0);
      await updateAssistantInvoice(editInv.id, {
        customer_name: editName.trim(),
        phone: editPhone.trim(),
        customer_address: editAddress.trim(),
        customer_shipping: editShipping.trim(),
        items: editItems,
        total,
      });
      setAssistantInvoices(await getAssistantInvoices());
      showToast?.('✅ سفارش ویرایش شد');
      closeEditModal();
    } catch (e: any) {
      showToast?.(e?.message || 'خطا در ویرایش', true);
    } finally {
      setEditSaving(false);
    }
  };

  const openProductModal = () => {
    setProductSearch('');
    setProductResults([]);
    setSelectedProduct(null);
    setProductQty('');
    setProductColor('');
    setProductMaterial('');
    setProductSize('');
    setProductNote('');
    setProductImageUris([]);
    setShowProductModal(true);
  };

  const pickProductImage = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { showToast?.('اجازه دسترسی به گالری داده نشد', true); return; }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.7,
        allowsMultipleSelection: true,
        selectionLimit: 5,
      });
      if (!res.canceled && res.assets && res.assets.length) {
        setProductImageUris(res.assets.map((a: any) => a.uri));
      }
    } catch (e: any) {
      showToast?.(e?.message || 'خطا در انتخاب عکس', true);
    }
  };

  const searchProductList = async (q: string) => {
    setProductSearch(q);
    if (!q || q.trim().length < 1) { setProductResults([]); return; }
    try {
      const list = await getProducts();
      const key = q.trim().toLowerCase();
      const filtered = (Array.isArray(list) ? list : []).filter((p: any) =>
        String(p.name || '').toLowerCase().includes(key) ||
        String(p.code || '').toLowerCase().includes(key)
      ).slice(0, 8);
      setProductResults(filtered);
    } catch {
      setProductResults([]);
    }
  };

  const selectProductItem = (p: any) => {
    setSelectedProduct(p);
    setProductResults([]);
    setProductSearch(p.name || p.code || '');
  };

  const sendProductPost = async () => {
    if (!selectedProduct) { showToast?.('اول یک محصول انتخاب کن', true); return; }
    setProductSending(true);
    try {
      const payload = {
        ...selectedProduct,
        name: selectedProduct.name,
        qty: productQty,
        color: productColor || selectedProduct.color || '',
        material: productMaterial,
        size: productSize,
        note: productNote,
        imageUris: productImageUris,
      };
      const caption = buildChannelPostText(payload, 'TamaddonBOT');

      if (bot.rubika_token && bot.rubika_channel_id) {
        let allOk = true;
        let errMsg = '';
        if (productImageUris.length > 0) {
          for (let i = 0; i < productImageUris.length; i++) {
            const r = await rubikaSendPhoto(bot.rubika_token, bot.rubika_channel_id, productImageUris[i], i === 0 ? caption : '');
            if (!r.ok) { allOk = false; errMsg = r.error || 'خطای ارسال عکس'; break; }
          }
        } else {
          const r = await rubikaSendMessage(bot.rubika_token, bot.rubika_channel_id, caption);
          if (!r.ok) { allOk = false; errMsg = r.error || 'خطای ارسال متن'; }
        }
        if (allOk) {
          showToast?.('✅ پست محصول به کانال ارسال شد');
          setShowProductModal(false);
          return;
        } else {
          // نمایش خطای دقیق به جای رفتن به صف
          showToast?.('❌ خطا: ' + errMsg, true);
          setProductSending(false);
          return; 
        }
      }

      await enqueueProductPost({ caption, product: payload, imageUris: productImageUris, createdAt: new Date().toISOString() });
      showToast?.('📥 پست در صف ذخیره شد و به‌محض آنلاین شدن ارسال می‌شود');
      setShowProductModal(false);
    } catch (e: any) {
      showToast?.(e?.message || 'خطای غیرمنتظره', true);
    } finally {
      setProductSending(false);
    }
  };;;;

  useEffect(() => {
    flushProductPostQueue();
    const t = setInterval(() => { flushProductPostQueue(); }, 30000);
    return () => clearInterval(t);
  }, [bot.rubika_token, bot.rubika_channel_id]);

  if (loading) return <ActivityIndicator color="#0ea5e9" style={{ marginTop: 20 }} />;

  const checkMessages = async () => {
    showToast?.('⏳ در حال بررسی پیام‌های جدید چت خصوصی...');
    if (r.ok) {
      showToast?.('✅ ' + r.processed + ' پیام پردازش شد');
    } else {
      showToast?.('❌ ' + (r.error || 'خطا در دریافت'), true);
    }
  };


  const cardStyle = { padding: 14, backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', marginBottom: 12 };
  const titleStyle = { fontSize: 14, fontWeight: 'bold', textAlign: 'right', marginBottom: 6 };
  const rowStyle = { flexDirection: 'row-reverse', justifyContent: 'space-between', marginBottom: 4 };
  const labelStyle = { fontSize: 11, color: '#64748b', textAlign: 'right' };
  const valueStyle = { fontSize: 11, fontWeight: 'bold', textAlign: 'left', color: '#0f2438' };
  const btnStyle = { marginTop: 10, padding: 8, borderRadius: 6, alignItems: 'center' };
  const tabBtn = (active) => ({ flex: 1, paddingVertical: 8, borderRadius: 8, backgroundColor: active ? '#7c3aed' : '#1e293b', alignItems: 'center' });

  const online = (v) => v ? '✅ فعال' : '❌ غیرفعال';
  const money = (n) => (Number(n) || 0).toLocaleString('en-US');
  const short = (s, n) => String(s || '').slice(0, n || 60);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#0a1628' }} contentContainerStyle={{ padding: 12, paddingBottom: 120 }}>
      {InvoiceHost ? <InvoiceHost /> : null}
      <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#f4d47a', textAlign: 'right', marginBottom: 4 }}>🤝 دستیار میزان</Text>
      <Text style={{ fontSize: 11, color: '#94a3b8', textAlign: 'right', marginBottom: 12 }}>
        داشبورد سه دستیار. برای پیکربندی، از تنظیمات → دستیار میزان استفاده کنید.
      </Text>

      <View style={{ flexDirection: 'row-reverse', gap: 6, marginBottom: 12 }}>
        <TouchableOpacity onPress={() => setSection('dashboard')} style={tabBtn(section === 'dashboard')}>
          <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 11 }}>📊 داشبورد</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setSection('orders')} style={tabBtn(section === 'orders')}>
          <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 11 }}>🛒 سفارش‌ها</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setSection('rates')} style={tabBtn(section === 'rates')}>
          <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 11 }}>📈 نرخ‌ها</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setSection('ads')} style={tabBtn(section === 'ads')}>
          <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 11 }}>📣 تبلیغات</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setSection('botlog')} style={tabBtn(section === 'botlog')}>
          <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 11 }}>🧪 لاگ</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setSection('messengers')} style={tabBtn(section === 'messengers')}>
          <Text style={{ color: section === 'messengers' ? '#fff' : '#94a3b8', fontWeight: 'bold', fontSize: 11 }}>📨 پیام‌رسان‌ها</Text>
        </TouchableOpacity>
      </View>

      {section === 'botlog' && (
        <View style={cardStyle}>
          <Text style={titleStyle}>🧪 وضعیت ربات فروش</Text>
          <TouchableOpacity onPress={() => setBotLogTick(botLogTick + 1)} style={{ backgroundColor: '#7c3aed', padding: 8, borderRadius: 6, marginBottom: 8 }}>
            <Text style={{ color: '#fff', textAlign: 'center', fontSize: 11, fontWeight: 'bold' }}>🔄 به‌روزرسانی</Text>
          </TouchableOpacity>
          {BOT_LOG.length === 0 ? (
            <Text style={{ color: '#64748b', fontSize: 11, textAlign: 'right' }}>هنوز لاگی ثبت نشده. ربات را اجرا کن.</Text>
          ) : (
            BOT_LOG.map((line, idx) => (
              <Text key={idx} style={{ color: '#94a3b8', fontSize: 9, textAlign: 'left', marginBottom: 3, fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace' }}>{line}</Text>
            ))
          )}
        </View>
      )}
      {section === 'messengers' && (
        <Modal visible={true} transparent={false} animationType="slide" onRequestClose={() => setSection('dashboard')}>
          <View style={{ flex: 1, backgroundColor: '#e5ddd5' }}>
            <View style={{ flexDirection: 'row-reverse', alignItems: 'center', padding: 8, backgroundColor: '#f0f2f5', borderBottomWidth: 1, borderBottomColor: '#d1d7db' }}>
              <TouchableOpacity onPress={() => setSection('dashboard')} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6, backgroundColor: '#64748b' }}>
                <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12 }}>← بازگشت</Text>
              </TouchableOpacity>
              <Text style={{ flex: 1, textAlign: 'center', color: '#111', fontWeight: 'bold', fontSize: 13, paddingVertical: 8 }}>📨 پیام‌رسان‌ها</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: __netOnline ? '#dcfce7' : '#fee2e2' }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: __netOnline ? '#16a34a' : '#dc2626', marginRight: 4 }} />
                <Text style={{ color: __netOnline ? '#166534' : '#991b1b', fontSize: 10, fontWeight: 'bold' }}>{__netOnline ? 'متصل' : 'قطع'}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row-reverse', gap: 6, padding: 8, backgroundColor: '#f0f2f5' }}>
              <TouchableOpacity onPress={() => setMessenger('rubika')} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6, backgroundColor: messenger === 'rubika' ? '#0ea5e9' : '#e2e8f0' }}>
                <Text style={{ color: messenger === 'rubika' ? '#fff' : '#334155', fontWeight: 'bold', fontSize: 11 }}>روبیکا</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setMessenger('telegram')} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6, backgroundColor: messenger === 'telegram' ? '#0ea5e9' : '#e2e8f0' }}>
                <Text style={{ color: messenger === 'telegram' ? '#fff' : '#334155', fontWeight: 'bold', fontSize: 11 }}>تلگرام</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setMessenger('whatsapp')} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6, backgroundColor: messenger === 'whatsapp' ? '#0ea5e9' : '#e2e8f0' }}>
                <Text style={{ color: messenger === 'whatsapp' ? '#fff' : '#334155', fontWeight: 'bold', fontSize: 11 }}>واتساپ</Text>
              </TouchableOpacity>
            </View>
            <View style={{ flex: 1, minHeight: 0 }}>
              {messenger === 'rubika' && <RubikaChatView showToast={showToast} />}
              {messenger === 'telegram' && <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#64748b' }}>تلگرام — به‌زودی</Text></View>}
              {messenger === 'whatsapp' && <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#64748b' }}>واتساپ — به‌زودی</Text></View>}
            </View>
          </View>
        </Modal>
      )}
      {section === 'dashboard' && (
        <View>
          <View style={cardStyle}>
            <Text style={titleStyle}>🤝 دستیار فروش</Text>
            <View style={rowStyle}><Text style={labelStyle}>تلگرام</Text><Text style={valueStyle}>{online(bot.telegram_enabled)}</Text></View>
            <View style={rowStyle}><Text style={labelStyle}>روبیکا</Text><Text style={valueStyle}>{online(bot.rubika_enabled)}</Text></View>
            <View style={rowStyle}><Text style={labelStyle}>واتساپ</Text><Text style={valueStyle}>{online(bot.whatsapp_enabled)}</Text></View>
            <View style={rowStyle}><Text style={labelStyle}>فاکتورهای دستیار فروش</Text><Text style={valueStyle}>{assistantInvoices.length}</Text></View>
            <TouchableOpacity onPress={async () => { const n = await flushProductPostQueue(); showToast?.(n > 0 ? '✅ ' + n + ' پست از صف ارسال شد' : 'صف خالی است یا هنوز آفلاین هستی'); }} style={[btnStyle, { backgroundColor: '#0ea5e9' }]}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>📤 ارسال صف پست‌ها</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={async () => { await resetBotOffset(); showToast?.('✅ offset ریست شد'); }} style={[btnStyle, { backgroundColor: '#ef4444' }]}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>🔄 ریست ربات (اگر جواب نداد)</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={async () => {
              if (!bot.rubika_token) return showToast?.('❌ توکن ربات خالی است', true);
              showToast?.('⏳ در حال حذف Webhook...');
              const r = await rubikaRemoveWebhook(bot.rubika_token);
              if (r.ok) showToast?.('✅ Webhook با موفقیت حذف شد. حالا ریست ربات را بزنید.');
              else showToast?.('❌ خطا: ' + r.error, true);
            }} style={[btnStyle, { backgroundColor: '#dc2626' }]}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>🔗 حذف Webhook (برای فعال شدن ربات)</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={async () => {
              if (!bot.rubika_token) return showToast?.('❌ توکن ربات خالی است', true);
              showToast?.('⏳ در حال تعمیر کامل ربات...');
              const r = await forceFixBot(bot.rubika_token);
              if (r.ok) showToast?.('✅ ربات با موفقیت تعمیر شد! حالا در چت خصوصی /start بفرستید.');
              else showToast?.('❌ خطا: ' + r.error, true);
            }} style={[btnStyle, { backgroundColor: '#dc2626', marginBottom: 8 }]}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>🔧 تعمیر کامل و راه‌اندازی ربات</Text>
            </TouchableOpacity>
            
            <TouchableOpacity onPress={async () => {
              const err = await getBotLastError();
              showToast?.('خطای آخر ربات: ' + err, true);
            }} style={[btnStyle, { backgroundColor: '#475569', marginBottom: 8 }]}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>🔍 مشاهده خطای آخر ربات</Text>
            </TouchableOpacity>
            
            
            
            
            
            <TouchableOpacity onPress={openProductModal} style={[btnStyle, { backgroundColor: '#f59e0b' }]}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>📝 پست محصول جدید</Text>
            </TouchableOpacity>
            
            <TouchableOpacity onPress={() => showToast?.('از تنظیمات → دستیار میزان → دستیار فروش پیکربندی کنید')} style={[btnStyle, { backgroundColor: '#7c3aed' }]}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>⚙️ تنظیمات دستیار فروش</Text>
            </TouchableOpacity>
          </View>

          <View style={cardStyle}>
            <Text style={titleStyle}>👁️ دستیار دیده‌بان</Text>
            <View style={rowStyle}><Text style={labelStyle}>وضعیت</Text><Text style={valueStyle}>{online(watcher.enabled)}</Text></View>
            <View style={rowStyle}><Text style={labelStyle}>دسترسی Accessibility</Text><Text style={valueStyle}>{watcher.accessibility_granted ? '✅ فعال' : '❌ غیرفعال'}</Text></View>
            <View style={rowStyle}><Text style={labelStyle}>کانال‌های مجاز</Text><Text style={valueStyle}>{sources.length}</Text></View>
            <View style={rowStyle}><Text style={labelStyle}>نرخ‌های ثبت‌شده</Text><Text style={valueStyle}>{snapshots.length}</Text></View>
            <TouchableOpacity onPress={() => showToast?.('از تنظیمات → دستیار میزان → دستیار دیده‌بان پیکربندی کنید')} style={[btnStyle, { backgroundColor: '#0ea5e9' }]}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>⚙️ تنظیمات دستیار دیده‌بان</Text>
            </TouchableOpacity>
          </View>

          <View style={cardStyle}>
            <Text style={titleStyle}>📣 دستیار تبلیغات</Text>
            <View style={rowStyle}><Text style={labelStyle}>وضعیت</Text><Text style={valueStyle}>{online(ads.enabled)}</Text></View>
            <View style={rowStyle}><Text style={labelStyle}>کانال مقصد</Text><Text style={valueStyle}>{ads.channel_name || '—'}</Text></View>
            <View style={rowStyle}><Text style={labelStyle}>در صف</Text><Text style={valueStyle}>{adsQueue.length}</Text></View>
            <View style={rowStyle}><Text style={labelStyle}>ارسال‌شده</Text><Text style={valueStyle}>{adsHistory.length}</Text></View>
            <TouchableOpacity onPress={() => showToast?.('از تنظیمات → دستیار میزان → دستیار تبلیغات پیکربندی کنید')} style={[btnStyle, { backgroundColor: '#f59e0b' }]}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>⚙️ تنظیمات دستیار تبلیغات</Text>
            </TouchableOpacity>
          </View>

          <View style={cardStyle}>
            <Text style={titleStyle}>📊 خلاصه سریع</Text>
            <View style={rowStyle}><Text style={labelStyle}>رویدادهای تاریخچه</Text><Text style={valueStyle}>{auditCount}</Text></View>
            <View style={rowStyle}><Text style={labelStyle}>دستیارهای فعال</Text><Text style={valueStyle}>{(bot.telegram_enabled || bot.rubika_enabled || bot.whatsapp_enabled ? 1 : 0) + (watcher.enabled ? 1 : 0) + (ads.enabled ? 1 : 0)}</Text></View>
          </View>
        </View>
      )}

      {section === 'orders' && (() => {
        const __q = ordersSearch.trim().toLowerCase();
        const __filtered = assistantInvoices.filter((x: any) => {
          if (ordersStatus !== 'all' && x.status !== ordersStatus) return false;
          if (!__q) return true;
          const name = String(x.customer_name || '').toLowerCase();
          const phone = String(x.phone || '').toLowerCase();
          const inv = String(x.invoice_number || '').toLowerCase();
          return name.includes(__q) || phone.includes(__q) || inv.includes(__q);
        });
        const __total = __filtered.length;
        const __pageSize = 20;
        const __totalPages = Math.max(1, Math.ceil(__total / __pageSize));
        const __pg = Math.max(1, Math.min(ordersPage, __totalPages));
        const __slice = __filtered.slice((__pg - 1) * __pageSize, __pg * __pageSize);
        const __statusLabel = (s: string) => s === 'issued' ? '📤 صادرشده' : s === 'edited' ? '✏️ ویرایش‌شده' : s === 'approved' ? '✅ تأییدشده' : s === 'transferred' ? '📦 منتقل‌شده' : s === 'rejected' ? '❌ ردشده' : s;
        return (
        <View>
          <Text style={titleStyle}>🛒 فاکتورهای دستیار فروش ({__total})</Text>

          <TextInput
            value={ordersSearch}
            onChangeText={(v) => { setOrdersSearch(v); setOrdersPage(1); }}
            placeholder="جستجو: نام مشتری، تلفن یا شماره فاکتور"
            style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6, padding: 8, marginBottom: 8, textAlign: 'right' }}
          />

          <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {[
              ['all', 'همه'],
              ['issued', 'صادرشده'],
              ['edited', 'ویرایش‌شده'],
              ['approved', 'تأییدشده'],
              ['transferred', 'منتقل‌شده'],
              ['rejected', 'ردشده']
            ].map(([k, label]) => (
              <TouchableOpacity
                key={k}
                onPress={() => { setOrdersStatus(k); setOrdersPage(1); }}
                style={{ backgroundColor: ordersStatus === k ? '#0ea5e9' : '#e2e8f0', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 }}
              >
                <Text style={{ color: ordersStatus === k ? '#fff' : '#334155', fontSize: 11, fontWeight: 'bold' }}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity onPress={addTestInvoice} style={{ backgroundColor: '#0ea5e9', padding: 8, borderRadius: 6, marginBottom: 10 }}>
            <Text style={{ color: '#fff', textAlign: 'center', fontWeight: 'bold', fontSize: 11 }}>🧪 ثبت فاکتور آزمایشی</Text>
          </TouchableOpacity>

          {__total === 0 && <Text style={{ color: '#94a3b8', textAlign: 'center', padding: 20 }}>هیچ فاکتوری ثبت نشده.</Text>}

                    {/* هدر جدول */}
          <View style={{ flexDirection: 'row-reverse', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 6, backgroundColor: '#f1f5f9', borderBottomWidth: 2, borderBottomColor: '#cbd5e1', marginBottom: 4, borderRadius: 6 }}>
            <Text style={{ flex: 0.4, fontSize: 10, color: '#475569', textAlign: 'center', fontWeight: 'bold' }}>#</Text>
            <Text style={{ flex: 1.2, fontSize: 10, color: '#475569', textAlign: 'center', fontWeight: 'bold' }}>تاریخ</Text>
            <Text style={{ flex: 1.5, fontSize: 10, color: '#475569', textAlign: 'center', fontWeight: 'bold' }}>شماره فاکتور</Text>
            <Text style={{ flex: 1.8, fontSize: 10, color: '#475569', textAlign: 'right', fontWeight: 'bold' }}>مشتری</Text>
            <Text style={{ flex: 0.8, fontSize: 10, color: '#475569', textAlign: 'center', fontWeight: 'bold' }}>تعداد</Text>
            <Text style={{ flex: 1.2, fontSize: 10, color: '#475569', textAlign: 'center', fontWeight: 'bold' }}>مبلغ کل</Text>
            <Text style={{ flex: 1.2, fontSize: 10, color: '#475569', textAlign: 'center', fontWeight: 'bold' }}>پرداخت</Text>
            <Text style={{ flex: 1.2, fontSize: 10, color: '#475569', textAlign: 'center', fontWeight: 'bold' }}>مانده</Text>
            <Text style={{ flex: 0.8, fontSize: 10, color: '#475569', textAlign: 'center', fontWeight: 'bold' }}>وضعیت</Text>
            <Text style={{ flex: 1.5, fontSize: 10, color: '#475569', textAlign: 'center', fontWeight: 'bold' }}>عملیات</Text>
          </View>

{__slice.map((inv: any, index: number) => {
            const statusColor = (s: string) => {
              if (s === 'approved' || s === 'transferred') return '#059669';
              if (s === 'rejected') return '#dc2626';
              if (s === 'edited') return '#f59e0b';
              return '#64748b';
            };
            const statusLabel = (s: string) => {
              if (s === 'approved') return 'تأیید شده';
              if (s === 'transferred') return 'منتقل شده';
              if (s === 'rejected') return 'رد شده';
              if (s === 'edited') return 'ویرایش شده';
              return 'در انتظار';
            };
            const fmt = (n: number) => Number(n || 0).toLocaleString('en-US');
            const items = inv.items || [];
            const rowTotal = items.reduce((a: number, r: any) => {
              const line = (Number(r.qty || r.quantity) || 0) * (Number(r.priceUnit) || 0);
              const disc = (Number(r.qty || r.quantity) || 0) * (Number(r.discount) || 0);
              return a + Math.max(0, line - disc);
            }, 0);
            const invDisc = Number(inv.invoiceDiscount || 0);
            const total = Math.max(0, rowTotal - invDisc);
            const paid = Number(inv.paid || 0);
            const balance = Math.abs(total - paid);
            const itemCount = Array.isArray(inv.items) ? inv.items.length : 0;

            return (
              <View key={inv.id} style={{ flexDirection: 'row-reverse', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: '#e2e8f0', backgroundColor: index % 2 === 0 ? '#ffffff' : '#f8fafc' }}>
                <Text style={{ flex: 0.4, fontSize: 10, color: '#64748b', textAlign: 'center' }}>{((ordersPage - 1) * 20) + index + 1}</Text>
                <Text style={{ flex: 1.2, fontSize: 10, color: '#475569', textAlign: 'center' }} numberOfLines={1}>
                  {inv.created_at ? new Date(inv.created_at).toLocaleDateString('fa-IR') : '-'}
                </Text>
                <Text style={{ flex: 1.5, fontSize: 10, color: '#7c3aed', textAlign: 'center', fontWeight: '600' }} numberOfLines={1}>
                  {inv.invoice_number || '-'}
                </Text>
                <Text style={{ flex: 1.8, fontSize: 10, color: '#1e293b', textAlign: 'right', fontWeight: '500' }} numberOfLines={1}>
                  {inv.customer_name || '-'}
                </Text>
                <Text style={{ flex: 0.8, fontSize: 10, color: '#475569', textAlign: 'center' }}>{itemCount}</Text>
                <Text style={{ flex: 1.2, fontSize: 10, color: '#1e293b', textAlign: 'center', fontWeight: '600' }}>{fmt(total)}</Text>
                <Text style={{ flex: 1.2, fontSize: 10, color: '#059669', textAlign: 'center', fontWeight: '600' }}>{fmt(paid)}</Text>
                <Text style={{ flex: 1.2, fontSize: 10, color: balance > 0 ? '#dc2626' : '#64748b', textAlign: 'center', fontWeight: '600' }}>{fmt(balance)}</Text>
                
                <View style={{ flex: 0.8, justifyContent: 'center', alignItems: 'center' }}>
                  <View style={{ backgroundColor: statusColor(inv.status), paddingHorizontal: 6, paddingVertical: 3, borderRadius: 12 }}>
                    <Text style={{ fontSize: 9, color: '#fff', textAlign: 'center', fontWeight: 'bold' }}>{statusLabel(inv.status)}</Text>
                  </View>
                </View>

                <View style={{ flex: 1.5, flexDirection: 'row', gap: 4, justifyContent: 'center', alignItems: 'center' }}>
                  {inv.status !== 'transferred' && inv.status !== 'rejected' && (
                    <>
                      <TouchableOpacity onPress={() => openEditModal(inv)} style={{ backgroundColor: '#dbeafe', padding: 5, borderRadius: 4 }}>
                        <Text style={{ fontSize: 12 }}>✏️</Text>
                      </TouchableOpacity>
                      {inv.status === 'approved' ? (
                        <TouchableOpacity onPress={async () => {
                          try {
                            await transferAssistantInvoice(inv.id);
                            setAssistantInvoices(await getAssistantInvoices());
                            showToast?.('📦 منتقل شد');
                          } catch (e: any) { showToast?.(e?.message || 'خطا', true); }
                        }} style={{ backgroundColor: '#d1fae5', padding: 5, borderRadius: 4 }}>
                          <Text style={{ fontSize: 12 }}>📦</Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity onPress={async () => {
                          await approveAssistantInvoice(inv.id);
                          setAssistantInvoices(await getAssistantInvoices());
                          showToast?.('✅ تأیید شد');
                        }} style={{ backgroundColor: '#d1fae5', padding: 5, borderRadius: 4 }}>
                          <Text style={{ fontSize: 12 }}>✅</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity onPress={async () => {
                        await deleteAssistantInvoice(inv.id);
                        setAssistantInvoices(await getAssistantInvoices());
                        showToast?.('🗑 حذف شد');
                      }} style={{ backgroundColor: '#fee2e2', padding: 5, borderRadius: 4 }}>
                        <Text style={{ fontSize: 12 }}>🗑️</Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              </View>
            );
          })}

          {__totalPages > 1 && (
            <View style={{ flexDirection: 'row-reverse', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 12 }}>
              <TouchableOpacity
                disabled={__pg <= 1}
                onPress={() => setOrdersPage(__pg - 1)}
                style={{ backgroundColor: __pg <= 1 ? '#e2e8f0' : '#0ea5e9', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6 }}
              >
                <Text style={{ color: __pg <= 1 ? '#94a3b8' : '#fff', fontSize: 11, fontWeight: 'bold' }}>صفحه قبل</Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 11, fontWeight: 'bold' }}>صفحه {__pg} از {__totalPages}</Text>
              <TouchableOpacity
                disabled={__pg >= __totalPages}
                onPress={() => setOrdersPage(__pg + 1)}
                style={{ backgroundColor: __pg >= __totalPages ? '#e2e8f0' : '#0ea5e9', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6 }}
              >
                <Text style={{ color: __pg >= __totalPages ? '#94a3b8' : '#fff', fontSize: 11, fontWeight: 'bold' }}>صفحه بعد</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
        );
      })()}

      {section === 'rates' && (
        <View>
          <Text style={titleStyle}>📈 نرخ‌های تحلیل‌شده</Text>
          {Object.keys(rateSummary || {}).length > 0 && (
            <View style={cardStyle}>
              <Text style={{ fontSize: 12, fontWeight: 'bold', textAlign: 'right', marginBottom: 6 }}>خلاصه</Text>
              {Object.keys(rateSummary).slice(0, 10).map((k) => (
                <View key={k} style={rowStyle}>
                  <Text style={labelStyle}>{k}</Text>
                  <Text style={valueStyle}>{typeof rateSummary[k] === 'object' ? short(JSON.stringify(rateSummary[k]), 50) : String(rateSummary[k])}</Text>
                </View>
              ))}
            </View>
          )}
          {snapshots.length === 0 && <Text style={{ color: '#94a3b8', textAlign: 'center', padding: 20 }}>هیچ نرخی ثبت نشده.</Text>}
          {snapshots.slice().reverse().slice(0, 50).map((s: any, i: number) => (
            <View key={i} style={cardStyle}>
              <View style={rowStyle}><Text style={labelStyle}>منبع</Text><Text style={valueStyle}>{s.source_name || s.source || '—'}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>ارز</Text><Text style={valueStyle}>{s.currency || '—'}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>خرید</Text><Text style={valueStyle}>{money(s.buy)}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>فروش</Text><Text style={valueStyle}>{money(s.sell)}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>میانگین</Text><Text style={valueStyle}>{money(s.avg)}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>زمان</Text><Text style={valueStyle}>{s.at || '—'}</Text></View>
            </View>
          ))}
        </View>
      )}

      {section === 'ads' && (
        <View>
          <Text style={titleStyle}>📣 صف تبلیغات ({adsQueue.length})</Text>
          {adsQueue.length === 0 && <Text style={{ color: '#94a3b8', textAlign: 'center', padding: 20 }}>صف خالی است.</Text>}
          {adsQueue.map((q: any) => (
            <View key={q.id} style={cardStyle}>
              <View style={rowStyle}><Text style={labelStyle}>شناسه</Text><Text style={valueStyle}>{short(q.id, 18)}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>نوع</Text><Text style={valueStyle}>{q.kind || '—'}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>مقصد</Text><Text style={valueStyle}>{q.destination || '—'}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>وضعیت</Text><Text style={valueStyle}>{q.status || 'queued'}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>زمان</Text><Text style={valueStyle}>{q.scheduled_at || q.created_at || '—'}</Text></View>
            </View>
          ))}

          <Text style={[titleStyle, { marginTop: 16 }]}>📜 تاریخچه ارسال ({adsHistory.length})</Text>
          {adsHistory.length === 0 && <Text style={{ color: '#94a3b8', textAlign: 'center', padding: 20 }}>تاریچه‌ای نیست.</Text>}
          {adsHistory.slice().reverse().slice(0, 30).map((h: any) => (
            <View key={h.id} style={cardStyle}>
              <View style={rowStyle}><Text style={labelStyle}>مقصد</Text><Text style={valueStyle}>{h.destination || '—'}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>نتیجه</Text><Text style={valueStyle}>{h.result || '—'}</Text></View>
              <View style={rowStyle}><Text style={labelStyle}>زمان</Text><Text style={valueStyle}>{h.sent_at || '—'}</Text></View>
            </View>
          ))}
        </View>
      )}

      <Modal visible={!!editInv} transparent animationType="slide" onRequestClose={closeEditModal}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 24} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <View style={{ flex: 1, margin: 10, marginTop: 30, backgroundColor: '#fff', borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: '#cbd5e1' }}>
            
            <View style={{ padding: 12, backgroundColor: '#c0392b', flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}>
              <TouchableOpacity onPress={closeEditModal} style={{ padding: 4 }}><Text style={{ color: '#fff', fontSize: 16, fontWeight: 'bold' }}>← بازگشت</Text></TouchableOpacity>
              <View style={{ flex: 1, marginRight: 10, alignItems: 'flex-end' }}>
                <Text style={{ color: '#fff', fontSize: 14, fontWeight: 'bold' }}>✏️ {editInv?.invoice_number || '—'}</Text>
                <Text style={{ color: '#fff', fontSize: 11, opacity: 0.9 }}>{editName} | {editInv?.customer_code || '—'} | {editItems.filter((x:any)=>!x._deleted).length} ردیف</Text>
              </View>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={true} style={{ flex: 1, backgroundColor: '#ffffff' }} nestedScrollEnabled={true} contentContainerStyle={{ flexGrow: 1 }}>
              <View style={{ minWidth: 1400 }}>
                <View style={{ flexDirection: 'row-reverse', backgroundColor: '#f1f5f9', borderBottomWidth: 2, borderColor: '#cbd5e1', paddingVertical: 8, paddingHorizontal: 4 }}>
                  <Text style={{ width: 36, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>#</Text>
                  <Text style={{ width: 90, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>کد</Text>
                  <Text style={{ width: 180, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>نام مدل</Text>
                  <Text style={{ width: 80, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>تعداد</Text>
                  <Text style={{ width: 70, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>واحد</Text>
                  <Text style={{ width: 110, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>قیمت</Text>
                  <Text style={{ width: 80, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>تخفیف</Text>
                  <Text style={{ width: 100, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>مبلغ</Text>
                  <Text style={{ width: 100, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>پرداخت</Text>
                  <Text style={{ width: 100, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>مانده</Text>
                  <Text style={{ width: 140, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>تاریخ واریز</Text>
                  <Text style={{ width: 100, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>بانک</Text>
                  <Text style={{ width: 130, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>صاحب حساب</Text>
                  <Text style={{ width: 110, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>شماره حساب</Text>
                  <Text style={{ width: 140, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>شرح</Text>
                  <Text style={{ width: 130, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>باربری</Text>
                  <Text style={{ width: 56, textAlign: 'center', fontSize: 11, fontWeight: 'bold', color: '#475569' }}>حذف</Text>
                </View>

                {editItems.map((r: any, i: number) => {
                  const lt = Math.max(0, ((Number(r.quantity) || 0) * (Number(r.priceUnit) || 0)) - ((Number(r.quantity) || 0) * (Number(r.discount) || 0)));
                  const __liveRows = editItems.filter((x: any) => !x._deleted);
                  const __invDisc = Math.max(0, Number(editInv?.invoiceDiscount) || 0);
                  const __remOf = (x: any) => Math.max(0, (((Number(x.quantity) || 0) * (Number(x.priceUnit) || 0)) - ((Number(x.quantity) || 0) * (Number(x.discount) || 0))) - (Number(x.payment) || 0));
                  const __rowRem = __remOf(r);
                  const __sumRem = __liveRows.reduce((a2: number, x: any) => a2 + __remOf(x), 0);
                  const __share = __sumRem > 0 ? (__rowRem / __sumRem) : (1 / Math.max(1, __liveRows.length));
                  const lb = Math.max(0, Math.round(lt - (Number(r.payment) || 0) - (__invDisc * __share)));

                  return (
                    <View key={i} style={{ flexDirection: 'row-reverse', paddingVertical: 6, paddingHorizontal: 4, borderBottomWidth: 1, borderColor: '#e2e8f0', backgroundColor: r._deleted ? '#f1f5f9' : (i % 2 === 0 ? '#ffffff' : '#f8fafc'), opacity: r._deleted ? 0.5 : 1, alignItems: 'center', zIndex: 100 }}>
                      <Text style={{ width: 36, textAlign: 'center', fontSize: 12, color: '#d4af37', fontWeight: 'bold' }}>{i + 1}</Text>
                      <View style={{ width: 90, paddingHorizontal: 2 }}><TextInput style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 4, padding: 4, fontSize: 11, textAlign: 'center', backgroundColor: '#fff' }} value={r.modelCode} onChangeText={(v) => updEditRow(i, 'modelCode', v)} editable={!r._deleted} /></View>
                      <View style={{ width: 100, paddingHorizontal: 2, position: 'relative', zIndex: 1000 }}>
                    <InlineAutocomplete
                      value={r.modelName}
      onChange={(v: string) => updEditRow(i, 'modelName', v)}
      onSelect={(v: string) => setModel(i, v)}
      options={(mzProds || []).map((p: any) => p.name).filter(Boolean)}
      placeholder="نام مدل..."
      width={172}
    />
  </View>
                      <View style={{ width: 80, paddingHorizontal: 2 }}><TextInput style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 4, padding: 4, fontSize: 11, textAlign: 'center', backgroundColor: '#fff' }} value={String(r.entered_unit === 'pack' && Number(r.pack_size) > 0 ? (Number(r.quantity) / Number(r.pack_size)).toFixed(2) : (r.quantity || ''))} onChangeText={(v) => { const raw = parseNum(v); updEditRow(i, 'quantity', raw * (r.entered_unit === 'pack' && Number(r.pack_size) > 0 ? Number(r.pack_size) : 1)); }} keyboardType="numeric" editable={!r._deleted} /></View>
                      <View style={{ width: 70, paddingHorizontal: 2, flexDirection: 'column', gap: 2 }}>
                        <TouchableOpacity onPress={() => updEditRow(i, 'entered_unit', 'base')} style={{ padding: 2, borderRadius: 3, backgroundColor: r.entered_unit === 'base' ? '#7c3aed' : '#e2e8f0' }}><Text style={{ color: r.entered_unit === 'base' ? '#fff' : '#475569', fontSize: 8, textAlign: 'center' }}>{r.base_unit || 'عدد'}</Text></TouchableOpacity>
                        <TouchableOpacity onPress={() => updEditRow(i, 'entered_unit', 'pack')} style={{ padding: 2, borderRadius: 3, backgroundColor: r.entered_unit === 'pack' ? '#7c3aed' : '#e2e8f0' }}><Text style={{ color: r.entered_unit === 'pack' ? '#fff' : '#475569', fontSize: 8, textAlign: 'center' }}>{r.pack_unit || 'بسته'}</Text></TouchableOpacity>
                      </View>
                      <View style={{ width: 110, paddingHorizontal: 2 }}><TextInput style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 4, padding: 4, fontSize: 11, textAlign: 'center', backgroundColor: '#fff' }} value={String(r.priceUnit || '')} onChangeText={(v) => updEditRow(i, 'priceUnit', parseNum(v))} keyboardType="numeric" editable={!r._deleted} /></View>
                      <View style={{ width: 80, paddingHorizontal: 2 }}><TextInput style={{ borderWidth: 1, borderColor: '#f59e0b', borderRadius: 4, padding: 4, fontSize: 11, textAlign: 'center', backgroundColor: '#fffbeb' }} value={String(r.discount || '')} onChangeText={(v) => updEditRow(i, 'discount', parseNum(v))} keyboardType="numeric" editable={!r._deleted} /></View>
                      <Text style={{ width: 100, textAlign: 'center', fontSize: 11, color: '#059669', fontWeight: 'bold' }}>{lt ? fmt(lt) : '—'}</Text>
                      <View style={{ width: 100, paddingHorizontal: 2 }}><TextInput style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 4, padding: 4, fontSize: 11, textAlign: 'center', backgroundColor: '#fff' }} value={String(r.payment || '')} onChangeText={(v) => updEditRow(i, 'payment', parseNum(v))} keyboardType="numeric" editable={!r._deleted} /></View>
                      <Text style={{ width: 100, textAlign: 'center', fontSize: 11, color: lb > 0 ? '#dc2626' : '#059669', fontWeight: 'bold' }}>{lt ? fmt(lb) : '—'}</Text>
                      <View style={{ width: 110, paddingHorizontal: 2, position: 'relative', zIndex: 1000, overflow: 'hidden' }}>
                        <DateField 
                          value={r.depositDate || ''} 
                          onChange={(v: string) => updEditRow(i, 'depositDate', v)} 
                          compact 
                        />
                      </View>
                      <View style={{ width: 100, paddingHorizontal: 2, position: 'relative', zIndex: 2000 }}>
                    <InlineAutocomplete
                      value={r.bankName}
                      onChange={(v: string) => updEditRow(i, 'bankName', v)}
                      options={(typeof banksList !== 'undefined' ? banksList : []).map((b: any) => b.name).filter(Boolean)}
                      placeholder="بانک"
                    />
                  </View>
                      <View style={{ width: 100, paddingHorizontal: 2, position: 'relative', zIndex: 500, overflow: 'hidden' }}>
                    <InlineAutocomplete
                      value={r.accountHolder}
                      onChange={(v: string) => updEditRow(i, 'accountHolder', v)}
                      onSelect={(v: string) => {
                        const allAccounts = [
                          ...(typeof partiesList !== 'undefined' ? partiesList : []),
                          ...(typeof partnersList !== 'undefined' ? partnersList : [])
                        ];
                        const account = allAccounts.find((p: any) => p.name === v);
                        if (account) {
                          updEditRow(i, 'accountNumber', (account as any).account_number || (account as any).accountNumber || account.code || '');
                          if (account.bank) updEditRow(i, 'bankName', account.bank);
                        }
                      }}
                      options={[
                        ...(typeof partiesList !== 'undefined' ? partiesList : []),
                        ...(typeof partnersList !== 'undefined' ? partnersList : [])
                      ].map((p: any) => p.name).filter(Boolean)}
                      placeholder="صاحب حساب"
                    />
                  </View>
                      <View style={{ width: 110, paddingHorizontal: 2 }}><TextInput style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 4, padding: 4, fontSize: 11, textAlign: 'center', backgroundColor: '#f8fafc', color: '#059669', fontWeight: 'bold' }} value={r.accountNumber || ''} editable={false} /></View>
                      <View style={{ width: 140, paddingHorizontal: 2 }}><TextInput style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 4, padding: 4, fontSize: 11, textAlign: 'right', backgroundColor: '#fff' }} value={r.description || ''} onChangeText={(v) => updEditRow(i, 'description', v)} editable={!r._deleted} /></View>
                      <View style={{ width: 100, paddingHorizontal: 2, position: 'relative', zIndex: 500, overflow: 'hidden' }}>
                    <InlineAutocomplete
                      value={r.shipping}
                      onChange={(v: string) => updEditRow(i, 'shipping', v)}
                      onSelect={(v: string) => updEditRow(i, 'shipping', v)}
                      options={(typeof shippingsList !== 'undefined' ? shippingsList : []).map((s: any) => s.name).filter(Boolean)}
                      placeholder="باربری"
                    />
                  </View>
                      <TouchableOpacity onPress={() => delEditRow(i)} style={{ width: 56, alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ fontSize: 18 }}>{r._deleted ? '↺' : '🗑️'}</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            </ScrollView>

            <View style={{ padding: 8, backgroundColor: '#f8fafc', borderTopWidth: 1, borderColor: '#e2e8f0' }}>
              <TouchableOpacity onPress={addEditRow} style={{ backgroundColor: '#0ea5e9', padding: 8, borderRadius: 6, alignItems: 'center' }}>
                <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12 }}>➕ افزودن ردیف جدید</Text>
              </TouchableOpacity>
            </View>

            <View style={{ padding: 10, backgroundColor: '#fffbeb', borderTopWidth: 1, borderColor: '#f59e0b' }}>
              <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <Text style={{ color: '#b45309', fontSize: 12, fontWeight: 'bold' }}>🏷️ تخفیف کل فاکتور:</Text>
                <TextInput style={{ flex: 1, borderWidth: 1, borderColor: '#f59e0b', borderRadius: 4, padding: 6, fontSize: 12, textAlign: 'center', backgroundColor: '#fff' }} value={String(editDiscount)} onChangeText={(v) => { if(editInv) setEditInv({...editInv, invoiceDiscount: parseNum(v)}); }} keyboardType="numeric" />
                <TouchableOpacity onPress={() => { if(editInv) setEditInv({...editInv, invoiceDiscount: 0}); }} style={{ backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#f59e0b', borderRadius: 4, paddingHorizontal: 8, paddingVertical: 4 }}><Text style={{ color: '#b45309', fontWeight: 'bold' }}>✕</Text></TouchableOpacity>
              </View>
              
              <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
                <Text style={{ color: '#475569', fontSize: 11 }}>جمع اقلام: <Text style={{ fontWeight: 'bold' }}>{fmt(editItemsTotal)}</Text></Text>
                <Text style={{ color: '#b45309', fontSize: 11 }}>تخفیف: <Text style={{ fontWeight: 'bold' }}>{editDiscount ? '−' + fmt(editDiscount) : '—'}</Text></Text>
                <Text style={{ color: '#1e293b', fontSize: 11, fontWeight: 'bold' }}>قابل پرداخت: {fmt(editPayable)}</Text>
                <Text style={{ color: '#475569', fontSize: 11 }}>پرداخت: {fmt(editPaid)}</Text>
                <Text style={{ color: editBalance > 0 ? '#dc2626' : editBalance < 0 ? '#2563eb' : '#059669', fontSize: 11, fontWeight: 'bold' }}>مانده: {editBalance < 0 ? 'بستانکاری ' + fmt(Math.abs(editBalance)) : fmt(editBalance)}</Text>
              </View>
            </View>

            <View style={{ padding: 12, borderTopWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#f8fafc', flexDirection: 'row-reverse', gap: 8 }}>
              <TouchableOpacity onPress={closeEditModal} style={{ flex: 1, backgroundColor: '#64748b', padding: 10, borderRadius: 6 }}>
                <Text style={{ color: '#fff', textAlign: 'center', fontWeight: 'bold', fontSize: 12 }}>↩️ انصراف</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={saveAssistantEdit} disabled={editSaving} style={{ flex: 2, backgroundColor: editSaving ? '#94a3b8' : '#059669', padding: 10, borderRadius: 6 }}>
                <Text style={{ color: '#fff', textAlign: 'center', fontWeight: 'bold', fontSize: 12 }}>{editSaving ? '⏳ در حال ذخیره...' : '💾 ذخیره ویرایش'}</Text>
              </TouchableOpacity>
            </View>

          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={showProductModal} transparent animationType="slide" onRequestClose={() => setShowProductModal(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 24}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}
        >
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 16, paddingBottom: 140 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={{ backgroundColor: '#fff', borderRadius: 12, padding: 16 }}>
              <Text style={{ fontSize: 15, fontWeight: 'bold', textAlign: 'right', marginBottom: 8 }}>📝 پست محصول جدید</Text>

              <TouchableOpacity onPress={pickProductImage} style={{ backgroundColor: '#f1f5f9', borderRadius: 8, padding: 10, alignItems: 'center', marginBottom: 8, borderWidth: 1, borderColor: '#cbd5e1' }}>
                <Text style={{ color: '#475569' }}>🖼️ انتخاب عکس محصول (چند عکس مجاز است)</Text>
              </TouchableOpacity>

              {productImageUris.length > 0 && (
                <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                  {productImageUris.map((uri, idx) => (
                    <View key={idx} style={{ width: 70, height: 70 }}>
                      <Image source={{ uri }} style={{ width: 70, height: 70, borderRadius: 6 }} resizeMode="cover" />
                      <TouchableOpacity
                        onPress={() => setProductImageUris(productImageUris.filter((_, i) => i !== idx))}
                        style={{ position: 'absolute', top: -6, left: -6, backgroundColor: '#dc2626', width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Text style={{ color: '#fff', fontSize: 12, fontWeight: 'bold' }}>×</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}

              <Text style={{ fontSize: 11, color: '#64748b', textAlign: 'right', marginBottom: 4 }}>جستجوی نام یا کد مدل</Text>
              <TextInput
                value={productSearch}
                onChangeText={searchProductList}
                placeholder="مثلاً کفش اسپرت یا TEST-001"
                style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6, padding: 8, marginBottom: 8, textAlign: 'right' }}
              />

              {productResults.length > 0 && (
                <View style={{ maxHeight: 180, marginBottom: 8 }}>
                  {productResults.map((p: any, i: number) => (
                    <TouchableOpacity key={i} onPress={() => selectProductItem(p)} style={{ padding: 8, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' }}>
                      <Text style={{ textAlign: 'right', fontWeight: 'bold' }}>{p.name || p.model_name}</Text>
                      <Text style={{ textAlign: 'right', fontSize: 10, color: '#64748b' }}>کد: {p.code || p.model_code} — قیمت: {Number(p.price || 0).toLocaleString('en-US')}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {selectedProduct && (
                <View style={{ backgroundColor: '#ecfdf5', borderRadius: 8, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: '#10b981' }}>
                  <Text style={{ textAlign: 'right', fontWeight: 'bold' }}>✅ {selectedProduct.name || selectedProduct.model_name}</Text>
                  <Text style={{ fontSize: 11, color: '#64748b', textAlign: 'right', marginTop: 6 }}>کد مدل (خودکار)</Text>
                  <TextInput value={String(selectedProduct.code || selectedProduct.model_code || '')} editable={false} style={{ borderWidth: 1, borderColor: '#a7f3d0', backgroundColor: '#fff', borderRadius: 6, padding: 6, marginBottom: 6, textAlign: 'right', color: '#065f46' }} />
                  <Text style={{ fontSize: 11, color: '#64748b', textAlign: 'right', marginBottom: 4 }}>قیمت (خودکار)</Text>
                  <TextInput value={String(selectedProduct.price || '')} editable={false} style={{ borderWidth: 1, borderColor: '#a7f3d0', backgroundColor: '#fff', borderRadius: 6, padding: 6, textAlign: 'right', color: '#065f46' }} />
                </View>
              )}

              {[
                { label: 'تعداد (اختیاری)', value: productQty, set: setProductQty, ph: 'مثلاً 12 جفت' },
                { label: 'رنگ (اختیاری)', value: productColor, set: setProductColor, ph: 'مثلاً مشکی' },
                { label: 'جنس (اختیاری)', value: productMaterial, set: setProductMaterial, ph: 'مثلاً چرم' },
                { label: 'سایز (اختیاری)', value: productSize, set: setProductSize, ph: 'مثلاً 42' },
              ].map((f, i) => (
                <View key={i}>
                  <Text style={{ fontSize: 11, color: '#64748b', textAlign: 'right', marginBottom: 4 }}>{f.label}</Text>
                  <TextInput value={f.value} onChangeText={f.set} placeholder={f.ph} style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6, padding: 8, marginBottom: 8, textAlign: 'right' }} />
                </View>
              ))}

              <Text style={{ fontSize: 11, color: '#64748b', textAlign: 'right', marginBottom: 4 }}>یادداشت (اختیاری)</Text>
              <TextInput value={productNote} onChangeText={setProductNote} placeholder="توضیح کوتاه" multiline style={{ borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6, padding: 8, marginBottom: 10, textAlign: 'right', minHeight: 60 }} />

              <View style={{ flexDirection: 'row-reverse', gap: 8 }}>
                <TouchableOpacity onPress={() => setShowProductModal(false)} style={{ flex: 1, backgroundColor: '#64748b', padding: 10, borderRadius: 6 }}>
                  <Text style={{ color: '#fff', textAlign: 'center', fontWeight: 'bold' }}>انصراف</Text>
                </TouchableOpacity>
                <TouchableOpacity disabled={productSending || !selectedProduct} onPress={sendProductPost} style={{ flex: 2, backgroundColor: (productSending || !selectedProduct) ? '#94a3b8' : '#059669', padding: 10, borderRadius: 6 }}>
                  <Text style={{ color: '#fff', textAlign: 'center', fontWeight: 'bold' }}>{productSending ? '⏳...' : '📤 ارسال پست به کانال'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
}


// [MESSENGERS] صفحهٔ چت روبیکا — شبیه صفحهٔ واقعی روبیکا
function __playNotifSound() {
  try {
    if (Platform.OS === 'web') {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AC) {
        const ctx = new AC();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.value = 880; gain.gain.value = 0.12;
        osc.start(); osc.stop(ctx.currentTime + 0.15);
      }
    } else {
      const { Vibration } = require('react-native');
      Vibration.vibrate(200);
    }
  } catch {}
}

function RubikaChatView({ showToast, onClose }: any) {
  // [ICONS_FONT] — لود کردن فونت Ionicons روی وب
  const [__iconsLoaded] = useFonts(Ionicons.font);
  const [contacts, setContacts] = React.useState<any[]>([]);
  const [selectedChat, setSelectedChat] = React.useState<any>(null);
  const [messages, setMessages] = React.useState<any[]>([]);
  const [search, setSearch] = React.useState('');
  const [text, setText] = React.useState('');
  const [unread, setUnread] = React.useState<Record<string, number>>({});
  const [recording, setRecording] = React.useState(false);
  const [mediaRecorder, setMediaRecorder] = React.useState<any>(null);
  const [zoomUri, setZoomUri] = React.useState<string | null>(null);
  const [replyTarget, setReplyTarget] = React.useState<any>(null);
  const [lastReadIndex, setLastReadIndex] = React.useState<number>(0);
  const messagesScrollRef = React.useRef<any>(null);
  const [__visibleCount, set__VisibleCount] = React.useState<number>(30);
  const __sendingRef = React.useRef<boolean>(false);
  const __isAtBottomRef = React.useRef<boolean>(true);

  // بارگذاری مخاطبین
  React.useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem('@mizan_assistant_invoices');
        const list = raw ? JSON.parse(raw) : [];
        if (Array.isArray(list)) {
          const map: Record<string, any> = {};
          for (const inv of list) {
            const cc = String(inv.customer_code || '');
            if (!cc) continue;
            if (!map[cc]) map[cc] = { chatId: cc, name: inv.customer_name || inv.name || 'مشتری', lastMessage: '', lastTime: '', unread: 0 };
            if (inv.created_at && (!map[cc].lastTime || inv.created_at > map[cc].lastTime)) {
              map[cc].lastTime = inv.created_at;
              const chatRaw = await AsyncStorage.getItem('@mizan_chat_rubika_' + cc);
              if (chatRaw) {
                try {
                  const chatList = JSON.parse(chatRaw);
                  if (Array.isArray(chatList) && chatList.length) {
                    const last = chatList[chatList.length - 1];
                    map[cc].lastMessage = String(last.text || '').substring(0, 40);
                  }
                } catch {}
              }
            }
          }
          for (const cc of Object.keys(map)) {
            try {
              const u = await AsyncStorage.getItem('@mizan_unread_rubika_' + cc);
              map[cc].unread = Number(u || 0) || 0;
            } catch {}
          }
          setContacts(Object.values(map));
        }
      } catch {}
    })();
  }, []);

  // Real-time polling
  React.useEffect(() => {
    const __timer = setInterval(async () => {
      try {
        const __invRaw = await AsyncStorage.getItem('@mizan_assistant_invoices');
        const __invList = __invRaw ? JSON.parse(__invRaw) : [];
        if (Array.isArray(__invList) && __invList.length > 0) {
          const __map: Record<string, any> = {};
          for (const __inv of __invList) {
            const __cc = String(__inv.customer_code || '');
            if (!__cc) continue;
            if (!__map[__cc]) __map[__cc] = { chatId: __cc, name: __inv.customer_name || __inv.name || 'مشتری', lastMessage: '', lastTime: '', unread: 0 };
            try {
              const __uRaw = await AsyncStorage.getItem('@mizan_unread_rubika_' + __cc);
              __map[__cc].unread = Number(__uRaw || 0) || 0;
              const __cRaw = await AsyncStorage.getItem('@mizan_chat_rubika_' + __cc);
              const __cList = __cRaw ? JSON.parse(__cRaw) : [];
              if (Array.isArray(__cList) && __cList.length > 0) {
                const __last = __cList[__cList.length - 1];
                __map[__cc].lastMessage = String(__last.text || '').substring(0, 40);
                __map[__cc].lastTime = String(__last.ts || '');
              }
            } catch {}
          }
          setContacts(Object.values(__map));
        }
        if (selectedChat) {
          const __cRaw2 = await AsyncStorage.getItem('@mizan_chat_rubika_' + selectedChat.chatId);
          const __cList2 = __cRaw2 ? JSON.parse(__cRaw2) : [];
          if (Array.isArray(__cList2)) {
            setMessages((prev: any[]) => (__cList2.length > prev.length ? __cList2 : prev));
          }
        }
      } catch {}
    }, 2000);
    return () => clearInterval(__timer);
  }, [selectedChat]);

  // Auto-scroll
  // [AUTO_SCROLL] — onContentSizeChange

  // Mark as read
  React.useEffect(() => {
    if (!selectedChat) return;
    try { AsyncStorage.setItem('@mizan_chat_lastread_' + selectedChat.chatId, String(messages.length)); } catch {}
  }, [messages.length, selectedChat]);

  const filtered = contacts.filter((c: any) => !search || String(c.name || '').includes(search));

  const openChat = async (c: any) => {
    setSelectedChat(c);
    try {
      const raw = await AsyncStorage.getItem('@mizan_chat_rubika_' + c.chatId);
      const list = raw ? JSON.parse(raw) : [];
      setMessages(Array.isArray(list) ? list : []);
      const lrRaw = await AsyncStorage.getItem('@mizan_chat_lastread_' + c.chatId);
      const lr = parseInt(lrRaw || '0', 10) || 0;
      setLastReadIndex(lr);
      await AsyncStorage.setItem('@mizan_unread_rubika_' + c.chatId, '0');
      setUnread(prev => ({ ...prev, [c.chatId]: 0 }));
      setTimeout(() => {
        try {
          if (messagesScrollRef.current && (globalThis as any).__unreadDivY > 0) {
            messagesScrollRef.current.scrollTo({ y: Math.max(0, (globalThis as any).__unreadDivY - 80), animated: false });
          }
        } catch {}
      }, 350);
    } catch {}
  };

  const sendMessage = async () => {
    if (__sendingRef.current) return;
    if (!text.trim() || !selectedChat) return;
    __sendingRef.current = true;
    setTimeout(() => { __sendingRef.current = false; }, 500);
    if (!text.trim() || !selectedChat) return;
    try {
      let __isConf = false;
      try {
        const __mod = await import('./lib.assistant.bot.simple');
        if (__mod && typeof __mod.processAdminReplyFromMessengers === 'function') {
          const __res = await __mod.processAdminReplyFromMessengers(selectedChat.chatId, text, replyTarget?.invoiceNumber || '');
          __isConf = !!(__res && __res.processed);
        }
      } catch (e: any) { console.log('[UI_CONF_ERR]', e && e.message); }
      if (__isConf) {
        const __nm = { from: 'admin', text, msgId: '', ts: Date.now(), isConfirmation: true };
        const __nl = [...messages, __nm];
        setMessages(__nl);
        await AsyncStorage.setItem('@mizan_chat_rubika_' + selectedChat.chatId, JSON.stringify(__nl));
        setText(''); __isAtBottomRef.current = true;
        return;
      }
      const __cmRaw = await AsyncStorage.getItem('@mizan_customer_chat_map');
      const __cm = __cmRaw ? JSON.parse(__cmRaw) : {};
      const __realChatId = String(__cm[selectedChat.chatId] || selectedChat.chatId);
      const { getBotConfig } = await import('./lib.assistant');
      const cfg = await getBotConfig();
      const token = String(cfg?.rubika_token || '').trim();
      if (!token) { showToast?.('توکن ربات تنظیم نشده', true); return; }
      const { rubikaSendMessage } = await import('./lib.assistant.rubika');
      const r = await rubikaSendMessage(token, __realChatId, text);
      if (r.ok) {
        const newMsg = { from: 'admin', text, msgId: r.message_id || '', ts: Date.now(), ...(replyTarget ? { replyTo: { text: replyTarget.text || '', from: replyTarget.from || 'customer' } } : {}) };
        const newList = [...messages, newMsg];
        setMessages(newList);
        await AsyncStorage.setItem('@mizan_chat_rubika_' + selectedChat.chatId, JSON.stringify(newList));
        setText(''); __isAtBottomRef.current = true;
        setReplyTarget(null);
      } else {
        try {
          const __obRaw = await AsyncStorage.getItem('@mizan_outbox_rubika');
          const __ob = __obRaw ? JSON.parse(__obRaw) : [];
          if (Array.isArray(__ob)) {
            __ob.push({ chatId: __realChatId, text, customerCode: selectedChat.chatId, ts: Date.now(), replyTarget });
            await AsyncStorage.setItem('@mizan_outbox_rubika', JSON.stringify(__ob));
            console.log('[OUTBOX_SAVED]', selectedChat.chatId, String(text).substring(0, 30));
          }
        } catch (e: any) { console.log('[OUTBOX_ERR]', e && e.message); }
        showToast?.('در صف ارسال قرار گرفت — با وصل شدن اینترنت ارسال می‌شود', false);
      }
    } catch (e: any) { showToast?.(e?.message || 'خطا', true); }
  };

  const startRecording = async () => {
    try {
      const { Audio } = await import('expo-av');
      await Audio.requestPermissionsAsync();
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const { recording: rec } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      setMediaRecorder(rec);
      setRecording(true);
    } catch (e: any) { showToast?.('خطا در ضبط: ' + (e?.message || ''), true); }
  };

  // [AUDIO_CONVERT] تبدیل صدا به MP3 — ویندوز (ffmpeg.wasm) + گوشی (expo-av)
  const __convertAudioToMp3 = async (audioUri: string): Promise<string> => {
    try {
      const blob = await (await fetch(audioUri)).blob();
      const { rubikaConvertToMp3 } = await import('./lib.assistant.rubika');
      const mp3Blob = await rubikaConvertToMp3(blob);
      return URL.createObjectURL(mp3Blob);
    } catch (e: any) {
      console.log('[AUDIO_CONVERT_ERR]', e && e.message);
      return audioUri;
    }
  };

  const stopRecording = async () => {
    try {
      if (!mediaRecorder) return;
      await mediaRecorder.stopAndUnloadAsync();
      const uri = mediaRecorder.getURI();
      setRecording(false);
      if (uri && selectedChat) {
        let __realChatId = String(selectedChat.chatId || '');
        try {
          const __cmRaw = await AsyncStorage.getItem('@mizan_customer_chat_map');
          const __cm = __cmRaw ? JSON.parse(__cmRaw) : {};
          if (__cm && __cm[selectedChat.chatId]) __realChatId = String(__cm[selectedChat.chatId]);
        } catch {}
        const { getBotConfig } = await import('./lib.assistant');
        const cfg = await getBotConfig();
        const token = String(cfg?.rubika_token || '').trim();
        if (!token) { showToast?.('توکن ربات تنظیم نشده', true); return; }
        const __mp3Uri = await __convertAudioToMp3(uri);
        const { rubikaSendVoice } = await import('./lib.assistant.rubika');
        if (typeof rubikaSendVoice !== 'function') { showToast?.('ارسال ویس در این نسخه فعال نیست', true); return; }
        const r = await rubikaSendVoice(token, __realChatId, uri);
        if (r.ok) {
          const newMsg = { from: 'admin', text: '🎤 ویس', msgId: r.message_id || '', ts: Date.now(), ...(replyTarget ? { replyTo: { text: replyTarget.text || '', from: replyTarget.from || 'customer' } } : {}) };
          const newList = [...messages, newMsg];
          setMessages(newList);
          await AsyncStorage.setItem('@mizan_chat_rubika_' + selectedChat.chatId, JSON.stringify(newList));
          setReplyTarget(null);
        } else {
          showToast?.(r.error || 'خطا در ارسال ویس', true);
        }
      }
    } catch (e: any) { showToast?.(e?.message || 'خطا', true); }
  };

  const pickImage = async () => {
    try {
      const { launchImageLibraryAsync } = await import('expo-image-picker');
      const res = await launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (res.canceled) return;
      const uri = res.assets?.[0]?.uri;
      if (!uri || !selectedChat) return;
      let __realChatId = String(selectedChat.chatId || '');
      try {
        const __cmRaw = await AsyncStorage.getItem('@mizan_customer_chat_map');
        const __cm = __cmRaw ? JSON.parse(__cmRaw) : {};
        if (__cm && __cm[selectedChat.chatId]) __realChatId = String(__cm[selectedChat.chatId]);
      } catch {}
      const { getBotConfig } = await import('./lib.assistant');
      const cfg = await getBotConfig();
      const token = String(cfg?.rubika_token || '').trim();
      if (!token) { showToast?.('توکن ربات تنظیم نشده', true); return; }
      const { rubikaSendPhoto } = await import('./lib.assistant.rubika');
      const r = await rubikaSendPhoto(token, __realChatId, uri, '🖼️ تصویر از ادمین');
      if (r.ok) {
        const newMsg = { from: 'admin', text: '🖼️ تصویر', imageUri: uri, msgId: r.message_id || '', ts: Date.now(), ...(replyTarget ? { replyTo: { text: replyTarget.text || '', from: replyTarget.from || 'customer' } } : {}) };
        const newList = [...messages, newMsg];
        setMessages(newList);
        await AsyncStorage.setItem('@mizan_chat_rubika_' + selectedChat.chatId, JSON.stringify(newList));
        setReplyTarget(null);
      } else {
        showToast?.(r.error || 'خطا در ارسال تصویر', true);
      }
    } catch (e: any) { showToast?.(e?.message || 'خطا', true); }
  };

  return (
    <>
    <View style={{ flex: 1, flexDirection: 'row-reverse', backgroundColor: '#e5ddd5', borderRadius: 0, overflow: 'hidden', minHeight: 500 }}>
      {/* سمت راست: لیست مخاطبین — کادر جستجو ثابت */}
      <View style={{ width: 280, borderLeftWidth: 1, borderLeftColor: '#d1d7db', backgroundColor: '#ffffff' }}>
        <View style={{ padding: 8, borderBottomWidth: 1, borderBottomColor: '#e2e8f0', backgroundColor: '#f0f2f5' }}>
          <View style={{ flexDirection: 'row-reverse', alignItems: 'center', backgroundColor: '#fff', borderRadius: 6, borderWidth: 1, borderColor: '#e2e8f0', paddingHorizontal: 8 }}>
            <Ionicons name="search" size={14} color="#64748b" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="جستجو..."
              placeholderTextColor="#64748b"
              style={{ flex: 1, padding: 8, color: '#111', fontSize: 11, textAlign: 'right' }}
            />
          </View>
        </View>
        <ScrollView style={{ flex: 1 }} nestedScrollEnabled={true} keyboardShouldPersistTaps="handled">
          {filtered.map((c: any) => (
            <TouchableOpacity key={c.chatId} onPress={() => openChat(c)} style={{ flexDirection: 'row-reverse', alignItems: 'center', padding: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', backgroundColor: selectedChat?.chatId === c.chatId ? '#e8f2ff' : 'transparent' }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#f59e0b', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 16 }}>{String(c.name || '?').charAt(0)}</Text>
              </View>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={{ color: '#111', fontSize: 12, fontWeight: 'bold' }} numberOfLines={1}>{c.name}</Text>
                <Text style={{ color: '#64748b', fontSize: 10 }} numberOfLines={1}>{c.lastMessage || '-'}</Text>
              </View>
              {c.unread > 0 && (
                <View style={{ backgroundColor: '#22c55e', borderRadius: 10, paddingHorizontal: 6, paddingVertical: 2 }}>
                  <Text style={{ color: '#fff', fontSize: 10, fontWeight: 'bold' }}>{c.unread}</Text>
                </View>
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
      {/* سمت چپ: صفحهٔ چت — کادر نوشتن ثابت */}
      <View style={{ flex: 1, backgroundColor: '#e5ddd5' }}>
        {selectedChat ? (
          <>
            <View style={{ padding: 10, borderBottomWidth: 1, borderBottomColor: '#d1d7db', flexDirection: 'row-reverse', alignItems: 'center', backgroundColor: '#f0f2f5' }}>
              <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#f59e0b', alignItems: 'center', justifyContent: 'center', marginLeft: 8 }}>
                <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 14 }}>{String(selectedChat.name || '?').charAt(0)}</Text>
              </View>
              <Text style={{ color: '#111', fontWeight: 'bold', fontSize: 13 }}>{selectedChat.name}</Text>
            </View>
            <ScrollView
          ref={messagesScrollRef}
          style={{ flex: 1, padding: 10 }}
          nestedScrollEnabled={true}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => {
            try {
              if (__isAtBottomRef.current && messagesScrollRef.current) {
                messagesScrollRef.current.scrollToEnd?.({ animated: true });
              }
            } catch {}
          }}
          onScroll={(e: any) => {
            try {
              const ne = e.nativeEvent;
              const dist = (ne.contentSize?.height || 0) - ((ne.layoutMeasurement?.height || 0) + (ne.contentOffset?.y || 0));
              __isAtBottomRef.current = dist < 100;
              if ((ne.contentOffset?.y || 0) < 50 && messages.length > __visibleCount) {
                set__VisibleCount(__visibleCount + 30);
              }
            } catch {}
          }}
          scrollEventThrottle={100}
        >
              {(() => {
                let __lastDate = '';
                const __out: any[] = [];
                const __sliced = messages.slice(-__visibleCount);
              __sliced.forEach((m: any, i: number) => {
                const __absIdx = Math.max(0, messages.length - __visibleCount) + i;
    if (__absIdx === lastReadIndex && lastReadIndex > 0 && lastReadIndex < messages.length) {
      __out.push(
        <View key={'unread-' + i} onLayout={(e) => { try { (globalThis as any).__unreadDivY = e.nativeEvent.layout.y; } catch {} }} style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 10 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: '#cbd5e1' }} />
          <Text style={{ marginHorizontal: 8, fontSize: 10, color: '#64748b', fontWeight: 'bold' }}>پیام‌های خوانده نشده</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: '#cbd5e1' }} />
        </View>
      );
    }
                  const __d = new Date(Number(m.ts) || Date.now());
                  const __dk = __d.toDateString();
                  if (__dk !== __lastDate) {
                    __lastDate = __dk;
                    let __dl = '';
                    try { __dl = __d.toLocaleDateString('fa-IR', { weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit' }); }
                    catch { __dl = __dk; }
                    __out.push(<View key={'dt-' + i} style={{ alignItems: 'center', marginVertical: 8 }}><View style={{ backgroundColor: 'rgba(0,0,0,0.15)', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10 }}><Text style={{ color: '#111', fontSize: 10, fontWeight: 'bold' }}>{__dl}</Text></View></View>);
                  }
                  let __tl = '';
                  try { __tl = __d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }); }
                  catch { __tl = String(__d.getHours()).padStart(2, '0') + ':' + String(__d.getMinutes()).padStart(2, '0'); }
                  __out.push(
                    <TouchableOpacity key={'m-' + i} activeOpacity={0.8} onLongPress={() => setReplyTarget(m)} delayLongPress={400}
                      style={{ alignSelf: m.from === 'admin' ? 'flex-end' : 'flex-start', backgroundColor: m.from === 'admin' ? '#dcf8c6' : '#ffffff', padding: 8, borderRadius: 8, marginBottom: 6, maxWidth: '75%' }}>
                      {m.replyTo && m.replyTo.text ? (
                        <View style={{ borderRightWidth: 3, borderRightColor: '#0ea5e9', paddingRight: 6, paddingVertical: 2, marginBottom: 4, backgroundColor: 'rgba(14,165,233,0.08)', borderRadius: 4 }}>
                          <Text style={{ color: '#0ea5e9', fontSize: 9, fontWeight: 'bold' }}>{m.replyTo.from === 'admin' ? 'شما' : 'مشتری'}</Text>
                          <Text style={{ color: '#475569', fontSize: 10 }} numberOfLines={2}>{m.replyTo.text}</Text>
                        </View>
                      ) : null}
                      {m.imageUri ? (
                        <TouchableOpacity onPress={() => setZoomUri(m.imageUri)} activeOpacity={0.85}>
                          <Image source={{ uri: m.imageUri }} style={{ width: 200, height: 200, borderRadius: 8, marginBottom: m.text ? 4 : 0 }} resizeMode="contain" />
                          <Text style={{ color: '#64748b', fontSize: 8, textAlign: 'center', marginTop: 2 }}>🔍 برای بزرگ‌نمایی کلیک کنید</Text>
                        </TouchableOpacity>
                      ) : null}
                    {m.mediaUri ? (
                    <View style={{ marginTop: 4 }}>
                      {(m.mediaType === 'voice' || /voice|ogg|mp3|m4a/i.test(String(m.fileType || ''))) ? (
                        <__VoicePlayButton uri={m.mediaUri} />
                      ) : (
                        <Image source={{ uri: m.mediaUri }} style={{ width: 160, height: 120, borderRadius: 6 }} resizeMode="cover" />
                      )}
                    </View>
                  ) : null}
                  {/* [MEDIA_URI_RENDER] */}
                  {__renderMedia(m)}
                      {m.text ? <Text style={{ color: '#111', fontSize: 14 }}>{m.text}</Text> : null}
                      <Text style={{ color: '#64748b', fontSize: 9, textAlign: 'left', marginTop: 3 }}>{__tl}</Text>
                    </TouchableOpacity>
                  );
                });
                return __out;
              })()}
            </ScrollView>
            {replyTarget ? (
              <View style={{ flexDirection: 'row-reverse', alignItems: 'center', padding: 6, backgroundColor: '#e8f2ff', borderTopWidth: 1, borderTopColor: '#cbd5e1' }}>
                <TouchableOpacity onPress={() => setReplyTarget(null)} style={{ paddingHorizontal: 8 }}>
                  <Ionicons name="close-circle" size={18} color="#dc2626" />
                </TouchableOpacity>
                <View style={{ flex: 1, borderRightWidth: 3, borderRightColor: '#0ea5e9', paddingRight: 6 }}>
                  <Text style={{ color: '#0ea5e9', fontSize: 9, fontWeight: 'bold' }}>پاسخ به {replyTarget.from === 'admin' ? 'خودتان' : 'مشتری'}</Text>
                  <Text style={{ color: '#475569', fontSize: 10 }} numberOfLines={1}>{replyTarget.text || (replyTarget.imageUri ? '🖼️ تصویر' : '')}</Text>
                </View>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row-reverse', padding: 8, borderTopWidth: 1, borderTopColor: '#d1d7db', backgroundColor: '#f0f2f5', alignItems: 'center' }}>
              <TouchableOpacity onPress={pickImage} style={{ padding: 8 }}>
                <Ionicons name="image" size={20} color="#64748b" />
              </TouchableOpacity>
              <TouchableOpacity onPress={recording ? stopRecording : startRecording} style={{ padding: 8 }}>
                <Ionicons name={recording ? 'stop-circle' : 'mic'} size={20} color={recording ? '#dc2626' : '#64748b'} />
              </TouchableOpacity>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="پیام..."
                placeholderTextColor="#64748b"
                style={{ flex: 1, padding: 8, borderRadius: 6, backgroundColor: '#fff', color: '#111', fontSize: 11, textAlign: 'right', marginHorizontal: 6, borderWidth: 1, borderColor: '#e2e8f0' }}
              
                onSubmitEditing={sendMessage}
                blurOnSubmit={false}
                returnKeyType="send"
              />
              <TouchableOpacity onPress={sendMessage} style={{ backgroundColor: '#0ea5e9', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 6 }}>
                <Ionicons name="send" size={16} color="#fff" />
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#64748b', fontSize: 12 }}>یک مخاطب را انتخاب کنید</Text>
          </View>
        )}
      </View>
    </View>

    {/* 🔍 زوم تصویر */}
    {zoomUri ? (
      <Modal visible={true} transparent animationType="fade" onRequestClose={() => setZoomUri(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', alignItems: 'center' }}>
          <TouchableOpacity onPress={() => setZoomUri(null)} style={{ position: 'absolute', top: 20, right: 20, padding: 10, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 20, zIndex: 10 }}>
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>
          <Image source={{ uri: zoomUri }} style={{ width: '95%', height: '85%' }} resizeMode="contain" />
        </View>
      </Modal>
    ) : null}
    </>
  );
}
// [MEDIA_RENDER] نمایش media (تصویر/ویس) در چت
// [VOICE_PLAYER] دکمه پخش ویس — expo-av
function __VoicePlayButton({ uri }: { uri: string }) {
  const [playing, setPlaying] = React.useState(false);
  const soundRef = React.useRef<any>(null);
  React.useEffect(() => {
    return () => {
      if (soundRef.current) {
        try { soundRef.current.unloadAsync(); } catch {}
      }
    };
  }, []);
  const togglePlay = async () => {
    try {
      if (Platform.OS === 'web') {
        // در وب/الکترون — از HTML5 Audio استفاده می‌کنیم (سازگارتر با dataUri)
        if ((window as any).__mizanVoiceAudio) {
          try { (window as any).__mizanVoiceAudio.pause(); } catch {}
        }
        const audio = new (window as any).Audio(uri);
        (window as any).__mizanVoiceAudio = audio;
        audio.onended = () => setPlaying(false);
        await audio.play();
        setPlaying(true);
        return;
      }
      // در گوشی — expo-av
      const { Audio } = await import('expo-av');
      if (soundRef.current) {
        if (playing) { await soundRef.current.pauseAsync(); setPlaying(false); }
        else { await soundRef.current.playAsync(); setPlaying(true); }
        return;
      }
      const { sound } = await Audio.Sound.createAsync({ uri }, { shouldPlay: true });
      soundRef.current = sound;
      setPlaying(true);
      sound.setOnPlaybackStatusUpdate((st: any) => {
        if (st.didJustFinish) {
          setPlaying(false);
          try { sound.unloadAsync(); } catch {}
          soundRef.current = null;
        }
      });
    } catch (e: any) { console.log('[VOICE_PLAY_ERR]', e && e.message); }
  };
  return (
    <TouchableOpacity onPress={togglePlay} style={{ flexDirection: 'row-reverse', alignItems: 'center', backgroundColor: '#e0f2fe', padding: 8, borderRadius: 8, marginTop: 4 }}>
      <Ionicons name={playing ? 'pause-circle' : 'play-circle'} size={28} color="#0ea5e9" />
      <Text style={{ color: '#0ea5e9', fontSize: 12, marginRight: 6 }}>{playing ? 'در حال پخش...' : 'پخش ویس'}</Text>
    </TouchableOpacity>
  );
}

function __renderMedia(m: any) {
  try {
    if (!m || !m.hasMedia || !m.mediaUri) return null;
    if (m.mediaType === 'voice') {
      return (
        <View style={{ marginTop: 4, flexDirection: 'row-reverse', alignItems: 'center' }}>
          <Ionicons name="mic" size={16} color="#0ea5e9" />
          <Text style={{ color: '#0ea5e9', fontSize: 10, marginRight: 4 }}>ویس</Text>
        </View>
      );
    }
    if (m.mediaType === 'image') {
      return (
        <Image source={{ uri: m.mediaUri }} style={{ width: 160, height: 120, borderRadius: 6, marginTop: 4 }} resizeMode="cover" />
      );
    }
    return null;
  } catch { return null; }
}
// [BG_NOTIFICATION] اعلان پس‌زمینه — Notification API — در هر تب و پس‌زمینه
  const __playBackgroundNotification = (title: string, body: string) => {
    try {
      // ۱) Notification API — در پس‌زمینه هم کار می‌کند [citation:6]
      if (typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'granted') {
          try {
            new Notification(title, { body, silent: false });
            console.log('[BG_NOTIF] Notification API — sent');
          } catch (e: any) { console.log('[BG_NOTIF_ERR]', e && e.message); }
        } else if (Notification.permission !== 'denied') {
          Notification.requestPermission().then((perm) => {
            if (perm === 'granted') {
              try { new Notification(title, { body, silent: false }); } catch {}
            }
          });
        }
      }
      // ۲) Web Audio API — fallback — با AudioContext از قبل unlocked [citation:4]
      try {
        const g: any = globalThis as any;
        if (g.__mizanAudioCtx && g.__mizanAudioCtx.state === 'running') {
          const ctx = g.__mizanAudioCtx;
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
        }
      } catch {}
    } catch (e: any) { console.log('[BG_NOTIF_ERR]', e && e.message); }
  };

  // [AUDIO_UNLOCK] — unlock AudioContext در اولین تعامل کاربر [citation:4]
  if (typeof window !== 'undefined') {
    const __unlockAudio = () => {
      try {
        const g: any = globalThis as any;
        if (!g.__mizanAudioCtx) {
          const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
          if (AC) {
            g.__mizanAudioCtx = new AC();
            console.log('[AUDIO_UNLOCK] AudioContext created');
          }
        }
        if (g.__mizanAudioCtx && g.__mizanAudioCtx.state === 'suspended') {
          g.__mizanAudioCtx.resume();
        }
        document.removeEventListener('click', __unlockAudio);
        document.removeEventListener('touchstart', __unlockAudio);
      } catch {}
    };
    document.addEventListener('click', __unlockAudio);
    document.addEventListener('touchstart', __unlockAudio);
  }
  