/**
 * Localized wording for catalog data. The API sends English names and stable
 * slugs/codes; the app owns the wording (category names fall back to the API's).
 */

import type { TFunction } from 'i18next';

import type { CategoryRef, GameMode, QuizDetail } from '@/lib/api/catalog';

export function modeLabel(t: TFunction, mode: GameMode): string {
  return t(`modes.${mode}`);
}

export function categoryLabel(t: TFunction, category: CategoryRef): string {
  return t(`categories.${category.slug}`, { defaultValue: category.name });
}

/** "~3 min": time limits added up, rounded, at least one minute. */
export function durationLabel(t: TFunction, seconds: number): string {
  return t('quiz.duration', { count: Math.max(1, Math.round(seconds / 60)) });
}

export function playersLabel(
  t: TFunction,
  quiz: Pick<QuizDetail, 'is_solo_playable' | 'min_players'>,
): string {
  return quiz.is_solo_playable
    ? t('quiz.players.solo')
    : t('quiz.players.group', { count: quiz.min_players });
}
