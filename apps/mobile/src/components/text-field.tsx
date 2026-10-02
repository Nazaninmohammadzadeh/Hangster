import { useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget, Radius, Spacing, TypeScale } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type TextFieldProps = Omit<TextInputProps, 'style'> & {
  label: string;
  error?: string | null;
  hint?: string;
  ref?: Ref<TextInput>;
};

/** Labelled input with inline error/hint; password fields get a show/hide toggle. */
export function TextField({
  label,
  error,
  hint,
  secureTextEntry,
  ref,
  ...inputProps
}: TextFieldProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [hidden, setHidden] = useState(true);
  const message = error ?? hint;

  return (
    <View style={styles.container}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <View
        style={[
          styles.inputRow,
          {
            backgroundColor: theme.background,
            borderColor: error ? theme.danger : theme.border,
          },
        ]}>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={message ?? undefined}
          placeholderTextColor={theme.textSecondary}
          secureTextEntry={secureTextEntry && hidden}
          style={[styles.input, { color: theme.text }]}
          {...inputProps}
        />
        {secureTextEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? t('form.showPassword') : t('form.hidePassword')}
            hitSlop={8}
            onPress={() => setHidden((value) => !value)}
            style={styles.toggle}>
            <ThemedText type="smallBold" themeColor="primary">
              {hidden ? t('form.show') : t('form.hide')}
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
      {message ? (
        <ThemedText
          type="caption"
          themeColor={error ? 'danger' : 'textSecondary'}
          accessibilityLiveRegion={error ? 'polite' : 'none'}>
          {message}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.one,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: Radius.md,
    minHeight: MinTouchTarget + 4,
    paddingHorizontal: Spacing.three,
  },
  input: {
    flex: 1,
    paddingVertical: Spacing.two,
    fontSize: TypeScale.body.fontSize,
  },
  toggle: {
    paddingLeft: Spacing.two,
    minHeight: MinTouchTarget,
    justifyContent: 'center',
  },
});
