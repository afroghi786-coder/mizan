// OfflineLoginButton.tsx
import { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView, StyleSheet } from 'react-native';
import OfflineLicenseBox from './OfflineLicenseBox';

export default function OfflineLoginButton({ showToast, onActivated }: any) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TouchableOpacity onPress={() => setOpen(true)} style={s.btn}>
        <Text style={s.btnTxt}>🔑 ورود با لایسنس آفلاین</Text>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={s.overlay}>
          <View style={s.box}>
            <Text style={s.title}>🔑 ورود اضطراری با لایسنس آفلاین</Text>
            <Text style={s.hint}>
              اگر اینترنت ندارید یا سرور در دسترس نیست، کد لایسنس را از پشتیبانی بگیرید و اینجا وارد کنید.
            </Text>
            <ScrollView style={{ maxHeight: 420 }}>
              <OfflineLicenseBox
                showToast={showToast}
                onActivated={() => {
                  setOpen(false);
                  onActivated?.();
                }}
              />
            </ScrollView>
            <TouchableOpacity onPress={() => setOpen(false)} style={s.closeBtn}>
              <Text style={s.closeTxt}>بستن</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  btn: { marginTop: 12, paddingVertical: 12, borderRadius: 10, borderWidth: 1, borderColor: '#7c3aed', alignItems: 'center', backgroundColor: 'transparent' },
  btnTxt: { color: '#a78bfa', fontWeight: 'bold', fontSize: 13 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', padding: 16 },
  box: { backgroundColor: '#0f172a', borderRadius: 14, padding: 16, maxWidth: 480, alignSelf: 'center', width: '100%', borderWidth: 1, borderColor: '#334155' },
  title: { color: '#e2e8f0', fontSize: 15, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 },
  hint: { color: '#94a3b8', fontSize: 11, textAlign: 'right', lineHeight: 17, marginBottom: 12 },
  closeBtn: { marginTop: 12, padding: 10, borderRadius: 8, backgroundColor: '#334155', alignItems: 'center' },
  closeTxt: { color: '#e2e8f0', fontWeight: 'bold' },
});