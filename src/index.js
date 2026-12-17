import {
  adfToText,
  evaluateTries,
  keysNeedingContext,
  normalizeProjectKey,
  parseLines,
  parseTries,
  pickPreviousRetro,
  pickRetroSprint,
  summarizeSprint,
  tryDescription,
} from './analysis';
import {
  createTryTask,
  findAssignableUser,
  findScrumBoard,
  findTaskIssueType,
  getIssuesByKeys,
  getProjectId,
  getRecentComments,
  grantedProjectPermissions,
  getSprintIssues,
  listSprints,
} from './jira';
import { appendRetro, getHistory } from './store';

// The project the user is looking at wins over anything the model typed,
// because action inputs are extracted by the LLM and can be wrong.
function resolveProjectKey(payload) {
  const fromContext = normalizeProjectKey(payload?.context?.jira?.projectKey);
  const fromInput = normalizeProjectKey(payload?.projectKey);
  const key = fromContext || fromInput;
  if (!key) {
    const err = new Error(
      'No Jira project found. Open Rovo from a Jira project page, or tell me the project key (for example "KAN").'
    );
    err.userFacing = true;
    throw err;
  }
  return key;
}

function fail(e) {
  console.error(e);
  return { ok: false, error: e.userFacing ? e.message : `Something went wrong: ${e.message}` };
}

function userFacing(message) {
  const err = new Error(message);
  err.userFacing = true;
  return err;
}

function callerAccountId(payload, context) {
  return context?.principal?.accountId || payload?.context?.accountId || context?.accountId || null;
}

const PERMISSION_NAMES = { BROWSE_PROJECTS: 'browse', CREATE_ISSUES: 'create issues in' };

/**
 * The app reads and writes Jira as itself, so before every action we check that the person
 * asking holds the same permission in the project. Fails closed.
 */
async function requireAccess(payload, context, projectKey, permissions) {
  const accountId = callerAccountId(payload, context);
  if (!accountId) {
    throw userFacing("I couldn't tell who is asking, so I won't read project data. Please ask again from Rovo chat.");
  }
  const jiraContext = payload?.context?.jira;
  const projectId =
    jiraContext?.projectId && normalizeProjectKey(jiraContext.projectKey) === projectKey
      ? String(jiraContext.projectId)
      : await getProjectId(projectKey);
  const granted = await grantedProjectPermissions(accountId, projectId, permissions);
  const missing = permissions.filter((p) => !granted.has(p));
  if (missing.length) {
    const what = missing.map((p) => PERMISSION_NAMES[p] || p).join(' or ');
    throw userFacing(`You don't have permission to ${what} project ${projectKey}, so I can't do this for you.`);
  }
  return accountId;
}

/** Action: get-sprint-review */
export async function getSprintReview(payload, context) {
  try {
    const projectKey = resolveProjectKey(payload);
    await requireAccess(payload, context, projectKey, ['BROWSE_PROJECTS']);
    const board = await findScrumBoard(projectKey);
    const sprints = await listSprints(board.id);
    const sprint = pickRetroSprint(sprints, payload?.sprint);
    if (!sprint) {
      return {
        ok: false,
        error: payload?.sprint
          ? `No sprint matching "${payload.sprint}" on board ${board.name}.`
          : `Board ${board.name} has no active or closed sprint yet.`,
        availableSprints: sprints.slice(-10).map((s) => ({ id: s.id, name: s.name, state: s.state })),
      };
    }
    const issues = await getSprintIssues(sprint.id);
    const summary = summarizeSprint(sprint, issues);

    // Comments hold the "why" (blocked on design, urgent ask from sales...), so read them
    // for the issues that went wrong.
    const commentsByKey = await getRecentComments(keysNeedingContext(summary));
    const issueNotes = {};
    for (const [key, comments] of Object.entries(commentsByKey)) {
      const notes = comments
        .map((c) => ({ author: c.author?.displayName || 'Someone', text: adfToText(c.body) }))
        .filter((n) => n.text);
      if (notes.length) issueNotes[key] = notes;
    }

    // Finishing work that jumped into the sprint is usually part of a Problem, not a win.
    const doNotPraise = summary.addedAfterSprintStart.items.map((i) => i.key);

    return {
      ok: true,
      projectKey,
      board: board.name,
      ...summary,
      issueNotes,
      keepGuidance: {
        doNotPraise,
        note:
          'Do not list these issues under Keep: they were added after the sprint started. ' +
          'Keep is for planned work that went well.',
      },
    };
  } catch (e) {
    return fail(e);
  }
}

