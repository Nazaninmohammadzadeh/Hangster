import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type TextInput } from 'react-native';

import { Button } from '@/components/button';
import { FormLayout } from '@/components/form-layout';
import { Notice } from '@/components/notice';
import { TextField } from '@/components/text-field';
import { TextLink } from '@/components/text-link';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { describeError, fieldErrorMessages } from '@/lib/api/error-messages';
import { signIn } from '@/lib/auth/session';
import { closeModal } from '@/lib/navigation';
import { requiredError } from '@/lib/validation';

type Errors = Partial<Record<'identifier' | 'password', string>>;

export function SignIn() {
  const { t } = useTranslation();
  const router = useRouter();
  const passwordRef = useRef<TextInput>(null);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const codes = { identifier: requiredError(identifier), password: requiredError(password) };
    const nextErrors: Errors = {};
    for (const [field, code] of Object.entries(codes)) {
      if (code) {
        nextErrors[field as keyof Errors] = t(`errors.codes.${code}`);
      }
    }
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length) {
      return;
    }

    setSubmitting(true);
    try {
      await signIn(identifier.trim(), password);
      closeModal(router);
    } catch (error) {
      const fields = fieldErrorMessages(error, t);
      setErrors(fields);
      if (!Object.keys(fields).length) {
        setFormError(describeError(error, t));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormLayout subtitle={t('auth.signIn.subtitle')}>
      {formError ? <Notice tone="error" message={formError} /> : null}
      <TextField
        label={t('auth.signIn.identifier')}
        value={identifier}
        onChangeText={setIdentifier}
        error={errors.identifier}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        submitBehavior="submit"
      />
      <TextField
        ref={passwordRef}
        label={t('auth.signIn.password')}
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <TextLink label={t('auth.signIn.forgot')} onPress={() => router.push('/forgot-password')} />
      <Button label={t('auth.signIn.submit')} loading={submitting} onPress={submit} />
      <View style={styles.switchRow}>
        <ThemedText type="small" themeColor="textSecondary">
          {t('auth.signIn.noAccount')}
        </ThemedText>
        <TextLink
          label={t('auth.signIn.createAccount')}
          onPress={() => router.replace('/sign-up')}
        />
      </View>
    </FormLayout>
  );
}

const styles = StyleSheet.create({
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
});
