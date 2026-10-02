/**
 * Dynamic app config layered on top of app.json.
 *
 * APP_VARIANT (set per EAS build profile in eas.json) gives each variant its
 * own name and application id, so the development, preview and production
 * apps can be installed side by side on the same phone.
 *
 * Note: `eas init` cannot write into a dynamic config. Put the EAS project id
 * in app.json → expo.extra.eas.projectId; it is preserved below via `config`.
 */

import type { ConfigContext, ExpoConfig } from 'expo/config';

type AppVariant = 'development' | 'preview' | 'production';

// Reverse-DNS id; change before the first store submission if you own a different domain.
const BASE_APP_ID = 'com.hangster.app';

const VARIANTS: Record<AppVariant, { name: string; appId: string; allowCleartextHttp: boolean }> = {
  // Dev and preview builds may talk to a backend on the LAN over plain HTTP.
  development: { name: 'Hangster Dev', appId: `${BASE_APP_ID}.dev`, allowCleartextHttp: true },
  preview: { name: 'Hangster Preview', appId: `${BASE_APP_ID}.preview`, allowCleartextHttp: true },
  // Production is HTTPS/WSS only.
  production: { name: 'Hangster', appId: BASE_APP_ID, allowCleartextHttp: false },
};

function readVariant(): AppVariant {
  const value = process.env.APP_VARIANT ?? 'development';
  if (!(value in VARIANTS)) {
    throw new Error(
      `Unknown APP_VARIANT "${value}". Expected one of: ${Object.keys(VARIANTS).join(', ')}`,
    );
  }
  return value as AppVariant;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const appVariant = readVariant();
  const variant = VARIANTS[appVariant];

  return {
    ...config,
    name: variant.name,
    slug: config.slug ?? 'hangster',
    ios: { ...config.ios, bundleIdentifier: variant.appId },
    android: { ...config.android, package: variant.appId },
    plugins: [
      ...(config.plugins ?? []),
      ['expo-build-properties', { android: { usesCleartextTraffic: variant.allowCleartextHttp } }],
    ],
    extra: { ...config.extra, appVariant },
  };
};
