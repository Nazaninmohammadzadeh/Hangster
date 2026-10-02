import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Me } from '@/lib/api/auth';
import { useAuthStore } from '@/lib/auth/auth-store';
import { signOut } from '@/lib/auth/session';

export function Profile() {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const theme = useTheme();

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
        <ScrollView contentContainerStyle={styles.content}>
          {status === 'restoring' ? (
            <ActivityIndicator color={theme.primary} style={styles.loader} />
          ) : status === 'signedIn' && user ? (
            <SignedIn user={user} />
          ) : (
            <Guest />
          )}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function Guest() {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <Card style={styles.centered} testID="profile-guest">
      <Avatar avatar={null} size={88} />
      <ThemedText type="subtitle" accessibilityRole="header" style={styles.textCenter}>
        {t('profile.guest.title')}
      </ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.textCenter}>
        {t('profile.guest.description')}
      </ThemedText>
      <View style={styles.actions}>
        <Button label={t('profile.guest.signUp')} onPress={() => router.push('/sign-up')} />
        <Button
          label={t('profile.guest.signIn')}
          variant="secondary"
          onPress={() => router.push('/sign-in')}
        />
      </View>
    </Card>
  );
}

function SignedIn({ user }: { user: Me }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const memberSince = new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric',
    month: 'long',
  }).format(new Date(user.date_joined));

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <Card style={styles.centered} testID="profile-signed-in">
      <Avatar avatar={user.avatar} size={96} />
      <View style={styles.identity}>
        <ThemedText type="title" accessibilityRole="header" style={styles.textCenter}>
          {user.display_name}
        </ThemedText>
        <ThemedText type="defaultBold" themeColor="textSecondary">
          @{user.username}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {user.email}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary">
          {t('profile.memberSince', { date: memberSince })}
        </ThemedText>
      </View>
      <View style={styles.actions}>
        <Button
          label={t('profile.edit')}
          variant="secondary"
          onPress={() => router.push('/edit-profile')}
        />
        <Button
          label={t('profile.signOut')}
          variant="secondary"
          loading={signingOut}
          onPress={handleSignOut}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  loader: {
    marginTop: Spacing.six,
  },
  centered: {
    alignItems: 'center',
  },
  identity: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  textCenter: {
    textAlign: 'center',
  },
  actions: {
    alignSelf: 'stretch',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
});
