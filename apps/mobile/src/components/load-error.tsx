import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { describeError } from '@/lib/api/error-messages';

type LoadErrorProps = {
  error: unknown;
  onRetry: () => void;
};

/** Inline "couldn't load" message with a retry button, for lists and screens. */
export function LoadError({ error, onRetry }: LoadErrorProps) {
  const { t } = useTranslation();

  return (
    <View accessibilityRole="alert" style={styles.container}>
      <ThemedText themeColor="textSecondary" style={styles.message}>
        {describeError(error, t)}
      </ThemedText>
      <Button label={t('common.retry')} variant="secondary" onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.four,
  },
  message: {
    textAlign: 'center',
  },
});
