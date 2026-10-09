// Web-only font CSS variables (see Fonts.web in constants/theme); a no-op on native.
import '@/global.css';

import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';

import { HeaderCloseButton } from '@/components/header-close-button';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { installApiAuth, restoreSession } from '@/lib/auth/session';
import { AppProviders } from '@/providers/app-providers';

// Keep the splash screen until the stored session has been restored.
void SplashScreen.preventAutoHideAsync();
installApiAuth();

// Deep-linked modals (e.g. /sign-in) open on top of the tabs, never alone.
export const unstable_settings = { anchor: '(tabs)' };

const navigationThemes = {
  light: {
    ...DefaultTheme,
    colors: {
      ...DefaultTheme.colors,
      primary: Colors.light.primary,
      background: Colors.light.background,
      card: Colors.light.background,
      text: Colors.light.text,
      border: Colors.light.border,
    },
  },
  dark: {
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      primary: Colors.dark.primary,
      background: Colors.dark.background,
      card: Colors.dark.background,
      text: Colors.dark.text,
      border: Colors.dark.border,
    },
  },
};

const modal = (title: string) =>
  ({
    presentation: 'modal',
    headerShown: true,
    title,
    headerLeft: Platform.OS === 'ios' ? () => <HeaderCloseButton /> : undefined,
  }) as const;

// Pushed on top of the tabs with a back button; screens set their own title.
const detail = { headerShown: true, title: '', headerBackButtonDisplayMode: 'minimal' } as const;

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const { t } = useTranslation();

  useEffect(() => {
    void restoreSession().finally(() => SplashScreen.hideAsync());
  }, []);

  return (
    <AppProviders>
      <ThemeProvider
        value={colorScheme === 'dark' ? navigationThemes.dark : navigationThemes.light}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="sign-in" options={modal(t('auth.signIn.title'))} />
          <Stack.Screen name="sign-up" options={modal(t('auth.signUp.title'))} />
          <Stack.Screen name="forgot-password" options={modal(t('auth.forgot.title'))} />
          <Stack.Screen name="edit-profile" options={modal(t('profile.editTitle'))} />
          <Stack.Screen name="join" options={modal(t('room.joinTitle'))} />
          <Stack.Screen name="host/[slug]" options={modal(t('room.hostTitle'))} />
          <Stack.Screen name="quiz/[slug]" options={detail} />
          <Stack.Screen name="category/[slug]" options={detail} />
          {/* Full screen; leaving by back keeps the game resumable, ✕ quits it. */}
          <Stack.Screen name="play/[id]" options={{ gestureEnabled: false }} />
        </Stack>
        <StatusBar style="auto" />
      </ThemeProvider>
    </AppProviders>
  );
}
