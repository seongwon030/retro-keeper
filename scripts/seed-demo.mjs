#!/usr/bin/env node
// Seeds a Jira Cloud scrum project with demo sprints for the Retro Keeper video.
// Runs on your own machine with your own API token. Nothing is sent anywhere else.
//
//   export JIRA_BASE_URL=https://your-site.atlassian.net
//   export JIRA_EMAIL=you@example.com
//   export JIRA_API_TOKEN=...          # https://id.atlassian.com/manage-profile/security/api-tokens
//   export PROJECT_KEY=KAN
//
//   node scripts/seed-demo.mjs sprint1   # closed sprint with carry-over, reopen, mid-sprint scope and bugs
//   (run the retro with the agent and save Tries)
//   node scripts/seed-demo.mjs sprint2   # next sprint: keeps 1 Try, drops the rest, repeats a Problem

const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, PROJECT_KEY } = process.env;
const mode = process.argv[2];

if (!JIRA_BASE_URL || !JIRA_EMAIL || !JIRA_API_TOKEN || !PROJECT_KEY || !['sprint1', 'sprint2'].includes(mode)) {
  console.error('Set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, PROJECT_KEY and run with "sprint1" or "sprint2".');
  process.exit(1);
}

const base = JIRA_BASE_URL.replace(/\/+$/, '');
const auth = `Basic ${Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function jira(path, { method = 'GET', body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

// Company-managed Scrum boards are type "scrum"; team-managed Scrum boards are type "simple".
async function board() {
  const data = await jira(`/rest/agile/1.0/board?projectKeyOrId=${PROJECT_KEY}`);
  const boards = data.values || [];
  const candidates = [...boards.filter((b) => b.type === 'scrum'), ...boards.filter((b) => b.type === 'simple')];
  for (const b of candidates) {
    try {
      await jira(`/rest/agile/1.0/board/${b.id}/sprint?maxResults=1`);
      console.log(`Board: ${b.name} (#${b.id}, ${b.type})`);
      return b;
    } catch (e) {
      if (!/-> 400/.test(e.message)) throw e;
    }
  }
  const found = boards.map((b) => `${b.name} (${b.type})`).join(', ');
  throw new Error(
    found
      ? `${PROJECT_KEY} has no board with sprints (found: ${found}).`
      : `No board found for ${PROJECT_KEY}. Check PROJECT_KEY in Space settings > Details.`
  );
}

async function issueTypes() {
  const data = await jira(`/rest/api/3/issue/createmeta/${PROJECT_KEY}/issuetypes`);
  const types = (data.issueTypes || data.values || []).filter((t) => !t.subtask);
  const find = (re) => types.find((t) => re.test(t.name));
  const task = find(/^(task|작업)$/i) || find(/^(story|스토리)$/i) || types[0];
  const bug = find(/^(bug|버그)$/i) || task;
  return { task: task.id, bug: bug.id };
}

// Up to 4 people who can be assigned in the project; issues are spread across them in turn.
let team = null;
let turn = 0;
async function nextAssignee() {
  if (team === null) {
    const users = await jira(`/rest/api/3/user/assignable/search?project=${PROJECT_KEY}&maxResults=50`);
    // Demo sites list bot accounts (e.g. "config-fy26-bot", "OneAtlassian Bitbucket") as regular users.
    const isBot = (u) => /\bbot\b|bitbucket/i.test(u.displayName || '');
    team = (users || []).filter((u) => u.accountType === 'atlassian' && u.active !== false && !isBot(u)).slice(0, 4);
    console.log(`Team: ${team.map((u) => u.displayName).join(', ') || '(nobody assignable, issues stay unassigned)'}`);
  }
  return team.length ? team[turn++ % team.length] : null;
}

async function createIssue(typeId, summary) {
  const fields = { project: { key: PROJECT_KEY }, issuetype: { id: typeId }, summary };
  const who = await nextAssignee();
  let res;
  try {
    res = await jira('/rest/api/3/issue', {
      method: 'POST',
      body: { fields: who ? { ...fields, assignee: { accountId: who.accountId } } : fields },
    });
  } catch (e) {
    if (!who || !/-> 400/.test(e.message)) throw e;
    res = await jira('/rest/api/3/issue', { method: 'POST', body: { fields } });
  }
  console.log(`  + ${res.key} ${summary}${who ? ` (${who.displayName})` : ''}`);
  return res.key;
}

async function moveToCategory(key, category) {
  const { transitions } = await jira(`/rest/api/3/issue/${key}/transitions`);
  const t = transitions.find((x) => x.to?.statusCategory?.key === category);
  if (!t) {
    console.warn(`  ! ${key}: no transition to a "${category}" status, skipped`);
    return;
  }
  await jira(`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: { transition: { id: t.id } } });
}

const done = (key) => moveToCategory(key, 'done');
const start = (key) => moveToCategory(key, 'indeterminate');
const reopen = (key) => moveToCategory(key, 'indeterminate').catch(() => moveToCategory(key, 'new'));

// Comments carry the "why" that Retro Keeper reads for the draft.
async function comment(key, text) {
  await jira(`/rest/api/3/issue/${key}/comment`, {
    method: 'POST',
    body: { body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } },
  });
  console.log(`  💬 ${key}: ${text}`);
}

// The demo sprint lasts under a minute. Retro Keeper measures "stuck" work as a share of the
// sprint, so this pause keeps in-progress work sitting for most of it.
async function letSprintRun(seconds) {
  console.log(`Letting the sprint run for ${seconds}s...`);
  await sleep(seconds * 1000);
}

async function addToSprint(sprintId, keys) {
  if (keys.length) await jira(`/rest/agile/1.0/sprint/${sprintId}/issue`, { method: 'POST', body: { issues: keys } });
}

async function createSprint(boardId, name, goal) {
  // Reuse an empty future sprint with the same name (Jira makes "<KEY> Sprint 1" for new boards).
  const existing = await jira(`/rest/agile/1.0/board/${boardId}/sprint?state=future`);
  const same = (existing.values || []).find((x) => x.name === name);
  if (same) {
    const issues = await jira(`/rest/agile/1.0/sprint/${same.id}/issue?maxResults=1`);
    if (!issues.total) {
      await jira(`/rest/agile/1.0/sprint/${same.id}`, { method: 'POST', body: { goal } });
      console.log(`Reusing empty sprint: ${same.name} (#${same.id})`);
      return { ...same, goal };
    }
  }
  const s = await jira('/rest/agile/1.0/sprint', { method: 'POST', body: { name, originBoardId: boardId, goal } });
  console.log(`Sprint created: ${s.name} (#${s.id})`);
  return s;
}

