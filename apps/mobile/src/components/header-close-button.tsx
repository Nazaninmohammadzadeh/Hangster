import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget } from '@/constants/theme';
import { closeModal } from '@/lib/navigation';

/** iOS modal sheets have no back button; this gives VoiceOver users an explicit way out. */
export function HeaderCloseButton() {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={8}
      onPress={() => closeModal(router)}
      style={{ minHeight: MinTouchTarget, justifyContent: 'center' }}>
      <ThemedText type="defaultBold" themeColor="primary">
        {t('common.close')}
      </ThemedText>
    </Pressable>
  );
}
