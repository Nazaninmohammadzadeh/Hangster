import { Platform, StyleSheet, Text, type TextProps } from 'react-native';

import { Fonts, ThemeColor, TypeScale } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ThemedTextProps = TextProps & {
  type?:
    | 'display'
    | 'title'
    | 'subtitle'
    | 'default'
    | 'defaultBold'
    | 'small'
    | 'smallBold'
    | 'caption'
    | 'code';
  themeColor?: ThemeColor;
};

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();

  return <Text style={[{ color: theme[themeColor ?? 'text'] }, styles[type], style]} {...rest} />;
}

const styles = StyleSheet.create({
  display: TypeScale.display,
  title: TypeScale.title,
  subtitle: TypeScale.subtitle,
  default: TypeScale.body,
  defaultBold: { ...TypeScale.body, fontWeight: 700 },
  small: TypeScale.small,
  smallBold: { ...TypeScale.small, fontWeight: 700 },
  caption: TypeScale.caption,
  code: {
    fontFamily: Fonts.mono,
    fontWeight: Platform.select({ android: 700 }) ?? 500,
    fontSize: 12,
  },
});
