/**
 * Hangster design tokens: colors (light/dark), spacing, radius and type scale.
 * Components must use these tokens instead of hardcoded values so the visual
 * language stays consistent as the app grows.
 */

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#14121A',
    textSecondary: '#5F5B6B',
    background: '#FFFFFF',
    backgroundElement: '#F4F2F7',
    backgroundSelected: '#E9E5F0',
    border: '#E3DFEA',
    // Brand coral: 4.7:1 contrast with white text (WCAG AA).
    primary: '#D92D55',
    onPrimary: '#FFFFFF',
    accent: '#B86E00',
    success: '#12804A',
    warning: '#A35F00',
    danger: '#C9302F',
  },
  dark: {
    text: '#F7F5FA',
    textSecondary: '#ABA6B8',
    background: '#0F0D14',
    backgroundElement: '#1C1924',
    backgroundSelected: '#2A2633',
    border: '#2F2B39',
    primary: '#FF6B8A',
    onPrimary: '#1A0B10',
    accent: '#FFB224',
    success: '#3DD68C',
    warning: '#FFB224',
    danger: '#FF6369',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

export const TypeScale = {
  display: { fontSize: 36, lineHeight: 42, fontWeight: 800 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: 700 },
  subtitle: { fontSize: 20, lineHeight: 26, fontWeight: 700 },
  body: { fontSize: 16, lineHeight: 24, fontWeight: 500 },
  small: { fontSize: 14, lineHeight: 20, fontWeight: 500 },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: 500 },
} as const;

/** Minimum touch target (Android 48dp / iOS 44pt) — use the larger value. */
export const MinTouchTarget = 48;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
