// In-memory stand-in for @forge/kvs used only by test/handlers.test.mjs.
const store = new Map();
export const kvs = {
  get: async (key) => (store.has(key) ? structuredClone(store.get(key)) : undefined),
  set: async (key, value) => {
    store.set(key, structuredClone(value));
  },
};
export function resetKvs() {
  store.clear();
}
