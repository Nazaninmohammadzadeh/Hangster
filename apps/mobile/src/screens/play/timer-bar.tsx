import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const WARNING_MS = 5_000;

type TimerBarProps = {
  remainingMs: number;
  timeLimitSeconds: number;
};

/** Countdown for the open question (display only — the server decides when time is up). */
export function TimerBar({ remainingMs, timeLimitSeconds }: TimerBarProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const limitMs = timeLimitSeconds * 1000;
  const left = Math.min(remainingMs, limitMs);
  const seconds = Math.ceil(left / 1000);
  const color = left <= WARNING_MS ? theme.danger : theme.primary;

  return (
    <View
      accessible
      accessibilityLabel={t('play.secondsLeft', { count: seconds })}
      style={styles.row}>
      <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
        <View
          style={[styles.fill, { backgroundColor: color, width: `${(left / limitMs) * 100}%` }]}
        />
      </View>
      <ThemedText type="defaultBold" style={[styles.seconds, { color }]}>
        {seconds}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  track: {
    flex: 1,
    height: 10,
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: Radius.pill,
  },
  seconds: {
    minWidth: 28,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
