import api, { route } from '@forge/api';

const ISSUE_FIELDS = 'summary,status,issuetype,assignee,created,resolutiondate,labels,priority';
const MAX_SPRINT_ISSUES = 300;

async function jira(path, options = {}) {
  const res = await api.asApp().requestJira(path, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`Jira API ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

/**
 * Finds a board that has sprints. Company-managed Scrum boards report type "scrum";
 * team-managed Scrum boards report type "simple", so both are tried (scrum first).
 */
export async function findScrumBoard(projectKey) {
  const data = await jira(route`/rest/agile/1.0/board?projectKeyOrId=${projectKey}`);
  const boards = data?.values || [];
  const candidates = [
    ...boards.filter((b) => b.type === 'scrum'),
    ...boards.filter((b) => b.type === 'simple'),
  ];
  for (const board of candidates) {
    try {
      await jira(route`/rest/agile/1.0/board/${board.id}/sprint?maxResults=1`);
      return board;
    } catch (e) {
      // 400 = this board doesn't support sprints; try the next one.
      if (e.status !== 400) throw e;
    }
  }
  const found = boards.map((b) => `${b.name} (${b.type})`).join(', ');
  const err = new Error(
    found
      ? `Project ${projectKey} has no board with sprints (found: ${found}). Retro Keeper needs a Scrum board.`
      : `No board found for project ${projectKey}. Check the project key, or create a Scrum board.`
  );
  err.userFacing = true;
  throw err;
}

export async function listSprints(boardId) {
  const all = [];
  let startAt = 0;
  for (let page = 0; page < 20; page += 1) {
    const data = await jira(
      route`/rest/agile/1.0/board/${boardId}/sprint?state=active,closed&startAt=${startAt}&maxResults=50`
    );
    const values = data?.values || [];
    all.push(...values);
    if (data?.isLast || values.length === 0) break;
    startAt += values.length;
  }
  return all;
}

export async function getSprintIssues(sprintId) {
  const all = [];
  let startAt = 0;
  while (all.length < MAX_SPRINT_ISSUES) {
    const data = await jira(
      route`/rest/agile/1.0/sprint/${sprintId}/issue?fields=${ISSUE_FIELDS}&expand=changelog&startAt=${startAt}&maxResults=50`
    );
    const issues = data?.issues || [];
    all.push(...issues);
    if (issues.length === 0 || startAt + issues.length >= (data?.total ?? 0)) break;
    startAt += issues.length;
  }
  return all;
}

export async function getProjectId(projectKey) {
  const project = await jira(route`/rest/api/3/project/${projectKey}`);
  return String(project.id);
}

/**
 * Which of the given project permissions a user holds. The app reads Jira as itself,
 * so this is how we make sure the person asking could see (or change) the data themselves.
 */
export async function grantedProjectPermissions(accountId, projectId, permissions) {
  const data = await jira(route`/rest/api/3/permissions/check`, {
    method: 'POST',
    body: JSON.stringify({
      accountId,
      projectPermissions: [{ permissions, projects: [Number(projectId)] }],
    }),
  });
  const granted = new Set();
  for (const grant of data?.projectPermissions || []) {
    if ((grant.projects || []).map(String).includes(String(projectId))) granted.add(grant.permission);
  }
  return granted;
}

/** Latest few comments per issue (newest first). A failure on one issue just gives no comments. */
export async function getRecentComments(keys, perIssue = 3) {
  const entries = await Promise.all(
    keys.map(async (key) => {
      try {
        const data = await jira(
          route`/rest/api/3/issue/${key}/comment?orderBy=-created&maxResults=${perIssue}`
        );
        return [key, data?.comments || []];
      } catch (e) {
        console.warn(`comments for ${key}: ${e.message}`);
        return [key, []];
      }
    })
  );
  return Object.fromEntries(entries);
}

/** Fetches issues one by one so a deleted Try task doesn't break the whole check. */
export async function getIssuesByKeys(keys, max = 30) {
  const unique = [...new Set(keys.filter(Boolean))].slice(0, max);
  const entries = await Promise.all(
    unique.map(async (key) => {
      try {
        const issue = await jira(route`/rest/api/3/issue/${key}?fields=summary,status,assignee`);
        return [key, issue];
      } catch (e) {
        if (e.status === 404) return [key, null];
        throw e;
      }
    })
  );
  return Object.fromEntries(entries.filter(([, issue]) => issue));
}

/** Picks the "Task" issue type for the project (falls back to any standard type). */
export async function findTaskIssueType(projectKey) {
  const data = await jira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  const types = data?.issueTypes || data?.values || [];
  const standard = types.filter(
    (t) => !t.subtask && (t.hierarchyLevel ?? 0) === 0 && !/epic|에픽/i.test(t.name || '')
  );
  const task = standard.find((t) => /^(task|작업)$/i.test(t.name || ''));
  const chosen = task || standard[0];
  if (!chosen) throw new Error(`Couldn't find an issue type to create Try tasks in ${projectKey}.`);
  return chosen.id;
}

/** Returns an accountId only when the name matches one assignable user without doubt. */
export async function findAssignableUser(projectKey, name) {
  if (!name) return null;
  const users = await jira(
    route`/rest/api/3/user/assignable/search?project=${projectKey}&query=${name}&maxResults=10`
  );
  const list = Array.isArray(users) ? users : [];
  const exact = list.filter(
    (u) => (u.displayName || '').trim().toLowerCase() === name.trim().toLowerCase()
  );
  if (exact.length === 1) return exact[0];
  if (list.length === 1) return list[0];
  return null;
}

export async function createTryTask({ projectKey, issueTypeId, summary, description, accountId }) {
  const fields = {
    project: { key: projectKey },
    issuetype: { id: issueTypeId },
    summary: summary.slice(0, 250),
    labels: ['retro-try'],
    description,
  };
  const body = (withAssignee) =>
    JSON.stringify({ fields: withAssignee && accountId ? { ...fields, assignee: { accountId } } : fields });

  try {
    return await jira(route`/rest/api/3/issue`, { method: 'POST', body: body(true) });
  } catch (e) {
    // Some projects refuse an assignee on create; keep the Try and drop the assignee.
    if (accountId && e.status === 400) {
      const created = await jira(route`/rest/api/3/issue`, { method: 'POST', body: body(false) });
      return { ...created, assigneeDropped: true };
    }
    throw e;
  }
}
