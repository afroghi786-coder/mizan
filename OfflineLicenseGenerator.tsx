import { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import nacl from 'tweetnacl';
import * as Crypto from 'expo-crypto';
import { decodeBase64, encodeBase64, decodeUTF8 } from 'tweetnacl-util';

const PREFIX = 'MIZAN-LIC-v1.';

function cleanB64(s: string) {
  return String(s || '')
    .replace(/-----BEGIN[^-]+-----/g, '')
    .replace(/-----END[^-]+-----/g, '')
    .replace(/^SECRET_KEY_B64\s*=\s*/i, '')
    .replace(/[^A-Za-z0-9+/=]/g, '');
}

export default function OfflineLicenseGenerator({ showToast }: any) {
  const [secretKey, setSecretKey] = useState('');
  const [email, setEmail] = useState('');
  const [customer, setCustomer] = useState('');
  const [days, setDays] = useState('30');
  const [plan, setPlan] = useState('pro');
  const [result, setResult] = useState('');

  const generate = async () => {
    try {
      if (!secretKey.trim()) return showToast?.('کلید خصوصی الزامی است', true);
      if (!email.trim()) return showToast?.('ایمیل حساب الزامی است', true);
      if (!customer.trim()) return showToast?.('نام مشتری الزامی است', true);
      const d = Number(days) || 30;
      if (d <= 0 || d > 3650) return showToast?.('مدت نامعتبر', true);

      const normEmail = String(email).trim().toLowerCase();
      const emailHash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, normEmail);

      const payload: any = {
        license_id: 'lic_' + Date.now(),
        email_hash: emailHash,
        customer: customer.trim(),
        plan: plan.trim() || 'pro',
        issued_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + d * 86400000).toISOString(),
        version: 1,
      };

      const secretBytes = decodeBase64(cleanB64(secretKey));
      if (secretBytes.length !== 64) {
        return showToast?.('طول کلید خصوصی نامعتبر است (باید ۶۴ بایت باشد)', true);
      }
      const kp = nacl.sign.keyPair.fromSecretKey(secretBytes);
      const payloadBytes = decodeUTF8(JSON.stringify(payload));
      const sig = nacl.sign.detached(payloadBytes, kp.secretKey);

      const code = PREFIX + encodeBase64(payloadBytes) + '.' + encodeBase64(sig);
      setResult(code);
      showToast?.('✅ کد لایسنس ساخته شد');
    } catch (e: any) {
      showToast?.(e?.message || 'خطا در تولید لایسنس', true);
    }
  };

  return (
    <ScrollView style={s.wrap} contentContainerStyle={{ padding: 16 }}>
      <Text style={s.title}>🔐 تولید لایسنس اضطراری (آفلاین)</Text>
      <Text style={s.warn}>⚠️ کلید خصوصی فقط در همان لحظه استفاده می‌شود و ذخیره نمی‌شود.</Text>

      <Text style={s.lbl}>کلید خصوصی (SECRET_KEY_B64)</Text>
      <TextInput value={secretKey} onChangeText={setSecretKey} placeholder="..." multiline style={s.inputSecret} placeholderTextColor="#64748b" />

      <Text style={s.lbl}>ایمیل حساب</Text>
      <TextInput value={email} onChangeText={setEmail} placeholder="user@example.com" style={s.input} placeholderTextColor="#64748b" autoCapitalize="none" keyboardType="email-address" />

      <Text style={s.lbl}>نام مشتری</Text>
      <TextInput value={customer} onChangeText={setCustomer} placeholder="مثلاً: احمد رضایی" style={s.input} placeholderTextColor="#64748b" />

      <View style={{ flexDirection: 'row-reverse', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={s.lbl}>مدت (روز)</Text>
          <TextInput value={days} onChangeText={setDays} keyboardType="numeric" style={s.input} placeholderTextColor="#64748b" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.lbl}>پلن</Text>
          <TextInput value={plan} onChangeText={setPlan} style={s.input} placeholderTextColor="#64748b" />
        </View>
      </View>

      <TouchableOpacity onPress={generate} style={s.btn}>
        <Text style={s.btnTxt}>🔑 تولید کد لایسنس</Text>
      </TouchableOpacity>

      {result ? (
        <View style={s.resultBox}>
          <Text style={s.resultLbl}>کد لایسنس (برای مشتری بفرست):</Text>
          <TextInput value={result} editable={false} multiline selectTextOnFocus style={s.resultInput} />
          <TouchableOpacity onPress={() => { try { require('expo-clipboard').setStringAsync(result); showToast?.('کپی شد'); } catch { showToast?.('کپی دستی', true); } }} style={s.copyBtn}>
            <Text style={s.btnTxt}>📋 کپی</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#0f172a' },
  title: { color: '#e2e8f0', fontSize: 16, fontWeight: 'bold', marginBottom: 8, textAlign: 'right' },
  warn: { color: '#fbbf24', fontSize: 11, marginBottom: 16, textAlign: 'right', lineHeight: 16 },
  lbl: { color: '#94a3b8', fontSize: 11, marginTop: 10, marginBottom: 4, textAlign: 'right' },
  input: { backgroundColor: '#1e293b', color: '#e2e8f0', borderWidth: 1, borderColor: '#475569', borderRadius: 8, padding: 10, fontSize: 12, textAlign: 'right' },
  inputSecret: { backgroundColor: '#1e293b', color: '#fca5a5', borderWidth: 1, borderColor: '#7f1d1d', borderRadius: 8, padding: 10, fontSize: 10, minHeight: 70, textAlignVertical: 'top' },
  btn: { backgroundColor: '#7c3aed', padding: 14, borderRadius: 8, marginTop: 16, alignItems: 'center' },
  btnTxt: { color: '#fff', fontWeight: 'bold', fontSize: 13 },
  resultBox: { marginTop: 16, padding: 12, backgroundColor: '#1e293b', borderRadius: 8, borderWidth: 1, borderColor: '#334155' },
  resultLbl: { color: '#e2e8f0', fontSize: 11, fontWeight: 'bold', marginBottom: 6, textAlign: 'right' },
  resultInput: { backgroundColor: '#0f172a', color: '#86efac', borderWidth: 1, borderColor: '#14532d', borderRadius: 6, padding: 8, fontSize: 10, minHeight: 90, textAlignVertical: 'top' },
  copyBtn: { backgroundColor: '#059669', padding: 10, borderRadius: 6, marginTop: 8, alignItems: 'center' },
});
