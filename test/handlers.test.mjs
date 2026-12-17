// End-to-end test of the three actions against a fake Jira.
import { register } from 'node:module';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

register('./mocks/hooks.mjs', import.meta.url);

const forgeApi = await import('./mocks/forge-api.mjs');
const { resetKvs } = await import('./mocks/forge-kvs.mjs');
const { getSprintReview, saveRetro, checkPreviousTries } = await import('../src/index.js');

const done = { name: 'Done', statusCategory: { key: 'done' } };
const todo = { name: 'To Do', statusCategory: { key: 'new' } };

const caller = { principal: { accountId: 'acc-me' } };

function fakeJira({ granted = ['BROWSE_PROJECTS', 'CREATE_ISSUES'] } = {}) {
  const created = {};
  let next = 100;
  forgeApi.setJiraHandler(async (path, options = {}) => {
    const method = options.method || 'GET';
    if (path === '/rest/api/3/project/KAN') {
      return { body: { id: '10000', key: 'KAN' } };
    }
    if (path === '/rest/api/3/permissions/check' && method === 'POST') {
      const req = JSON.parse(options.body);
      assert.equal(req.accountId, 'acc-me');
      return {
        body: {
          projectPermissions: req.projectPermissions[0].permissions
            .filter((p) => granted.includes(p))
            .map((p) => ({ permission: p, projects: [10000] })),
        },
      };
    }
    if (path.startsWith('/rest/agile/1.0/board?')) {
      // Team-managed Scrum boards come back as type "simple".
      return {
        body: {
          values: [
            { id: 5, name: 'KAN kanban', type: 'kanban' },
            { id: 7, name: 'KAN board', type: 'simple' },
          ],
        },
      };
    }
    if (path.startsWith('/rest/agile/1.0/board/7/sprint')) {
      return {
        body: {
          isLast: true,
          values: [
            { id: 1, name: 'KAN Sprint 1', state: 'closed', startDate: '2026-12-01T00:00:00Z', completeDate: '2026-12-14T00:00:00Z' },
            { id: 2, name: 'KAN Sprint 2', state: 'active', startDate: '2026-12-15T00:00:00Z' },
          ],
        },
      };
    }
    if (path.startsWith('/rest/agile/1.0/sprint/1/issue')) {
      return {
        body: {
          total: 2,
          issues: [
            { key: 'KAN-1', fields: { summary: 'A', status: done, issuetype: { name: 'Task' }, created: '2026-11-30T00:00:00Z' } },
            { key: 'KAN-2', fields: { summary: 'B', status: todo, issuetype: { name: 'Bug' }, created: '2026-12-03T00:00:00Z' } },
          ],
        },
      };
    }
    if (path.startsWith('/rest/api/3/issue/KAN-2/comment')) {
      return {
        body: {
          comments: [
            {
              author: { displayName: 'Min' },
              body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Blocked: waiting for design' }] }] },
            },
          ],
        },
      };
    }
    if (/^\/rest\/api\/3\/issue\/KAN-\d+\/comment/.test(path)) {
      return { body: { comments: [] } };
    }
    if (path.startsWith('/rest/api/3/issue/createmeta/KAN/issuetypes')) {
      return { body: { issueTypes: [{ id: '10', name: 'Epic', hierarchyLevel: 1 }, { id: '11', name: 'Task', hierarchyLevel: 0 }] } };
    }
    if (path.startsWith('/rest/api/3/user/assignable/search')) {
      return path.includes('Jane') ? { body: [{ accountId: 'acc-jane', displayName: 'Jane Kim' }] } : { body: [] };
    }
    if (path === '/rest/api/3/issue' && method === 'POST') {
      const key = `KAN-${next++}`;
      created[key] = JSON.parse(options.body).fields;
      return { status: 201, body: { id: '1', key } };
    }
    const m = path.match(/^\/rest\/api\/3\/issue\/(KAN-\d+)\?/);
    if (m) {
      if (!created[m[1]]) return { status: 404, body: { errorMessages: ['nope'] } };
      return { body: { key: m[1], fields: { status: m[1] === 'KAN-100' ? done : todo, assignee: null } } };
    }
    return { status: 404, body: { errorMessages: [`unmocked ${method} ${path}`] } };
  });
  return created;
}

