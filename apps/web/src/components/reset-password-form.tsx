'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';

import { getApiUrl } from '@/lib/config';

const MIN_PASSWORD_LENGTH = 8;
const KNOWN_PASSWORD_CODES = new Set([
  'password_too_short',
  'password_too_common',
  'password_entirely_numeric',
  'password_too_similar',
]);

type Props = { uid: string; token: string };
type FieldErrors = { password?: string; confirm?: string };
type ApiErrorBody = {
  error?: {
    code?: string;
    message?: string;
    retry_after?: number;
    fields?: Record<string, { code: string; message: string }[]>;
  };
};

export function ResetPasswordForm({ uid, token }: Props) {
  const t = useTranslations('resetPassword');
  const id = useId();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [linkInvalid, setLinkInvalid] = useState(!uid || !token);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  if (linkInvalid) {
    return (
      <div role="alert" className="border-danger flex flex-col gap-2 rounded-2xl border-2 p-5">
        <p className="font-bold">✕ {t('invalidLink')}</p>
        <p className="text-muted text-sm">{t('invalidLinkHint')}</p>
      </div>
    );
  }

  if (done) {
    return (
      <div role="status" className="border-success flex flex-col gap-2 rounded-2xl border-2 p-5">
        <p className="font-bold">✓ {t('success')}</p>
        <p className="text-muted text-sm">{t('successHint')}</p>
      </div>
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: FieldErrors = {};
    if (password.length < MIN_PASSWORD_LENGTH) {
      next.password = t('errors.password_too_short');
    }
    if (confirm !== password) {
      next.confirm = t('errors.mismatch');
    }
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length) {
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(`${getApiUrl()}/api/auth/password-reset/confirm/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ uid, token, new_password: password }),
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 204) {
        setDone(true);
        return;
      }
      const body = (await response.json().catch(() => null)) as ApiErrorBody | null;
      const error = body?.error;
      const passwordError = error?.fields?.new_password?.[0];
      if (error?.code === 'invalid_token') {
        setLinkInvalid(true);
      } else if (passwordError) {
        setErrors({
          password: KNOWN_PASSWORD_CODES.has(passwordError.code)
            ? t(`errors.${passwordError.code}`)
            : passwordError.message,
        });
      } else if (error?.code === 'throttled') {
        setFormError(t('errors.throttled', { seconds: error.retry_after ?? 60 }));
      } else {
        setFormError(t('errors.unexpected'));
      }
    } catch {
      setFormError(t('errors.network'));
    } finally {
      setSubmitting(false);
    }
  }

  const passwordErrorId = `${id}-password-error`;
  const confirmErrorId = `${id}-confirm-error`;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <p className="text-muted">{t('intro')}</p>
      {formError ? (
        <p role="alert" className="border-danger rounded-xl border-2 px-4 py-3 text-sm font-bold">
          ✕ {formError}
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-password`} className="text-sm font-bold">
          {t('newPassword')}
        </label>
        <input
          id={`${id}-password`}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={Boolean(errors.password)}
          aria-describedby={errors.password ? passwordErrorId : `${id}-password-hint`}
          className="border-border bg-background focus-visible:outline-primary min-h-12 rounded-xl border-2 px-4 focus-visible:outline-2 aria-invalid:border-[var(--danger)]"
        />
        {errors.password ? (
          <p id={passwordErrorId} className="text-danger text-sm">
            {errors.password}
          </p>
        ) : (
          <p id={`${id}-password-hint`} className="text-muted text-sm">
            {t('hint')}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-confirm`} className="text-sm font-bold">
          {t('confirmPassword')}
        </label>
        <input
          id={`${id}-confirm`}
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          aria-invalid={Boolean(errors.confirm)}
          aria-describedby={errors.confirm ? confirmErrorId : undefined}
          className="border-border bg-background focus-visible:outline-primary min-h-12 rounded-xl border-2 px-4 focus-visible:outline-2 aria-invalid:border-[var(--danger)]"
        />
        {errors.confirm ? (
          <p id={confirmErrorId} className="text-danger text-sm">
            {errors.confirm}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={submitting}
        aria-busy={submitting}
        className="bg-primary text-on-primary focus-visible:outline-primary min-h-12 rounded-full px-6 font-bold transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60">
        {submitting ? t('saving') : t('submit')}
      </button>
    </form>
  );
}
