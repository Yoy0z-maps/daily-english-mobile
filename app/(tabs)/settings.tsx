import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, SafeAreaView, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import {
  needsAppleRevocation,
  requestAppleAuthorizationCode,
  signOutSocialSession
} from '@/auth/socialAuth';
import { StreakCard } from '@/components/StreakCard';
import { requestReminderPermission, supportsStudyReminders } from '@/notifications/studyReminders';
import { supabase } from '@/lib/supabase';
import { revokeSpeechConsent } from '@/speech/assessment';
import { speechCopy } from '@/speech/copy';
import { useSpeechQuotaOnFocus } from '@/speech/useSpeechQuotaOnFocus';
import { useStopAudioOnBlur } from '@/speech/useStopAudioOnBlur';
import { VoicePreferenceRow } from '@/speech/components/VoicePreferenceRow';
import { useAppStore } from '@/store/useAppStore';
import { openFeedbackPage, openStoreReviewPage } from '@/support/appReview';
import { useLearningSync } from '@/sync/LearningSyncProvider';
import { deleteCurrentAccount } from '@/sync/learningSync';
import type { AppTheme } from '@/theme/colors';
import { useThemeColors } from '@/theme/useThemeColors';
import { logAnalyticsEvent } from '@/analytics/AnalyticsProvider';
import { showToast } from '@/ui/Toast';

// expo-apple-authentication rejects with code ERR_REQUEST_CANCELED when the user closes the sheet.
const isCancellation = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  typeof error.code === 'string' &&
  error.code.toUpperCase().includes('CANCEL');

const PROVIDER_LABELS: Record<string, string> = {
  apple: 'Apple',
  google: 'Google',
  kakao: '카카오'
};

const getProviderSummary = (session: ReturnType<typeof useAuth>['session']) => {
  if (!session) {
    return '로그인하지 않음';
  }

  const metadataProviders = session.user.app_metadata.providers;
  const providers = Array.isArray(metadataProviders)
    ? metadataProviders.filter((provider): provider is string => typeof provider === 'string')
    : typeof session.user.app_metadata.provider === 'string'
      ? [session.user.app_metadata.provider]
      : [];

  return providers.map((provider) => PROVIDER_LABELS[provider] ?? provider).join(', ') || '소셜 로그인';
};

