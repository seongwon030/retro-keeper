// Node module hooks for tests: point @forge/* at local mocks and allow
// extensionless relative imports (the Forge bundler allows them, plain Node does not).
const MOCKS = {
  '@forge/api': new URL('./forge-api.mjs', import.meta.url).href,
  '@forge/kvs': new URL('./forge-kvs.mjs', import.meta.url).href,
};

export async function resolve(specifier, context, nextResolve) {
  if (MOCKS[specifier]) return { url: MOCKS[specifier], shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[cm]?js$/.test(specifier)) {
    return nextResolve(`${specifier}.js`, context);
  }
  return nextResolve(specifier, context);
}
