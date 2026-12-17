import Resolver from '@forge/resolver';
import { buildFollowThrough, normalizeProjectKey } from './analysis';
import { getIssuesByKeys } from './jira';
import { getHistory } from './store';

const resolver = new Resolver();

// The project comes from the page Jira is rendering, never from the browser payload.
resolver.define('getFollowThrough', async ({ context }) => {
  const projectKey = normalizeProjectKey(context?.extension?.project?.key);
  if (!projectKey) return { ok: false, error: 'Open this page from a Jira project.' };

  try {
    const history = await getHistory(projectKey);
    const keys = history.flatMap((r) => (r.tries || []).map((t) => t.issueKey));
    const issuesByKey = await getIssuesByKeys(keys, 60);
    return { ok: true, projectKey, ...buildFollowThrough(history, issuesByKey) };
  } catch (e) {
    console.error(e);
    return { ok: false, error: `Couldn't load Retro Keeper data: ${e.message}` };
  }
});

export const handler = resolver.getDefinitions();
