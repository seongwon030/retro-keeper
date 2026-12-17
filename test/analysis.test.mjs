import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  adfToText,
  buildFollowThrough,
  keysNeedingContext,
  evaluateTries,
  parseTries,
  pickPreviousRetro,
  pickRetroSprint,
  summarizeSprint,
} from '../src/analysis.js';

const sprints = [
  { id: 1, name: 'KAN Sprint 1', state: 'closed', completeDate: '2026-12-01T00:00:00Z' },
  { id: 2, name: 'KAN Sprint 2', state: 'closed', completeDate: '2026-12-15T00:00:00Z' },
  { id: 3, name: 'KAN Sprint 3', state: 'active', startDate: '2026-12-15T01:00:00Z' },
];

test('pickRetroSprint defaults to latest closed sprint', () => {
  assert.equal(pickRetroSprint(sprints).id, 2);
  assert.equal(pickRetroSprint(sprints, 'active').id, 3);
  assert.equal(pickRetroSprint(sprints, '1').id, 1);
  assert.equal(pickRetroSprint(sprints, 'sprint 1').id, 1);
  assert.equal(pickRetroSprint(sprints, 'nope'), null);
  assert.equal(pickRetroSprint([{ id: 9, name: 'S', state: 'active' }]).id, 9);
});

const sprint = { id: 2, name: 'KAN Sprint 2', state: 'closed', startDate: '2026-12-01T00:00:00Z' };
const doneStatus = { name: 'Done', statusCategory: { key: 'done' } };
const todoStatus = { name: 'To Do', statusCategory: { key: 'new' } };

const issues = [
  {
    key: 'KAN-1',
    fields: { summary: 'Login', status: doneStatus, issuetype: { name: 'Task' }, assignee: { displayName: 'Jane' }, created: '2026-11-28T00:00:00Z' },
    changelog: { histories: [] },
  },
  {
    // reopened: Done -> In Progress. Note: no "toString" key on purpose for one item.
    key: 'KAN-2',
    fields: { summary: 'Signup', status: todoStatus, issuetype: { name: 'Task' }, assignee: null, created: '2026-11-28T00:00:00Z' },
    changelog: {
      histories: [
        { created: '2026-12-05T00:00:00Z', items: [{ field: 'status', fromString: 'Done', toString: 'In Progress' }] },
        { created: '2026-12-06T00:00:00Z', items: [{ field: 'labels', fromString: 'x' }] },
      ],
    },
  },
  {
    // bug created mid-sprint
    key: 'KAN-3',
    fields: { summary: 'Crash', status: doneStatus, issuetype: { name: 'Bug' }, assignee: { displayName: 'Jane' }, created: '2026-12-03T00:00:00Z' },
    changelog: { histories: [] },
  },
  {
    // moved into the sprint after it started
    key: 'KAN-4',
    fields: { summary: 'Urgent ask', status: todoStatus, issuetype: { name: 'Task' }, assignee: { displayName: 'Min' }, created: '2026-11-20T00:00:00Z' },
    changelog: {
      histories: [{ created: '2026-12-04T00:00:00Z', items: [{ field: 'Sprint', fromString: '', toString: 'KAN Sprint 2' }] }],
    },
  },
];

test('summarizeSprint finds retro evidence', () => {
  const s = summarizeSprint(sprint, issues);
  assert.equal(s.totals.issues, 4);
  assert.equal(s.totals.done, 2);
  assert.equal(s.totals.completionRate, 50);
  assert.deepEqual(s.reopened.items.map((i) => i.key), ['KAN-2']);
  assert.deepEqual(s.bugsFoundDuringSprint.items.map((i) => i.key), ['KAN-3']);
  assert.deepEqual(s.addedAfterSprintStart.items.map((i) => i.key).sort(), ['KAN-3', 'KAN-4']);
  assert.deepEqual(s.carriedOver.items.map((i) => i.key), ['KAN-2', 'KAN-4']);
  assert.deepEqual(s.workloadByAssignee.Unassigned, { done: 0, notDone: 1 });
});

