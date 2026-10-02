import { getRequestConfig } from 'next-intl/server';

/**
 * English only for now. Adding a language = adding `messages/<locale>.json`
 * and choosing the locale here (cookie / Accept-Language / route segment).
 */
export const DEFAULT_LOCALE = 'en';

export default getRequestConfig(async () => {
  const locale = DEFAULT_LOCALE;

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