/** Action: check-previous-tries */
export async function checkPreviousTries(payload, context) {
  try {
    const projectKey = resolveProjectKey(payload);
    await requireAccess(payload, context, projectKey, ['BROWSE_PROJECTS']);
    const history = await getHistory(projectKey);
    const previous = pickPreviousRetro(history, payload?.currentSprintName);
    if (!previous) {
      return {
        ok: true,
        projectKey,
        hasPreviousRetro: false,
        message: 'No earlier retro has been saved with Retro Keeper for this project yet.',
      };
    }
    const issuesByKey = await getIssuesByKeys(previous.tries.map((t) => t.issueKey));
    const result = evaluateTries(previous.tries, issuesByKey);

    // Problems from the last few retros, so the agent can spot ones that keep coming back.
    const earlierProblems = history
      .slice(-4)
      .map((r) => ({ sprintName: r.sprintName, problems: r.problems || [] }));

    return {
      ok: true,
      projectKey,
      hasPreviousRetro: true,
      previousRetro: { sprintName: previous.sprintName, savedAt: previous.savedAt },
      ...result,
      earlierProblems,
      howToReport:
        'Report these Tries only in the "Last retro\'s Tries" section. Do not list any of them under Keep. ' +
        'If a done Try targeted a Problem that shows up again in this sprint, add it under Problem as ' +
        '"<key> is Done, but the problem it targeted came back", and put the evidence and the impact ' +
        '(for example work that got pushed out) in that same Problem. Do not add a second Problem ' +
        'about the same issues.',
    };
  } catch (e) {
    return fail(e);
  }
}

/** Action: save-retro (creates Jira tasks for the Tries and remembers the retro) */
export async function saveRetro(payload, context) {
  try {
    const projectKey = resolveProjectKey(payload);
    await requireAccess(payload, context, projectKey, ['BROWSE_PROJECTS', 'CREATE_ISSUES']);
    const sprintName = (payload?.sprintName || '').trim();
    if (!sprintName) {
      return { ok: false, error: 'sprintName is required so the next retro can find these Tries.' };
    }
    const tries = parseTries(payload?.tries);
    if (!tries.length) {
      return { ok: false, error: 'No Tries to save. Send one Try per line.' };
    }

    const history = await getHistory(projectKey);
    const already = history.find(
      (r) => (r.sprintName || '').trim().toLowerCase() === sprintName.toLowerCase()
    );
    if (already && payload?.replace !== true) {
      return {
        ok: false,
        duplicate: true,
        error: `A retro for "${sprintName}" was already saved. Ask the user before saving again with replace=true.`,
        existingTries: already.tries,
      };
    }

    const keep = parseLines(payload?.keep);
    const problems = parseLines(payload?.problem);
    const issueTypeId = await findTaskIssueType(projectKey);

    const saved = [];
    for (const t of tries) {
      const user = await findAssignableUser(projectKey, t.owner).catch(() => null);
      const created = await createTryTask({
        projectKey,
        issueTypeId,
        summary: `[Try] ${t.text}`,
        description: tryDescription({ sprintName, tryText: t.text, problems }),
        accountId: user?.accountId,
      });
      saved.push({
        text: t.text,
        owner: user && !created.assigneeDropped ? user.displayName : '',
        ownerRequested: t.owner,
        issueKey: created.key,
      });
    }

    await appendRetro(
      projectKey,
      {
        sprintName,
        savedAt: new Date().toISOString(),
        keep,
        problems,
        // No names or account IDs are stored: owners are read live from each Try task's assignee.
        tries: saved.map(({ text, issueKey }) => ({ text, issueKey })),
      },
      { replaceSameSprint: payload?.replace === true }
    );

    return {
      ok: true,
      projectKey,
      sprintName,
      created: saved,
      unassigned: saved.filter((s) => s.ownerRequested && !s.owner).map((s) => s.issueKey),
      note: 'Tasks are labelled retro-try. Retro Keeper will check them at the next retro.',
    };
  } catch (e) {
    return fail(e);
  }
}
