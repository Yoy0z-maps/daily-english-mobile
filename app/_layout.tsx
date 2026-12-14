import { Toast } from "@/ui/Toast";
import { AnalyticsProvider } from "@/analytics/AnalyticsProvider";
import { Stack } from "expo-router";
import { StudyReminderProvider } from "@/notifications/StudyReminderProvider";
import { StatusBar } from "expo-status-bar";

import { AdMobProvider } from "@/ads/AdMobProvider";
import { AuthProvider, useAuth } from "@/auth/AuthProvider";
import { ContentProvider } from "@/content/ContentProvider";
import { ConnectivityGate } from "@/network/ConnectivityGate";
import { useAppStore } from "@/store/useAppStore";
import { LearningSyncProvider } from "@/sync/LearningSyncProvider";
import { useThemeColors } from "@/theme/useThemeColors";

import { initializeKakaoSDK } from "@react-native-kakao/core";

// A render error in any screen shows a retry screen instead of closing the app.
export { AppErrorFallback as ErrorBoundary } from "@/ui/AppErrorFallback";

initializeKakaoSDK("bb53ac5001095de0bcbd0b3a539fbdf0");

function RootNavigator() {
  const colors = useThemeColors();
  const { isReady: isAuthReady, session } = useAuth();
  const hasHydrated = useAppStore((state) => state.hasHydrated);
  const isDarkMode = useAppStore((state) => state.isDarkMode);
  const isAdminMode = useAppStore((state) => state.isAdminMode);
  const hasCompletedOnboarding = useAppStore((state) => state.hasCompletedOnboarding);
  // 로그인하지 않아도 온보딩만 마치면 기기 저장 모드로 학습할 수 있다.
  const canEnterHome =
    isAuthReady &&
    hasHydrated &&
    (session !== null || isAdminMode || hasCompletedOnboarding);
  const canEnterOnboarding = isAuthReady && hasHydrated && !canEnterHome;

  return (
    <AdMobProvider>
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: "900" },
          // iOS는 이전 화면 제목을 뒤로가기 라벨로 쓰는데, 탭 그룹은 제목이 없어 라우트 이름
          // "(tabs)"가 그대로 보였다. 모든 화면에서 화살표만 보이게 한다.
          headerBackButtonDisplayMode: "minimal",
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen
          name="legal/[document]"
          options={{ title: "법적 고지", presentation: "card" }}
        />
        <Stack.Protected guard={canEnterOnboarding}>
          <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={canEnterHome}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="expression/[id]"
            options={{
              title: "Expression",
              presentation: "card",
              headerBackButtonDisplayMode: "minimal",
            }}
          />
          <Stack.Screen
            name="speaking/[id]"
            options={{
              title: "말하기 연습",
              presentation: "card",
              headerBackButtonDisplayMode: "minimal",
            }}
          />
          <Stack.Screen
            name="review"
            options={{
              title: "Review",
              headerBackButtonDisplayMode: "minimal",
              presentation: "card",
            }}
          />
          <Stack.Screen
            name="login"
            options={{ title: "로그인 · 회원가입", presentation: "modal" }}
          />
          <Stack.Screen
            name="wrong-note"
            options={{
              title: "오답노트",
              presentation: "card",
            }}
          />
        </Stack.Protected>
      </Stack>
      <Toast />
      <StatusBar style={isDarkMode ? "light" : "dark"} />
    </AdMobProvider>
  );
}

export default function RootLayout() {
  return (
    <AnalyticsProvider>
      <ConnectivityGate>
        <AuthProvider>
          <ContentProvider>
            <LearningSyncProvider>
              <StudyReminderProvider>
                <RootNavigator />
              </StudyReminderProvider>
            </LearningSyncProvider>
          </ContentProvider>
        </AuthProvider>
      </ConnectivityGate>
    </AnalyticsProvider>
  );
}
