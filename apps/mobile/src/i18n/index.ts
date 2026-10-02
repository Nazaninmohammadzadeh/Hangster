/**
 * i18n setup. All user-facing strings live in `locales/*.json` and are read
 * through translation keys (`t('home.headline')`). English is the only bundled
 * language for now; adding one = adding a JSON file and a `resources` entry.
 */

import { getLocales } from 'expo-localization';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './locales/en.json';

export const SUPPORTED_LANGUAGES = ['en'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];
export const DEFAULT_LANGUAGE: SupportedLanguage = 'en';

export function detectLanguage(): SupportedLanguage {
  const deviceLanguage = getLocales()[0]?.languageCode ?? DEFAULT_LANGUAGE;
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(deviceLanguage)
    ? (deviceLanguage as SupportedLanguage)
    : DEFAULT_LANGUAGE;
}

const i18n = createInstance();

// initReactI18next registers this instance for every `useTranslation()` call.
void i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: detectLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  interpolation: { escapeValue: false }, // React already escapes output
  returnNull: false,
});

export default i18n;
