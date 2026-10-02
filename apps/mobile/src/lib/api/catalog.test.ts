import { catalogApi, quizListPath } from './catalog';

const originalFetch = globalThis.fetch;

function respondWith(body: unknown) {
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  }) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('quizListPath', () => {
  it('leaves out empty filters and the first page', () => {
    expect(quizListPath({})).toBe('/api/quizzes/');
    expect(quizListPath({ q: '   ', category: '' }, 1)).toBe('/api/quizzes/');
  });

  it('encodes every filter and the page', () => {
    expect(
      quizListPath(
        { q: '  space & movies ', category: 'movies', mode: 'classic_quiz', ordering: 'new' },
        3,
      ),
    ).toBe(
      '/api/quizzes/?q=space%20%26%20movies&category=movies&mode=classic_quiz&ordering=new&page=3',
    );
  });
});

describe('catalogApi', () => {
  it('requests a quiz page by its encoded slug without credentials', async () => {
    respondWith({ slug: 'world-capitals' });

    await expect(catalogApi.getQuiz('world-capitals')).resolves.toEqual({ slug: 'world-capitals' });

    const [url, init] = jest.mocked(globalThis.fetch).mock.calls[0];
    expect(url).toMatch(/\/api\/quizzes\/world-capitals\/$/);
    expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('requests the next page of a search', async () => {
    respondWith({ count: 0, next: null, previous: null, results: [] });

    await catalogApi.listQuizzes({ q: 'capitals' }, 2);

    expect(jest.mocked(globalThis.fetch).mock.calls[0][0]).toMatch(
      /\/api\/quizzes\/\?q=capitals&page=2$/,
    );
  });
});
