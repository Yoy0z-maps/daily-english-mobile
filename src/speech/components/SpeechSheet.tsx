import type { PropsWithChildren, ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AppTheme } from '@/theme/colors';
import { useThemeColors } from '@/theme/useThemeColors';

type SpeechSheetProps = PropsWithChildren<{
  visible: boolean;
  onClose: () => void;
  /** Buttons pinned under the scrolling content (UI_SPEC 4.6). */
  footer?: ReactNode;
  /** Whether tapping outside or the back button closes it (off while saving consent). */
  dismissible?: boolean;
}>;

/** Modal bottom sheet in the style of SaveToCategoryModal, max 85% of the screen. */
export const SpeechSheet = ({ visible, onClose, footer, dismissible = true, children }: SpeechSheetProps) => {
  const colors = useThemeColors();
  const styles = createStyles(colors);
  const insets = useSafeAreaInsets();
  const close = () => {
    if (dismissible) onClose();
  };

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={close} statusBarTranslucent>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="닫기" accessibilityRole="button" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <View style={styles.handle} />
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      bottom: 0,
      left: 0,
      position: 'absolute',
      right: 0,
      top: 0
    },
    footer: {
      gap: 8,
      paddingTop: 14
    },
    handle: {
      alignSelf: 'center',
      backgroundColor: colors.border,
      borderRadius: 999,
      height: 5,
      marginBottom: 16,
      width: 42
    },
    overlay: {
      backgroundColor: 'rgba(0,0,0,0.38)',
      flex: 1,
      justifyContent: 'flex-end'
    },
    scroll: {
      flexGrow: 0
    },
    scrollContent: {
      paddingBottom: 4
    },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: 34,
      borderTopRightRadius: 34,
      maxHeight: '85%',
      paddingHorizontal: 22,
      paddingTop: 22
    }
  });
