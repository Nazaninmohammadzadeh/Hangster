// Must stay the first import: it configures @swc/core before next-intl loads it.
import './swc-native-cache';

import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  // Independent app (no npm workspace): pin the project root so lockfiles in
  // parent folders (e.g. a stray one in the home directory) are never used.
  turbopack: { root: __dirname },
  outputFileTracingRoot: __dirname,
  // Dev only: let phones/laptops on the LAN load the dev server
  // (e.g. http://192.168.1.20:3000). Production is unaffected.
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '172.*.*.*'],
};

export default withNextIntl(nextConfig);
