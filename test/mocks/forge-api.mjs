// Minimal stand-in for @forge/api used only by test/handlers.test.mjs.
export const calls = [];
let handler = async () => ({ status: 404, body: {} });

export function setJiraHandler(fn) {
  handler = fn;
}

export function route(strings, ...values) {
  return strings.reduce(
    (acc, s, i) => acc + s + (i < values.length ? encodeURIComponent(String(values[i])) : ''),
    ''
  );
}

function response({ status = 200, body = null }) {
  const text = body == null ? '' : JSON.stringify(body);
  return { ok: status >= 200 && status < 300, status, text: async () => text };
}

export default {
  asApp: () => ({
    requestJira: async (path, options = {}) => {
      calls.push({ path, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
      return response(await handler(path, options));
    },
  }),
};
