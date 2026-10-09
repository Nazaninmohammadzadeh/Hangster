/** Catalog payloads for automated tests (shapes match docs/api.md). Never used by the app. */

import type { Category, Page, QuizCard, QuizDetail } from './catalog';

export const geography: Category = {
  slug: 'geography',
  name: 'Geography',
  emoji: '🌍',
  color: '#0EA5E9',
  description: 'Countries, capitals and the world map.',
  quiz_count: 1,
};

export const party: Category = {
  slug: 'party',
  name: 'Party',
  emoji: '🎉',
  color: '#EC4899',
  description: 'Icebreakers and votes for game night.',
  quiz_count: 2,
};

export function quizCard(overrides: Partial<QuizCard> = {}): QuizCard {
  return {
    id: `id-${overrides.slug ?? 'world-capitals'}`,
    slug: 'world-capitals',
    title: 'World Capitals',
    game_mode: 'classic_quiz',
    language: 'en',
    category: { slug: 'geography', name: 'Geography', emoji: '🌍', color: '#0EA5E9' },
    cover: { emoji: '🗺️', color: '#0EA5E9', image_url: '' },
    question_count: 10,
    play_count: 0,
    is_official: true,
    author: null,
    ...overrides,
  };
}

export function quizDetail(overrides: Partial<QuizDetail> = {}): QuizDetail {
  return {
    ...quizCard(overrides),
    description: 'Name the capital city of each country.',
    like_count: 0,
    estimated_duration_seconds: 200,
    is_social: false,
    is_solo_playable: true,
    is_live_playable: true,
    min_players: 1,
    status: 'published',
    visibility: 'public',
    is_owner: false,
    published_at: '2026-10-02T12:00:00Z',
    ...overrides,
  };
}

export function page<T>(results: T[], next: string | null = null, count = results.length): Page<T> {
  return { count, next, previous: null, results };
}
