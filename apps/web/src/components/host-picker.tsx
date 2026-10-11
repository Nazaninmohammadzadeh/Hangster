'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { gamesApi, roomTokens, type ApiError, type QuizCard } from '@/lib/games';

/** Pick a quiz and open a room that this screen runs (everyone plays on their phone). */
export function HostPicker() {
  const t = useTranslations('host');
  const router = useRouter();
  const [quizzes, setQuizzes] = useState<QuizCard[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    gamesApi
      .liveQuizzes()
      .then(setQuizzes)
      .catch(() => setLoadFailed(true));
  }, []);

  async function host(slug: string) {
    setOpening(slug);
    setError(null);
    try {
      const { player_token, game } = await gamesApi.hostOnScreen(slug);
      roomTokens.set(game.id, player_token);
      router.push(`/room/${game.id}`);
    } catch (failure) {
      const { code, retryAfter } = failure as ApiError;
      setError(
        code === 'network'
          ? t('errors.network')
          : code === 'throttled'
            ? t('errors.throttled', { seconds: retryAfter ?? 60 })
            : t('errors.unexpected'),
      );
      setOpening(null);
    }
  }

  if (loadFailed) {
    return (
      <p role="alert" className="border-danger rounded-xl border-2 px-4 py-3 font-bold">
        {t('errors.network')}
      </p>
    );
  }
  if (!quizzes) {
    return (
      <p role="status" className="text-muted">
        {t('loading')}
      </p>
    );
  }
  if (!quizzes.length) {
    return <p className="text-muted">{t('empty')}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p role="alert" className="border-danger rounded-xl border-2 px-4 py-3 font-bold">
          ✕ {error}
        </p>
      ) : null}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {quizzes.map((quiz) => (
          <li
            key={quiz.slug}
            className="bg-surface border-border flex flex-col gap-3 rounded-3xl border p-5">
            <span
              aria-hidden="true"
              className="flex size-14 items-center justify-center rounded-2xl text-3xl"
              style={{ backgroundColor: quiz.cover.color }}>
              {quiz.cover.emoji}
            </span>
            <span className="flex flex-col">
              <span className="text-lg font-bold">{quiz.title}</span>
              <span className="text-muted text-sm">
                {quiz.category.name} · {t('questions', { count: quiz.question_count })}
              </span>
            </span>
            <button
              type="button"
              disabled={opening !== null}
              aria-busy={opening === quiz.slug}
              aria-label={t('hostButton', { title: quiz.title })}
              onClick={() => void host(quiz.slug)}
              className="bg-primary text-on-primary focus-visible:outline-primary mt-auto min-h-12 rounded-full px-5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60">
              {opening === quiz.slug ? t('hosting') : t('hostShort')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
