import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { FormLayout } from '@/components/form-layout';
import { Notice } from '@/components/notice';
import { TextField } from '@/components/text-field';
import { authApi } from '@/lib/api/auth';
import { describeError, fieldErrorMessages } from '@/lib/api/error-messages';
import { closeModal } from '@/lib/navigation';
import { emailError } from '@/lib/validation';

export function ForgotPassword() {
  const { t } = useTranslation();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const code = emailError(email);
    setError(
      code ? t(code === 'invalid' ? 'errors.fields.email.invalid' : `errors.codes.${code}`) : null,
    );
    setFormError(null);
    if (code) {
      return;
    }

    setSubmitting(true);
    try {
      await authApi.requestPasswordReset(email.trim());
      setSentTo(email.trim());
    } catch (requestError) {
      const fields = fieldErrorMessages(requestError, t);
      setError(fields.email ?? null);
      if (!fields.email) {
        setFormError(describeError(requestError, t));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (sentTo) {
    return (
      <FormLayout>
        <Notice tone="success" message={t('auth.forgot.sent', { email: sentTo })} />
        <Button
          label={t('auth.forgot.back')}
          variant="secondary"
          onPress={() => closeModal(router)}
        />
      </FormLayout>
    );
  }

  return (
    <FormLayout subtitle={t('auth.forgot.subtitle')}>
      {formError ? <Notice tone="error" message={formError} /> : null}
      <TextField
        label={t('auth.forgot.email')}
        value={email}
        onChangeText={setEmail}
        error={error}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={submit}
      />
      <Button label={t('auth.forgot.submit')} loading={submitting} onPress={submit} />
    </FormLayout>
  );
}
