'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, type FormEvent } from 'react';

import { gamesApi, roomTokens, type ApiError, type Avatar } from '@/lib/games';

const KNOWN_ERRORS = new Set([
  'room_not_found',
  'room_full',
  'game_already_started',
  'nickname_taken',
]);
const MAX_NICKNAME = 30;

/** Join a friend's room from the browser: code → name → avatar. */
export function JoinForm({ initialCode = '' }: { initialCode?: string }) {
  const t = useTranslations('join');
  const router = useRouter();
  const id = useId();
  const [code, setCode] = useState(initialCode.replace(/\D/g, '').slice(0, 6));
  const [nickname, setNickname] = useState('');
  const [avatars, setAvatars] = useState<Avatar[]>([]);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ code?: string; nickname?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    gamesApi
      .listAvatars()
      .then(setAvatars)
      .catch(() => setAvatars([])); // the server picks one when none is chosen
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = nickname.split(/\s+/).filter(Boolean).join(' ');
    const next: typeof errors = {};
    if (!/^\d{6}$/.test(code)) next.code = t('errors.code');
    if (!name || name.length > MAX_NICKNAME) next.nickname = t('errors.nickname');
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    try {
      const { player_token, game } = await gamesApi.joinRoom(code, name, avatar);
      roomTokens.set(game.id, player_token);
      router.push(`/room/${game.id}`);
    } catch (error) {
      const failure = error as ApiError;
      if (failure.code === 'nickname_taken') {
        setErrors({ nickname: t('errors.nickname_taken') });
      } else if (KNOWN_ERRORS.has(failure.code)) {
        setFormError(t(`errors.${failure.code}`));
      } else if (failure.code === 'throttled') {
        setFormError(t('errors.throttled', { seconds: failure.retryAfter ?? 60 }));
      } else if (failure.code === 'network') {
        setFormError(t('errors.network'));
      } else {
        setFormError(t('errors.unexpected'));
      }
      setSubmitting(false);
    }
  }

  const inputClass =
    'border-border bg-background focus-visible:outline-primary min-h-12 rounded-xl border-2 px-4 focus-visible:outline-2 aria-invalid:border-[var(--danger)]';

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <p className="text-muted">{t('intro')}</p>
      {formError ? (
        <p role="alert" className="border-danger rounded-xl border-2 px-4 py-3 text-sm font-bold">
          ✕ {formError}
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-code`} className="text-sm font-bold">
          {t('code')}
        </label>
        <input
          id={`${id}-code`}
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          aria-invalid={Boolean(errors.code)}
          aria-describedby={errors.code ? `${id}-code-error` : undefined}
          className={`${inputClass} text-2xl font-extrabold tracking-[0.4em]`}
        />
        {errors.code ? (
          <p id={`${id}-code-error`} className="text-danger text-sm">
            {errors.code}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-name`} className="text-sm font-bold">
          {t('nickname')}
        </label>
        <input
          id={`${id}-name`}
          autoComplete="nickname"
          maxLength={40}
          value={nickname}
          onChange={(event) => setNickname(event.target.value)}
          aria-invalid={Boolean(errors.nickname)}
          aria-describedby={errors.nickname ? `${id}-name-error` : undefined}
          className={inputClass}
        />
        {errors.nickname ? (
          <p id={`${id}-name-error`} className="text-danger text-sm">
            {errors.nickname}
          </p>
        ) : null}
      </div>

      {avatars.length ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-bold">{t('avatar')}</legend>
          <div role="radiogroup" aria-label={t('avatar')} className="flex flex-wrap gap-2">
            {avatars.map((item) => (
              <button
                key={item.key}
                type="button"
                role="radio"
                aria-checked={avatar === item.key}
                aria-label={item.key}
                onClick={() => setAvatar(item.key)}
                className="focus-visible:outline-primary flex size-14 items-center justify-center rounded-full border-[3px] border-transparent text-2xl focus-visible:outline-2 aria-checked:border-[var(--primary)]"
                style={{ backgroundColor: item.color }}>
                <span aria-hidden="true">{item.emoji}</span>
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        aria-busy={submitting}
        className="bg-primary text-on-primary focus-visible:outline-primary min-h-12 rounded-full px-6 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60">
        {submitting ? t('joining') : t('submit')}
      </button>
    </form>
  );
}
