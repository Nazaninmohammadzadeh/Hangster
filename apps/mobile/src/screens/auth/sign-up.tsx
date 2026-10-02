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
import { signUp } from '@/lib/auth/session';
import { closeModal } from '@/lib/navigation';
import {
  displayNameError,
  emailError,
  newPasswordError,
  normalizeDisplayName,
  usernameError,
} from '@/lib/validation';

type Field = 'email' | 'username' | 'display_name' | 'password';
type Errors = Partial<Record<Field, string>>;

export function SignUp() {
  const { t } = useTranslation();
  const router = useRouter();
  const usernameRef = useRef<TextInput>(null);
  const displayNameRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const codes: Record<Field, string | null> = {
      email: emailError(email),
      username: usernameError(username),
      display_name: displayNameError(displayName, { optional: true }),
      password: newPasswordError(password),
    };
    const nextErrors: Errors = {};
    for (const [field, code] of Object.entries(codes)) {
      if (code) {
        nextErrors[field as Field] =
          field === 'email' && code === 'invalid'
            ? t('errors.fields.email.invalid')
            : t(`errors.codes.${code}`);
      }
    }
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length) {
      return;
    }

    setSubmitting(true);
    try {
      const name = normalizeDisplayName(displayName);
      await signUp({
        email: email.trim(),
        username: username.trim(),
        password,
        ...(name ? { display_name: name } : {}),
      });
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
    <FormLayout subtitle={t('auth.signUp.subtitle')}>
      {formError ? <Notice tone="error" message={formError} /> : null}
      <TextField
        label={t('auth.signUp.email')}
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => usernameRef.current?.focus()}
      />
      <TextField
        ref={usernameRef}
        label={t('auth.signUp.username')}
        hint={t('auth.signUp.usernameHint')}
        value={username}
        onChangeText={setUsername}
        error={errors.username}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username-new"
        textContentType="username"
        maxLength={20}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => displayNameRef.current?.focus()}
      />
      <TextField
        ref={displayNameRef}
        label={t('auth.signUp.displayName')}
        hint={t('auth.signUp.displayNameHint')}
        value={displayName}
        onChangeText={setDisplayName}
        error={errors.display_name}
        autoComplete="nickname"
        textContentType="nickname"
        maxLength={40}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <TextField
        ref={passwordRef}
        label={t('auth.signUp.password')}
        hint={t('auth.signUp.passwordHint')}
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Button label={t('auth.signUp.submit')} loading={submitting} onPress={submit} />
      <View style={styles.switchRow}>
        <ThemedText type="small" themeColor="textSecondary">
          {t('auth.signUp.haveAccount')}
        </ThemedText>
        <TextLink label={t('auth.signUp.signIn')} onPress={() => router.replace('/sign-in')} />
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
