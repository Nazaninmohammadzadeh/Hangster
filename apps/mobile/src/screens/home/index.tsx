import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { SystemStatus } from '@/components/system-status';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { SHOW_DIAGNOSTICS } from '@/config/env';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuthStore } from '@/lib/auth/auth-store';

export function Home() {
  const { t } = useTranslation();
  const user = useAuthStore((state) => state.user);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.hero}>
            <ThemedText type="defaultBold" themeColor="textSecondary">
              {user ? t('home.greetingNamed', { name: user.display_name }) : t('home.greeting')}
            </ThemedText>
            <ThemedText type="display" accessibilityRole="header">
              {t('home.headline')}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('home.comingSoon')}
            </ThemedText>
          </View>

          {SHOW_DIAGNOSTICS ? <SystemStatus /> : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.four,
  },
  hero: {
    gap: Spacing.two,
  },
});