async function startSprint(id) {
  const now = new Date();
  const end = new Date(now.getTime() + 14 * 24 * 3600 * 1000);
  await jira(`/rest/agile/1.0/sprint/${id}`, {
    method: 'POST',
    body: { state: 'active', startDate: now.toISOString(), endDate: end.toISOString() },
  });
  console.log('Sprint started');
  await sleep(3000); // so "added after start" changes land clearly after the start time
}

async function closeSprint(id) {
  await jira(`/rest/agile/1.0/sprint/${id}`, { method: 'POST', body: { state: 'closed' } });
  console.log('Sprint closed');
}

async function sprint1() {
  const b = await board();
  const types = await issueTypes();
  const sprint = await createSprint(b.id, `${PROJECT_KEY} Sprint 1`, 'Ship sign-up and login');

  console.log('Planned work:');
  const planned = [
    await createIssue(types.task, 'Build login page UI'),
    await createIssue(types.task, 'Connect login API'),
    await createIssue(types.task, 'Signup form validation'),
    await createIssue(types.task, 'Profile image upload'),
    await createIssue(types.task, 'Set up error monitoring'),
    await createIssue(types.task, 'Dashboard chart widgets'),
  ];
  await addToSprint(sprint.id, planned);
  await startSprint(sprint.id);

  const [login, api, validation, upload, monitoring, charts] = planned;
  console.log('Work starts:');
  await start(upload);
  await start(charts);
  await comment(upload, 'Blocked: waiting for the final avatar crop design from the Design team.');
  await done(login);
  await done(api);
  await done(monitoring);
  await done(validation);
  await reopen(validation);
  await comment(validation, 'QA: reopened - an empty email still passes validation.');

  console.log('Added mid-sprint:');
  const safari = await createIssue(types.bug, 'Login button unresponsive on Safari');
  const csv = await createIssue(types.task, 'URGENT: CSV export for sales demo');
  const crash = await createIssue(types.bug, 'Signup crashes on empty email');
  await addToSprint(sprint.id, [safari, csv, crash]);
  await comment(csv, 'Sales asked in Slack for Thursday\'s customer demo. Added without PO review.');
  await comment(charts, 'Paused - pulled onto the CSV export request from Sales.');
  await comment(crash, 'Same root cause as the validation reopen: no empty-email check.');
  await done(safari);
  await done(csv);

  await letSprintRun(25);
  await closeSprint(sprint.id);
  console.log(`\nDone. Open Rovo in ${PROJECT_KEY} and ask Retro Keeper to draft a retro for "${sprint.name}".`);
}

async function sprint2() {
  const b = await board();
  const types = await issueTypes();
  const tries = await jira('/rest/api/3/search/jql', {
    method: 'POST',
    body: {
      jql: `project = ${PROJECT_KEY} AND labels = retro-try AND statusCategory != Done ORDER BY created ASC`,
      fields: ['summary'],
      maxResults: 10,
    },
  });
  const tryKeys = (tries.issues || []).map((i) => i.key);
  if (!tryKeys.length) {
    console.error('No open retro-try tasks found. Save a retro with Retro Keeper first.');
    process.exit(1);
  }
  console.log(`Try tasks found: ${tryKeys.join(', ')}`);

  const sprint = await createSprint(b.id, `${PROJECT_KEY} Sprint 2`, 'Profile and dashboard');
  console.log('Planned work:');
  const planned = [
    await createIssue(types.task, 'Profile page layout'),
    await createIssue(types.task, 'Dashboard date filter'),
    await createIssue(types.task, 'Notification settings'),
  ];
  await addToSprint(sprint.id, [...planned, ...tryKeys]);
  await startSprint(sprint.id);

  const [layout, filter, notifications] = planned;
  console.log('Work starts:');
  await start(notifications);
  await done(layout);
  await done(filter);
  await done(tryKeys[0]); // only the first Try is kept

  console.log('Added mid-sprint (same Problem again):');
  const urgent = await createIssue(types.task, 'URGENT: investor demo data seeding');
  await addToSprint(sprint.id, [urgent]);
  await comment(urgent, 'CEO asked in Slack this morning for the investor meeting. Skipped planning again.');
  await comment(notifications, 'Paused for the investor demo request. Will pick up next sprint.');
  await start(urgent);
  await done(urgent);

  await letSprintRun(25);
  await closeSprint(sprint.id);
  console.log(`\nDone. Ask Retro Keeper: "Did we keep the Tries from our last retro?"`);
}

(mode === 'sprint1' ? sprint1() : sprint2()).catch((e) => {
  console.error(e.message);
  process.exit(1);
});
