import { kvs } from '@forge/kvs';

// One list of saved retros per project, newest last. Kept short on purpose.
const MAX_RETROS = 12;
const historyKey = (projectKey) => `retro-history:${projectKey}`;

export async function getHistory(projectKey) {
  const value = await kvs.get(historyKey(projectKey));
  return Array.isArray(value) ? value : [];
}

export async function appendRetro(projectKey, record, { replaceSameSprint = false } = {}) {
  let history = await getHistory(projectKey);
  if (replaceSameSprint) {
    const name = (record.sprintName || '').trim().toLowerCase();
    history = history.filter((r) => (r.sprintName || '').trim().toLowerCase() !== name);
  }
  history.push(record);
  await kvs.set(historyKey(projectKey), history.slice(-MAX_RETROS));
}
