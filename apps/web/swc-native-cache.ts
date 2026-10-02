/**
 * @swc/core (loaded by next-intl's config plugin) unpacks its native addon into
 * a cache directory and refuses any directory another principal could modify —
 * e.g. a %LOCALAPPDATA% whose ACL was widened by a sandboxing tool, which fails
 * with ERR_SWC_NATIVE_CACHE. Keeping the cache inside this project makes builds
 * independent of machine-wide folder permissions; SWC still validates the
 * directory, so no security check is skipped. An explicit env value wins.
 *
 * Must be imported before `next-intl/plugin` (see next.config.ts).
 */
import path from 'node:path';

process.env.SWC_NATIVE_BINDING_CACHE ??= path.join(
  process.cwd(),
  'node_modules',
  '.cache',
  'swc-native',
);
