import { registerRootComponent } from 'expo';
import { View, Text, Image, Alert, Platform } from 'react-native';
import AdminScreen from './admin-panel/AdminScreen';

function AdminApp() {
  const showToast = (msg: string) => {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') (window as any).alert(msg);
    } else {
      Alert.alert('میزان ادمین', String(msg || ''));
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#0f172a' }}>
      <View style={{ padding: 16, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#1e293b' }}>
        <Image source={require('./assets/icon.png')} style={{ width: 48, height: 48, marginBottom: 6 }} resizeMode="contain" />
        <Text style={{ color: '#fff', fontSize: 16, fontWeight: 'bold' }}>پنل ادمین میزان</Text>
      </View>
      <AdminScreen showToast={showToast} />
    </View>
  );
}

registerRootComponent(AdminApp);