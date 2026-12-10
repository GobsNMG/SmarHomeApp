import Module from 'node:module';
import path from 'node:path';

/**
 * `npm run mobile:test` compiles tests into `/tmp/smarthome-mobile-tests`, outside `mobile/`.
 * Register `mobile/node_modules` (from `process.cwd()`) in Node's module search path so
 * compiled tests and `secureChannel.ts` can load `@noble/*` dependencies cleanly.
 */
const localNodeModules = path.join(process.cwd(), 'node_modules');
const existing = process.env.NODE_PATH ? process.env.NODE_PATH.split(path.delimiter) : [];
if (!existing.includes(localNodeModules)) {
  process.env.NODE_PATH = [localNodeModules, ...existing].filter(Boolean).join(path.delimiter);
  (Module as unknown as { _initPaths: () => void })._initPaths();
}