test('stuckInProgress flags work that sat in one status for most of the sprint', () => {
  const s = {
    id: 9,
    name: 'S',
    state: 'closed',
    startDate: '2026-12-01T00:00:00Z',
    completeDate: '2026-12-11T00:00:00Z', // 10 days
  };
  const stuckIssue = {
    key: 'KAN-20',
    fields: { summary: 'Upload', status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } }, issuetype: { name: 'Task' }, created: '2026-11-25T00:00:00Z' },
    changelog: {
      histories: [{ created: '2026-12-02T00:00:00Z', items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }] }],
    },
  };
  const quickIssue = {
    key: 'KAN-21',
    fields: { summary: 'Quick', status: doneStatus, issuetype: { name: 'Task' }, created: '2026-11-25T00:00:00Z' },
    changelog: {
      histories: [
        { created: '2026-12-02T00:00:00Z', items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }] },
        { created: '2026-12-03T00:00:00Z', items: [{ field: 'status', fromString: 'In Progress', toString: 'Done' }] },
      ],
    },
  };
  const r = summarizeSprint(s, [stuckIssue, quickIssue]);
  assert.equal(r.stuckInProgress.count, 1);
  assert.deepEqual(
    { key: r.stuckInProgress.items[0].key, share: r.stuckInProgress.items[0].shareOfSprint, days: r.stuckInProgress.items[0].days, in: r.stuckInProgress.items[0].stuckIn },
    { key: 'KAN-20', share: '90%', days: 9, in: 'In Progress' }
  );
  assert.deepEqual(keysNeedingContext(r), ['KAN-20']);
});

test('adfToText flattens comment bodies', () => {
  const body = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Blocked:' }, { type: 'mention', attrs: { text: '@Jane' } }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'waiting for   design' }] },
    ],
  };
  assert.equal(adfToText(body), 'Blocked: @Jane waiting for design');
  assert.equal(adfToText({ type: 'doc', content: [{ type: 'text', text: 'x'.repeat(400) }] }).length, 300);
});

test('parseTries handles bullets, owners and limits', () => {
  const t = parseTries('- Split stories over 3 days | Jane Kim\n2) Pair review every PR\n\n* Daily bug triage |  ');
  assert.deepEqual(t, [
    { text: 'Split stories over 3 days', owner: 'Jane Kim' },
    { text: 'Pair review every PR', owner: '' },
    { text: 'Daily bug triage', owner: '' },
  ]);
  assert.equal(parseTries('a\nb\nc\nd\ne\nf\ng').length, 5);
  assert.deepEqual(parseTries('A | Unassigned\nB | 담당자 미지정\nC | none'), [
    { text: 'A', owner: '' },
    { text: 'B', owner: '' },
    { text: 'C', owner: '' },
  ]);
  assert.deepEqual(parseTries(undefined), []);
});

test('pickPreviousRetro skips the retro of the current sprint', () => {
  const history = [{ sprintName: 'S1' }, { sprintName: 'S2' }];
  assert.equal(pickPreviousRetro(history, 'S2').sprintName, 'S1');
  assert.equal(pickPreviousRetro(history, 'S3').sprintName, 'S2');
  assert.equal(pickPreviousRetro([{ sprintName: 'S1' }], 's1'), null);
  assert.equal(pickPreviousRetro([], 'S1'), null);
});

test('evaluateTries joins live status', () => {
  const r = evaluateTries(
    [
      { text: 'A', issueKey: 'KAN-10' },
      { text: 'B', issueKey: 'KAN-11' },
      { text: 'C', issueKey: 'KAN-12' },
    ],
    {
      'KAN-10': { fields: { status: doneStatus } },
      'KAN-11': { fields: { status: todoStatus } },
    }
  );
  assert.deepEqual(r.tries.map((t) => t.state), ['done', 'open', 'task-missing']);
  assert.equal(r.kept, 1);
  assert.equal(r.tracked, 2);
  assert.equal(r.keptRate, 50);
});

test('buildFollowThrough summarises every saved retro for the project page', () => {
  const history = [
    { sprintName: 'S1', tries: [{ text: 'A', issueKey: 'K-1' }, { text: 'B', issueKey: 'K-2', owner: 'Jane' }], problems: ['p1'] },
    { sprintName: 'S2', tries: [{ text: 'C', issueKey: 'K-3' }], problems: ['p2', 'p3'] },
  ];
  const issues = {
    'K-1': { fields: { status: doneStatus } },
    'K-2': { fields: { status: todoStatus, assignee: { displayName: 'Jane Kim' } } },
    'K-3': { fields: { status: todoStatus } },
  };
  const r = buildFollowThrough(history, issues);
  assert.equal(r.hasRetros, true);
  assert.deepEqual(r.totals, { retros: 2, tries: 3, kept: 1, keptRate: 33, open: 2, unowned: 1 });
  assert.deepEqual(r.retros.map((x) => [x.sprintName, x.kept, x.notKept]), [['S1', 1, 1], ['S2', 0, 1]]);
  assert.deepEqual(r.openTries.map((t) => [t.key, t.owner, t.fromRetro]), [['K-3', '', 'S2'], ['K-2', 'Jane Kim', 'S1']]);
  assert.deepEqual(r.latestProblems, { sprintName: 'S2', problems: ['p2', 'p3'] });
  assert.equal(buildFollowThrough([], {}).hasRetros, false);
});
