/**
 * Quiz catalog: discovery feed, categories, search and quiz pages (docs/api.md).
 * Read-only and public — no auth needed. Answers are never part of these payloads.
 */

import type { Avatar } from './auth';
import { apiRequest } from './client';

/** Mirrors the backend registry (apps/quizzes/modes.py). */
export const GAME_MODES = [
  'classic_quiz',
  'true_false',
  'this_or_that',
  'would_you_rather',
  'most_likely_to',
  'who_knows_me',
  'couple_match',
] as const;
export type GameMode = (typeof GAME_MODES)[number];

export const QUIZ_ORDERINGS = ['trending', 'popular', 'new'] as const;
export type QuizOrdering = (typeof QUIZ_ORDERINGS)[number];

export type CategoryRef = { slug: string; name: string; emoji: string; color: string };
export type Category = CategoryRef & { description: string; quiz_count: number };

export type QuizCover = { emoji: string; color: string; image_url: string };
export type QuizAuthor = { username: string; display_name: string; avatar: Avatar };

/** Compact quiz for lists and shelves. */
export type QuizCard = {
  id: string;
  slug: string;
  title: string;
  game_mode: GameMode;
  language: string;
  category: CategoryRef;
  cover: QuizCover;
  question_count: number;
  play_count: number;
  is_official: boolean;
  /** Null for official Hangster content. */
  author: QuizAuthor | null;
};

export type QuizDetail = QuizCard & {
  description: string;
  like_count: number;
  estimated_duration_seconds: number;
  is_social: boolean;
  is_solo_playable: boolean;
  /** Can be played in a live room already (each mode gets live play in its own phase). */
  is_live_playable: boolean;
  min_players: number;
  status: 'draft' | 'published' | 'archived';
  visibility: 'public' | 'unlisted' | 'private';
  is_owner: boolean;
  published_at: string | null;
};

export type DiscoverFeed = {
  featured: QuizCard[];
  party: QuizCard[];
  /** Only quizzes that were actually played; empty until people play. */
  trending: QuizCard[];
  new: QuizCard[];
  categories: Category[];
};

export type Page<T> = { count: number; next: string | null; previous: string | null; results: T[] };

export type QuizFilters = {
  q?: string;
  category?: string;
  mode?: GameMode;
  language?: string;
  ordering?: QuizOrdering;
};

/** GET /api/quizzes/ path; empty filters are left out. */
export function quizListPath(filters: QuizFilters, page = 1): string {
  const params: [string, string | undefined][] = [
    ['q', filters.q?.trim()],
    ['category', filters.category],
    ['mode', filters.mode],
    ['language', filters.language],
    ['ordering', filters.ordering],
    ['page', page > 1 ? String(page) : undefined],
  ];
  const query = params
    .filter((param): param is [string, string] => Boolean(param[1]))
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
  return query ? `/api/quizzes/?${query}` : '/api/quizzes/';
}

export const catalogApi = {
  async discover(signal?: AbortSignal): Promise<DiscoverFeed> {
    const { data } = await apiRequest<DiscoverFeed>('/api/discover/', { signal });
    return data;
  },

  async categories(signal?: AbortSignal): Promise<Category[]> {
    const { data } = await apiRequest<Category[]>('/api/categories/', { signal });
    return data;
  },

  async listQuizzes(filters: QuizFilters, page = 1, signal?: AbortSignal): Promise<Page<QuizCard>> {
    const { data } = await apiRequest<Page<QuizCard>>(quizListPath(filters, page), { signal });
    return data;
  },

  async getQuiz(slug: string, signal?: AbortSignal): Promise<QuizDetail> {
    const { data } = await apiRequest<QuizDetail>(`/api/quizzes/${encodeURIComponent(slug)}/`, {
      signal,
    });
    return data;
  },
};
