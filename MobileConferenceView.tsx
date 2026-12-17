import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Linking, TouchableOpacity } from 'react-native';
import { WebView } from 'react-native-webview';

export default function MobileConferenceView() {
  const webUrl = 'https://mizan-app-df6.pages.dev';

  return (
    <View style={styles.container}>
      <WebView
        source={{ uri: webUrl }}
        style={styles.webview}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback={true}
        startInLoadingState={true}
        renderLoading={() => (
          <View style={styles.loading}>
            <ActivityIndicator size="large" color="#7c3aed" />
            <Text style={styles.loadingText}>در حال بارگذاری...</Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0f1e' },
  webview: { flex: 1 },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0a0f1e' },
  loadingText: { color: '#e2e8f0', fontSize: 14, marginTop: 12 },
});