beforeEach(() => resetKvs());

test('full flow: review -> save -> check previous Tries', async () => {
  const created = fakeJira();
  const ctx = { context: { jira: { projectKey: 'KAN' } } };

  const review = await getSprintReview({ ...ctx }, caller);
  assert.equal(review.ok, true, review.error);
  assert.equal(review.sprint.name, 'KAN Sprint 1');
  assert.equal(review.totals.completionRate, 50);
  assert.deepEqual(review.bugsFoundDuringSprint.items.map((i) => i.key), ['KAN-2']);
  assert.deepEqual(review.issueNotes, { 'KAN-2': [{ author: 'Min', text: 'Blocked: waiting for design' }] });
  assert.deepEqual(review.keepGuidance.doNotPraise, ['KAN-2']);

  const saved = await saveRetro(
    {
      ...ctx,
      sprintName: 'KAN Sprint 1',
      keep: 'Shipped login',
      problem: 'Bugs found late',
      tries: 'Bug triage every morning | Jane Kim\nWrite acceptance criteria | Nobody Here',
    },
    caller
  );
  assert.equal(saved.ok, true, saved.error);
  assert.deepEqual(saved.created.map((c) => c.issueKey), ['KAN-100', 'KAN-101']);
  assert.equal(created['KAN-100'].assignee.accountId, 'acc-jane');
  assert.equal(created['KAN-100'].summary, '[Try] Bug triage every morning');
  assert.deepEqual(created['KAN-100'].labels, ['retro-try']);
  assert.equal(created['KAN-101'].assignee, undefined);
  assert.deepEqual(saved.unassigned, ['KAN-101']);

  const dup = await saveRetro({ ...ctx, sprintName: 'kan sprint 1', tries: 'x' }, caller);
  assert.equal(dup.ok, false);
  assert.equal(dup.duplicate, true);

  // At the next retro (Sprint 2), Sprint 1's Tries are the previous ones.
  const check = await checkPreviousTries({ ...ctx, currentSprintName: 'KAN Sprint 2' }, caller);
  assert.equal(check.ok, true, check.error);
  assert.equal(check.previousRetro.sprintName, 'KAN Sprint 1');
  assert.deepEqual(check.tries.map((t) => t.state), ['done', 'open']);
  assert.equal(check.keptRate, 50);
  assert.deepEqual(check.earlierProblems[0].problems, ['Bugs found late']);
  assert.match(check.howToReport, /Do not list any of them under Keep/);

  // Asking about Sprint 1 itself finds nothing earlier.
  const none = await checkPreviousTries({ ...ctx, currentSprintName: 'KAN Sprint 1' }, caller);
  assert.equal(none.hasPreviousRetro, false);
});

test('context project key wins over the model input, and bad keys are refused', async () => {
  fakeJira();
  const r = await getSprintReview({ projectKey: 'OTHER', context: { jira: { projectKey: 'KAN' } } }, caller);
  assert.equal(r.projectKey, 'KAN');
  const bad = await getSprintReview({ projectKey: 'not a key; drop' }, caller);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /No Jira project found/);
});

test('people without access to the project get nothing', async () => {
  fakeJira({ granted: [] });
  const ctx = { context: { jira: { projectKey: 'KAN' } } };
  const review = await getSprintReview(ctx, caller);
  assert.equal(review.ok, false);
  assert.match(review.error, /permission to browse project KAN/);
  assert.equal(review.sprint, undefined);

  const noCaller = await checkPreviousTries(ctx, {});
  assert.equal(noCaller.ok, false);
  assert.match(noCaller.error, /couldn't tell who is asking/);
});

test('saving needs create-issue permission too', async () => {
  const created = fakeJira({ granted: ['BROWSE_PROJECTS'] });
  const r = await saveRetro({ context: { jira: { projectKey: 'KAN' } }, sprintName: 'S', tries: 'A' }, caller);
  assert.equal(r.ok, false);
  assert.match(r.error, /create issues in project KAN/);
  assert.deepEqual(Object.keys(created), []);
});
