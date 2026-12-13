import type { ErrorBoundaryProps } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useThemeColors } from '@/theme/useThemeColors';

/**
 * Root error boundary (exported as ErrorBoundary from app/_layout.tsx). Without it a render error in
 * any screen takes down the whole release app; here it shows a retry screen instead. It renders
 * outside every app provider, so it reads only the persisted theme store.
 */
export function AppErrorFallback({ retry }: ErrorBoundaryProps) {
  const colors = useThemeColors();
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Text style={[styles.title, { color: colors.text }]}>화면을 불러오지 못했어요</Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>
        일시적인 문제가 생겼어요. 다시 시도해 주세요.{'\n'}계속되면 앱을 완전히 닫았다가 다시 열어 주세요.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void retry()}
        style={({ pressed }) => [styles.button, { backgroundColor: colors.primary, opacity: pressed ? 0.8 : 1 }]}
      >
        <Text style={styles.buttonText}>다시 시도</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 },
  title: { fontSize: 20, fontWeight: '900', textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  button: { marginTop: 12, borderRadius: 14, paddingHorizontal: 28, paddingVertical: 14 },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
});