export default function SettingsScreen() {
  const colors = useThemeColors();
  const styles = createStyles(colors);
  useStopAudioOnBlur();
  const { session } = useAuth();
  const { status: syncStatus, errorMessage: syncErrorMessage, lastSyncedAt, syncNow } = useLearningSync();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [isRevokingConsent, setIsRevokingConsent] = useState(false);
  const { quota: speechQuota, userId: speechUserId } = useSpeechQuotaOnFocus();
  // const isPremium = useAppStore((state) => state.isPremium); // TODO: 멤버십 UI 재활성화 시 주석 해제
  const isDarkMode = useAppStore((state) => state.isDarkMode);
  const notificationsEnabled = useAppStore((state) => state.notificationsEnabled);
  const streak = useAppStore((state) => state.streak);
  const longestStreak = useAppStore((state) => state.longestStreak);
  const totalCompleted = useAppStore((state) => state.totalCompleted);
  const toggleDarkMode = useAppStore((state) => state.toggleDarkMode);
  const setNotificationsEnabled = useAppStore((state) => state.setNotificationsEnabled);
  const [isRequestingNotifications, setIsRequestingNotifications] = useState(false);
  const clearUserSession = useAppStore((state) => state.clearUserSession);
  const isAdminMode = useAppStore((state) => state.isAdminMode);
  const providerSummary = getProviderSummary(session);
  const syncStatusLabel = !session
    ? '이 기기에만 저장 중'
    : syncStatus === 'syncing'
      ? '동기화 중…'
      : syncStatus === 'synced'
        ? '동기화됨'
        : syncStatus === 'error'
          ? '동기화 필요'
          : '대기 중';

  const handleNotificationsChange = async (enabled: boolean) => {
    if (!enabled) { setNotificationsEnabled(false); return; }
    setIsRequestingNotifications(true);
    try {
      if (await requestReminderPermission()) {
        setNotificationsEnabled(true);
      } else {
        setNotificationsEnabled(false);
        Alert.alert('알림 권한이 필요해요', '기기 설정에서 오늘의 문장 알림을 허용한 뒤 다시 켜 주세요.', [
          { text: '닫기', style: 'cancel' },
          { text: '설정 열기', onPress: () => { void Linking.openSettings(); } }
        ]);
      }
    } catch {
      Alert.alert('알림 설정 실패', '알림 권한을 확인하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setIsRequestingNotifications(false);
    }
  };

  const handleSyncPress = () => {
    // 로그인하지 않은 사용자는 로그인/회원가입 후 기기 기록을 계정으로 옮겨 동기화한다.
    if (!session) {
      router.push('/login');
      return;
    }

    void syncNow();
  };

  const handleOpenLink = (open: () => Promise<unknown>) => {
    void open().catch(() => {
      Alert.alert('페이지를 열지 못했어요', '잠시 후 다시 시도해 주세요.');
    });
  };

  const handleSignOut = () => {
    Alert.alert('로그아웃', '로그아웃하면 이 기기에 남은 계정의 학습 기록이 지워져요. 기록은 계정에 안전하게 보관됩니다.', [
      { text: '취소', style: 'cancel' },
      {
        text: '로그아웃',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setIsSigningOut(true);

            try {
              await signOutSocialSession(session);
              clearUserSession();
              router.replace('/');
            } catch (error) {
              const message = error instanceof Error ? error.message : '로그아웃에 실패했습니다.';
              Alert.alert('로그아웃 실패', message);
            } finally {
              setIsSigningOut(false);
            }
          })();
        }
      }
    ]);
  };

  const handleRevokeConsent = () => {
    if (!speechUserId) return;
    Alert.alert(speechCopy.settings.consentRevokeTitle, speechCopy.settings.consentRevokeBody, [
      { text: speechCopy.settings.consentRevokeCancel, style: 'cancel' },
      {
        text: speechCopy.settings.consentRevokeConfirm,
        style: 'destructive',
        onPress: () => {
          setIsRevokingConsent(true);
          revokeSpeechConsent(speechUserId)
            .then(() => {
              logAnalyticsEvent('speech_consent_revoke');
              showToast(speechCopy.settings.consentRevoked);
            })
            .catch(() => showToast(speechCopy.settings.consentRevokeFailed))
            .finally(() => setIsRevokingConsent(false));
        }
      }
    ]);
  };

  const handleDeleteAccount = () => {
    // 앱스토어 심사용 데모 계정은 공용 계정이라 실수로라도 영구 삭제되면 안 되므로 별도 안내만 하고 막는다.
    if (isAdminMode) {
      Alert.alert('심사용 계정', '심사용 데모 계정은 삭제할 수 없습니다.');
      return;
    }

    const revokeApple = needsAppleRevocation(session);

    Alert.alert(
      '회원탈퇴하기',
      '계정과 학습 기록, 저장 문장, 오답 기록, 발음 평가 기록이 모두 영구 삭제됩니다. 이 작업은 되돌릴 수 없습니다.' +
        (revokeApple ? '\n\nApple 로그인 연결도 함께 해제하기 위해 Apple 확인 창이 열려요.' : ''),
      [
        { text: '취소', style: 'cancel' },
        {
          text: '영구 삭제',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setIsDeletingAccount(true);

              try {
                // DEC-33: 취소하면 탈퇴하지 않는다. 그 밖의 Apple 오류로 탈퇴가 막히지 않게 코드 없이 진행한다.
                let appleAuthorizationCode: string | undefined;

                if (revokeApple) {
                  try {
                    appleAuthorizationCode = await requestAppleAuthorizationCode();
                  } catch (error) {
                    if (isCancellation(error)) {
                      Alert.alert('회원탈퇴를 멈췄어요', 'Apple 확인이 끝나지 않아 계정을 그대로 두었어요.');
                      return;
                    }
                  }
                }

                await deleteCurrentAccount(appleAuthorizationCode);
                await supabase.auth.signOut({ scope: 'local' });
                clearUserSession();
                router.replace('/');
              } catch (error) {
                Alert.alert(
                  '회원탈퇴 실패',
                  error instanceof Error ? error.message : '계정을 삭제하지 못했습니다.'
                );
              } finally {
                setIsDeletingAccount(false);
              }
            })();
          }
        }
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.kicker}>Settings</Text>
          <Text style={styles.title}>내 학습 설정</Text>
          <Text style={styles.subtitle}>학습 리듬과 앱 환경을 가볍게 관리해요.</Text>
        </View>

        <StreakCard
          streak={streak}
          longestStreak={longestStreak}
          completedCount={totalCompleted}
        />

        {/* TODO: 멤버십 UI 재활성화 시 주석 해제
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Membership</Text>
          <Text style={styles.settingTitle}>{isPremium ? '프리미엄 사용 중' : '무료 플랜 사용 중'}</Text>
          <Text style={styles.settingDescription}>
            멤버십 상태는 서버에서 확인하며 이 기기에서 임의로 변경하지 않습니다.
          </Text>
        </View>
        */}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Preferences</Text>
          <View style={styles.settingRow}>
            <View style={styles.settingTextGroup}>
              <Text style={styles.settingTitle}>Dark Mode</Text>
              <Text style={styles.settingDescription}>앱 카드 UI를 다크 톤으로 전환합니다.</Text>
            </View>
            <Switch
              value={isDarkMode}
              onValueChange={toggleDarkMode}
              trackColor={{ false: colors.border, true: colors.primarySoft }}
              thumbColor={isDarkMode ? colors.primary : '#FFFFFF'}
            />
          </View>
          <View style={styles.settingRow}>
            <View style={styles.settingTextGroup}>
              <Text style={styles.settingTitle}>학습 알림</Text>
              <Text style={styles.settingDescription}>{supportsStudyReminders ? '오늘 문장을 완료하지 않았다면 매일 저녁 8시에 알려드려요. (기기 시간 기준)' : '학습 알림은 iOS·Android 앱에서 사용할 수 있어요.'}</Text>
            </View>
            <Switch
              value={notificationsEnabled}
              onValueChange={(value) => { void handleNotificationsChange(value); }}
              disabled={!supportsStudyReminders || isRequestingNotifications}
              trackColor={{ false: colors.border, true: colors.primarySoft }}
              thumbColor={notificationsEnabled ? colors.primary : '#FFFFFF'}
            />
          </View>
          <VoicePreferenceRow />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Account</Text>
          <View style={styles.accountSummary}>
            <Text style={styles.accountLabel}>계정</Text>
            <Text style={styles.accountValue}>
              {session ? `${providerSummary} · ${session.user.email ?? '이메일 미제공'}` : '로그인 없이 사용 중'}
            </Text>
            {session ? (
              <Text style={styles.accountId}>UID {session.user.id}</Text>
            ) : (
              <Text style={styles.accountId}>
                학습 기록이 이 기기에만 저장돼요. 앱을 삭제하거나 기기를 바꾸면 기록이 사라질 수 있어요.
              </Text>
            )}
          </View>
          <View style={styles.syncSummary}>
            <View style={styles.syncTextGroup}>
              <Text style={styles.accountLabel}>학습 데이터</Text>
              <Text style={styles.accountValue}>{syncStatusLabel}</Text>
              {session && lastSyncedAt ? (
                <Text style={styles.accountId}>
                  마지막 동기화 {new Date(lastSyncedAt).toLocaleString('ko-KR')}
                </Text>
              ) : null}
              {session && syncErrorMessage ? <Text style={styles.syncError}>{syncErrorMessage}</Text> : null}
            </View>
            <Pressable
              style={styles.syncButton}
              disabled={Boolean(session) && syncStatus === 'syncing'}
              accessibilityRole="button"
              onPress={handleSyncPress}
            >
              <Text style={styles.syncButtonText}>{session ? '지금 동기화' : '동기화 진행하기'}</Text>
            </Pressable>
          </View>
          {session ? (
            <View style={styles.syncSummary}>
              <View style={styles.syncTextGroup}>
                <Text style={styles.accountLabel}>{speechCopy.settings.consentTitle}</Text>
                <Text style={styles.accountValue}>
                  {speechQuota?.consent_granted && speechQuota.consent_agreed_at
                    ? speechCopy.settings.consentAgreed(
                        new Date(speechQuota.consent_agreed_at).toLocaleDateString('ko-KR', {
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric'
                        })
                      )
                    : speechQuota
                      ? speechCopy.settings.consentNotAgreed
                      : '—'}
                </Text>
                <Text style={styles.accountId}>{speechCopy.settings.consentDescription}</Text>
              </View>
              {speechQuota?.consent_granted ? (
                <Pressable
                  style={styles.syncButton}
                  disabled={isRevokingConsent}
                  accessibilityRole="button"
                  onPress={handleRevokeConsent}
                >
                  <Text style={styles.syncButtonText}>{speechCopy.settings.consentRevoke}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {session ? (
            <>
              <Pressable style={styles.menuRow} disabled={isSigningOut} onPress={handleSignOut}>
                <Text style={styles.menuText}>{isSigningOut ? '로그아웃 중…' : '로그아웃'}</Text>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
              <Pressable
                style={styles.menuRow}
                disabled={isDeletingAccount}
                onPress={handleDeleteAccount}
              >
                <Text style={[styles.menuText, styles.dangerText]}>
                  {isDeletingAccount ? '회원탈퇴 처리 중…' : '회원탈퇴하기'}
                </Text>
                <Text style={[styles.chevron, styles.dangerText]}>›</Text>
              </Pressable>
            </>
          ) : (
            <Pressable style={styles.menuRow} onPress={() => router.push('/login')}>
              <Text style={styles.menuText}>로그인 · 회원가입</Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Support</Text>
          <Pressable style={styles.menuRow} onPress={() => handleOpenLink(openStoreReviewPage)}>
            <Text style={styles.menuText}>리뷰 작성하기</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
          <Pressable style={styles.menuRow} onPress={() => handleOpenLink(openFeedbackPage)}>
            <Text style={styles.menuText}>피드백 보내기</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Legal</Text>
          <Pressable
            style={styles.menuRow}
            onPress={() =>
              router.push({ pathname: '/legal/[document]', params: { document: 'privacy' } })
            }
          >
            <Text style={styles.menuText}>개인정보처리방침</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
          <Pressable
            style={styles.menuRow}
            onPress={() =>
              router.push({ pathname: '/legal/[document]', params: { document: 'terms' } })
            }
          >
            <Text style={styles.menuText}>이용약관</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppTheme) =>
  StyleSheet.create({
    accountLabel: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '800'
    },
    accountId: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
      marginTop: 6
    },
    accountSummary: {
      borderTopColor: colors.border,
      borderTopWidth: 1,
      paddingVertical: 14
    },
    accountValue: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '900',
      marginTop: 4
    },
    syncButton: {
      backgroundColor: colors.primarySoft,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 10
    },
    syncButtonText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '900'
    },
    syncError: {
      color: colors.danger,
      fontSize: 11,
      fontWeight: '700',
      marginTop: 6
    },
    syncSummary: {
      alignItems: 'center',
      borderTopColor: colors.border,
      borderTopWidth: 1,
      flexDirection: 'row',
      gap: 12,
      paddingVertical: 14
    },
    syncTextGroup: {
      flex: 1
    },
    chevron: {
      color: colors.textMuted,
      fontSize: 24,
      fontWeight: '700'
    },
    content: {
      gap: 16,
      padding: 20,
      paddingBottom: 36
    },
    dangerText: {
      color: colors.danger
    },
    header: {
      marginBottom: 2,
      marginTop: 2
    },
    kicker: {
      color: colors.primary,
      fontSize: 13,
      fontWeight: '900',
      letterSpacing: 0.8,
      textTransform: 'uppercase'
    },
    menuRow: {
      alignItems: 'center',
      borderTopColor: colors.border,
      borderTopWidth: 1,
      flexDirection: 'row',
      justifyContent: 'space-between',
      minHeight: 52,
      paddingVertical: 13
    },
    menuText: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '900'
    },
    safeArea: {
      backgroundColor: colors.background,
      flex: 1
    },
    section: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: 24,
      borderWidth: 1,
      paddingHorizontal: 18,
      paddingTop: 16
    },
    sectionTitle: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '900',
      marginBottom: 2
    },
    settingDescription: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '700',
      lineHeight: 19,
      marginTop: 4
    },
    settingRow: {
      alignItems: 'center',
      borderTopColor: colors.border,
      borderTopWidth: 1,
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 15
    },
    settingTextGroup: {
      flex: 1,
      paddingRight: 16
    },
    settingTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '900'
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: 15,
      fontWeight: '700',
      lineHeight: 23,
      marginTop: 6
    },
    title: {
      color: colors.text,
      fontSize: 32,
      fontWeight: '900',
      letterSpacing: -0.9,
      marginTop: 4
    }
  });
