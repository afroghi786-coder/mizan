import { useState, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { verifyOfflineLicense, getCurrentEmail } from './lib.license.offline';

export default function OfflineLicenseBox({ showToast, onActivated }: any) {
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    (async () => {
      try { const em = await getCurrentEmail(); if (em) setEmail(em); } catch {}
    })();
  }, []);

  const activate = async () => {
    if (!code.trim()) return showToast?.('لطفاً کد لایسنس را وارد کنید', true);
    if (!email.trim()) return showToast?.('لطفاً ایمیل حساب را وارد کنید', true);
    setLoading(true);
    const r = await verifyOfflineLicense(code.trim(), email.trim());
    setLoading(false);
    if (r.valid) {
      showToast?.('✅ لایسنس آفلاین فعال شد');
      onActivated?.();
    } else {
      showToast?.(r.reason || 'لایسنس نامعتبر است', true);
    }
  };

  return (
    <View style={s.box}>
      <Text style={s.title}>🔑 فعال‌سازی با لایسنس آفلاین</Text>
      <Text style={s.hint}>کد لایسنس را از ادمین بگیرید. لایسنس به ایمیل حساب شما قفل است.</Text>
      <Text style={s.lbl}>ایمیل حساب</Text>
      <TextInput value={email} onChangeText={setEmail} placeholder="user@example.com" style={s.input} placeholderTextColor="#64748b" autoCapitalize="none" keyboardType="email-address" />
      <Text style={s.lbl}>کد لایسنس</Text>
      <TextInput value={code} onChangeText={setCode} placeholder="MIZAN-LIC-v1..." multiline style={[s.input, { minHeight: 70, textAlignVertical: 'top' }]} placeholderTextColor="#64748b" />
      <TouchableOpacity onPress={activate} disabled={loading} style={[s.btn, loading && { opacity: 0.6 }]}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>فعال‌سازی لایسنس</Text>}
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  box: { marginTop: 12, padding: 14, backgroundColor: '#1e293b', borderRadius: 10, borderWidth: 1, borderColor: '#334155', width: '100%' },
  title: { color: '#e2e8f0', fontSize: 13, fontWeight: 'bold', marginBottom: 6, textAlign: 'right' },
  hint: { color: '#94a3b8', fontSize: 11, marginBottom: 10, textAlign: 'right', lineHeight: 16 },
  lbl: { color: '#94a3b8', fontSize: 11, marginTop: 6, marginBottom: 4, textAlign: 'right' },
  input: { backgroundColor: '#0f172a', color: '#e2e8f0', borderWidth: 1, borderColor: '#475569', borderRadius: 8, padding: 10, fontSize: 11, textAlign: 'right' },
  btn: { backgroundColor: '#7c3aed', padding: 12, borderRadius: 8, marginTop: 10, alignItems: 'center' },
  btnTxt: { color: '#fff', fontWeight: 'bold', fontSize: 13 },
});
