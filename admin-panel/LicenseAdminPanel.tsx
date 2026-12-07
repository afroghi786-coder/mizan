import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { supabaseAdmin as supabase } from '../lib.supabase.admin';

export default function LicenseAdminPanel({ showToast }: any) {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('licenses')
        .select('*')
        .order('started_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      setList(Array.isArray(data) ? data : []);
    } catch (e: any) {
      showToast?.(e?.message || 'خطا در دریافت لایسنس‌ها', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const setStatus = async (row: any, status: string) => {
    try {
      const userId = row?.user_id;
      if (!userId) return showToast?.('user_id ندارد', true);
      const { error } = await supabase.from('licenses').update({ status }).eq('user_id', userId);
      if (error) throw error;
      showToast?.(status === 'suspended' ? '⛔ لایسنس معلق شد' : '✅ لایسنس فعال شد');
      await load();
    } catch (e: any) {
      showToast?.(e?.message || 'خطا در تغییر وضعیت', true);
    }
  };

  const confirmSuspend = (row: any) => {
    Alert.alert('تعلیق لایسنس', 'مطمئنی می‌خواهی این لایسنس را معلق کنی؟', [
      { text: 'انصراف', style: 'cancel' },
      { text: 'تعلیق', style: 'destructive', onPress: () => setStatus(row, 'suspended') },
    ]);
  };

  const filtered = list.filter((x) => {
    const t = (q || '').trim().toLowerCase();
    if (!t) return true;
    return String(x.user_id || '').toLowerCase().includes(t) || String(x.plan || '').toLowerCase().includes(t);
  });

  return (
    <ScrollView style={s.wrap} contentContainerStyle={{ padding: 16 }}>
      <Text style={s.title}>🛡️ مدیریت لایسنس‌ها</Text>
      <Text style={s.hint}>جستجو با user_id یا پلن. تعلیق فوری روی آنلاین اثر می‌گذارد.</Text>

      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder="جستجو..."
        style={s.input}
        placeholderTextColor="#64748b"
      />

      <TouchableOpacity onPress={load} style={s.btnAlt} disabled={loading}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>🔄 بروزرسانی</Text>}
      </TouchableOpacity>

      {filtered.length === 0 ? (
        <Text style={s.empty}>موردی یافت نشد.</Text>
      ) : filtered.map((row) => (
        <View key={String(row.user_id || row.id)} style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.rowTitle}>👤 {String(row.user_id || '—')}</Text>
            <Text style={s.rowSub}>وضعیت: {String(row.status || '—')} | پلن: {String(row.plan || '—')}</Text>
            <Text style={s.rowSub}>انقضا: {String(row.expires_at || '—').slice(0, 10)}</Text>
          </View>
          {String(row.status) === 'suspended' ? (
            <TouchableOpacity onPress={() => setStatus(row, 'active')} style={[s.btnSmall, { backgroundColor: '#059669' }]}>
              <Text style={s.btnTxt}>فعال‌سازی</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={() => confirmSuspend(row)} style={[s.btnSmall, { backgroundColor: '#dc2626' }]}>
              <Text style={s.btnTxt}>تعلیق</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#0f172a' },
  title: { color: '#e2e8f0', fontSize: 16, fontWeight: 'bold', marginBottom: 6, textAlign: 'right' },
  hint: { color: '#94a3b8', fontSize: 11, marginBottom: 10, textAlign: 'right' },
  input: { backgroundColor: '#1e293b', color: '#e2e8f0', borderWidth: 1, borderColor: '#475569', borderRadius: 8, padding: 10, fontSize: 12, textAlign: 'right', marginBottom: 8 },
  btnAlt: { backgroundColor: '#334155', padding: 10, borderRadius: 8, alignItems: 'center', marginBottom: 12 },
  btnTxt: { color: '#fff', fontWeight: 'bold', fontSize: 12 },
  empty: { color: '#94a3b8', fontSize: 12, textAlign: 'center', marginTop: 20 },
  row: { backgroundColor: '#1e293b', borderRadius: 10, padding: 12, marginBottom: 10, flexDirection: 'row-reverse', alignItems: 'center', gap: 10 },
  rowTitle: { color: '#e2e8f0', fontSize: 11, fontWeight: 'bold', textAlign: 'right' },
  rowSub: { color: '#94a3b8', fontSize: 10, marginTop: 2, textAlign: 'right' },
  btnSmall: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: 6 },
});
