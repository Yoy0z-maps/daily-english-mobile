import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { AppTheme } from '@/theme/colors';
import { useThemeColors } from '@/theme/useThemeColors';

import { assessCopy } from '../copy';
import { SpeechSheet } from './SpeechSheet';

type ConsentSheetProps = {
  visible: boolean;
  isSaving: boolean;
  onAgree: () => void;
  /** The "decline" button: logged as speech_consent_result { agreed: false }. */
  onDecline: () => void;
  /** Backdrop, back button or leaving for the privacy policy: closes without an answer. */
  onDismiss: () => void;
};

/** Voice data consent (D-14, UI_SPEC 4.6). No checkbox: tapping "agree" is the explicit act. */
export const ConsentSheet = ({ visible, isSaving, onAgree, onDecline, onDismiss }: ConsentSheetProps) => {
  const colors = useThemeColors();
  const styles = createStyles(colors);
  const copy = assessCopy.consent;

  const openPrivacy = () => {
    onDismiss();
    router.push({ pathname: '/legal/[document]', params: { document: 'privacy' } });
  };

  return (
    <SpeechSheet
      visible={visible}
      onClose={onDismiss}
      dismissible={!isSaving}
      footer={
        <>
          <Pressable
            style={[styles.agreeButton, isSaving && styles.disabled]}
            disabled={isSaving}
            accessibilityRole="button"
            onPress={onAgree}
          >
            {isSaving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.agreeText}>{copy.agree}</Text>}
          </Pressable>
          <Pressable style={styles.declineButton} disabled={isSaving} accessibilityRole="button" onPress={onDecline}>
            <Text style={styles.declineText}>{copy.decline}</Text>
          </Pressable>
        </>
      }
    >
      <Text style={styles.title} accessibilityRole="header">
        {copy.sheetTitle}
      </Text>
      <Text style={styles.intro}>{copy.sheetIntro}</Text>
      <View style={styles.table}>
        {copy.items.map((item) => (
          <View key={item.label} style={styles.row}>
            <Text style={styles.label}>{item.label}</Text>
            <Text style={styles.body}>{item.body}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.note}>{copy.revokeNote}</Text>
      <Pressable accessibilityRole="link" hitSlop={8} onPress={openPrivacy}>
        <Text style={styles.link}>{copy.privacyLink}</Text>
      </Pressable>
    </SpeechSheet>
  );
};

const createStyles = (colors: AppTheme) =>
  StyleSheet.create({
    agreeButton: {
      alignItems: 'center',
      backgroundColor: colors.primary,
      borderRadius: 18,
      justifyContent: 'center',
      minHeight: 52,
      paddingVertical: 14
    },
    agreeText: {
      color: '#FFFFFF',
      fontSize: 16,
      fontWeight: '900'
    },
    body: {
      color: colors.text,
      flex: 1,
      fontSize: 14,
      fontWeight: '600',
      lineHeight: 21
    },
    declineButton: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44
    },
    declineText: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '800'
    },
    disabled: {
      opacity: 0.7
    },
    intro: {
      color: colors.textMuted,
      fontSize: 14,
      fontWeight: '700',
      lineHeight: 21,
      marginTop: 6
    },
    label: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '900',
      width: 84
    },
    link: {
      color: colors.primary,
      fontSize: 14,
      fontWeight: '800',
      marginTop: 10,
      textDecorationLine: 'underline'
    },
    note: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
      lineHeight: 19,
      marginTop: 14
    },
    row: {
      borderTopColor: colors.border,
      borderTopWidth: 1,
      flexDirection: 'row',
      gap: 10,
      paddingVertical: 12
    },
    table: {
      borderBottomColor: colors.border,
      borderBottomWidth: 1,
      marginTop: 16
    },
    title: {
      color: colors.text,
      fontSize: 22,
      fontWeight: '900',
      letterSpacing: -0.5
    }
  });
