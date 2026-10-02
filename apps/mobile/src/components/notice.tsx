import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type NoticeProps = {
  tone: 'error' | 'success' | 'info';
  message: string;
};

const TONE: Record<NoticeProps['tone'], { symbol: string; color: ThemeColor }> = {
  error: { symbol: '✕', color: 'danger' },
  success: { symbol: '✓', color: 'success' },
  info: { symbol: 'i', color: 'textSecondary' },
};

/** Form-level message; symbol + text so meaning never depends on color alone. */
export function Notice({ tone, message }: NoticeProps) {
  const theme = useTheme();
  const { symbol, color } = TONE[tone];

  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : 'text'}
      accessibilityLiveRegion="polite"
      style={[styles.box, { borderColor: theme[color], backgroundColor: theme.background }]}>
      <ThemedText type="defaultBold" themeColor={color}>
        {symbol}
      </ThemedText>
      <ThemedText type="small" style={styles.text}>
        {message}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'flex-start',
    borderWidth: 1.5,
    borderRadius: Radius.md,
    padding: Spacing.three,
  },
  text: {
    flex: 1,
  },
});
