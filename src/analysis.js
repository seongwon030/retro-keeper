// Pure functions: no Forge imports, so they can be unit-tested with plain Node.

const DONE_NAME = /done|closed|resolved|complete|완료|닫힘|해결/i;
const BUG_TYPE = /bug|버그/i;
const LIST_CAP = 15;
// Words the model uses for "no owner"; treat them as an empty owner, not a person's name.
const NO_OWNER = /^(unassigned|no owner|none|n\/a|tbd|-|미지정|담당자\s*미지정|없음|미정)$/i;

// Changelog items have a property literally called "toString", which shadows
// Object.prototype.toString when missing. Always read it through this helper.
const str = (v) => (typeof v === 'string' ? v : '');

export function isDone(issue) {
  return issue?.fields?.status?.statusCategory?.key === 'done';
}

export function toBrief(issue) {
  const f = issue.fields || {};
  return {
    key: issue.key,
    summary: f.summary,
    type: f.issuetype?.name,
    status: f.status?.name,
    assignee: f.assignee?.displayName || 'Unassigned',
  };
}

/**
 * Picks the sprint to run a retro on.
 * - `wanted` can be a sprint id, part of a sprint name, or "active"/"current".
 * - Default: the most recently closed sprint, else the active one.
 */
export function pickRetroSprint(sprints, wanted) {
  const list = Array.isArray(sprints) ? sprints : [];
  const w = str(wanted).trim();

  if (w) {
    if (/^(active|current|현재|진행)/i.test(w)) {
      return list.find((s) => s.state === 'active') || null;
    }
    const byId = list.find((s) => String(s.id) === w);
    if (byId) return byId;
    const lower = w.toLowerCase();
    const byName = list.filter((s) => str(s.name).toLowerCase().includes(lower));
    if (byName.length) return latestFirst(byName)[0];
    return null;
  }

  const closed = latestFirst(list.filter((s) => s.state === 'closed'));
  if (closed.length) return closed[0];
  return list.find((s) => s.state === 'active') || null;
}

function sprintTime(s) {
  return new Date(s.completeDate || s.endDate || s.startDate || 0).getTime();
}

function latestFirst(sprints) {
  return [...sprints].sort((a, b) => sprintTime(b) - sprintTime(a));
}

function wasReopened(issue) {
  const histories = issue.changelog?.histories || [];
  return histories.some((h) =>
    (h.items || []).some(
      (it) =>
        it.field === 'status' &&
        DONE_NAME.test(str(it.fromString)) &&
        !DONE_NAME.test(str(it['toString']))
    )
  );
}

function addedAfterStart(issue, sprint, start) {
  const histories = issue.changelog?.histories || [];
  const movedIn = histories.some(
    (h) =>
      new Date(h.created) > start &&
      (h.items || []).some(
        (it) =>
          it.field === 'Sprint' &&
          str(it['toString']).includes(sprint.name) &&
          !str(it.fromString).includes(sprint.name)
      )
  );
  if (movedIn) return true;
  const created = issue.fields?.created ? new Date(issue.fields.created) : null;
  return Boolean(created && created > start);
}

function capped(list) {
  return { count: list.length, items: list.slice(0, LIST_CAP) };
}

const TODO_NAME = /to ?do|backlog|open|selected|할 일|해야 할 일|백로그/i;
const DAY_MS = 24 * 3600 * 1000;

/** Sprint window used for timing: start -> completion (or planned end / now, whichever is earlier). */
export function sprintWindow(sprint, now = new Date()) {
  const start = sprint.startDate ? new Date(sprint.startDate) : null;
  let end = sprint.completeDate ? new Date(sprint.completeDate) : null;
  if (!end) {
    const planned = sprint.endDate ? new Date(sprint.endDate) : now;
    end = planned < now ? planned : now;
  }
  return { start, end };
}

/**
 * Longest uninterrupted stay in one "working" status (not to-do, not done) inside the sprint.
 * Returns { status, ms } or null. Status names come from the changelog, so categories are guessed by name.
 */
export function longestActiveStint(issue, start, end) {
  const histories = [...(issue.changelog?.histories || [])].sort(
    (a, b) => new Date(a.created) - new Date(b.created)
  );
  const statusEvents = [];
  for (const h of histories) {
    for (const it of h.items || []) {
      if (it.field === 'status') {
        statusEvents.push({ at: new Date(h.created), from: str(it.fromString), to: str(it['toString']) });
      }
    }
  }
  let status = statusEvents.length ? statusEvents[0].from : str(issue.fields?.status?.name);
  let since = issue.fields?.created ? new Date(issue.fields.created) : start;
  const segments = [];
  for (const ev of statusEvents) {
    segments.push({ status, from: since, to: ev.at });
    status = ev.to;
    since = ev.at;
  }
  segments.push({ status, from: since, to: end });

  let best = null;
  for (const s of segments) {
    if (!s.status || DONE_NAME.test(s.status) || TODO_NAME.test(s.status)) continue;
    const from = Math.max(s.from.getTime(), start.getTime());
    const to = Math.min(s.to.getTime(), end.getTime());
    const ms = to - from;
    if (ms > 0 && (!best || ms > best.ms)) best = { status: s.status, ms };
  }
  return best;
}

/** Plain text from an Atlassian Document Format body (comments), trimmed for the model. */
export function adfToText(node, max = 300) {
  const parts = [];
  const walk = (n) => {
    if (!n || parts.join(' ').length > max) return;
    if (typeof n === 'string') return parts.push(n);
    if (n.type === 'text' && n.text) parts.push(n.text);
    if (n.type === 'mention' && n.attrs?.text) parts.push(n.attrs.text);
    (n.content || []).forEach(walk);
  };
  walk(node);
  const text = parts.join(' ').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Turns raw sprint issues into the evidence the agent uses for Keep/Problem. */
export function summarizeSprint(sprint, issues, now = new Date()) {
  const { start, end } = sprintWindow(sprint, now);
  const sprintMs = start ? end - start : 0;
  const stuck = [];
  const done = [];
  const notDone = [];
  const reopened = [];
  const bugsFound = [];
  const added = [];
  const byAssignee = {};

  for (const issue of issues) {
    const brief = toBrief(issue);
    const finished = isDone(issue);
    (finished ? done : notDone).push(brief);

    const who = brief.assignee;
    byAssignee[who] = byAssignee[who] || { done: 0, notDone: 0 };
    byAssignee[who][finished ? 'done' : 'notDone'] += 1;

    if (wasReopened(issue)) reopened.push(brief);
    if (start) {
      const created = issue.fields?.created ? new Date(issue.fields.created) : null;
      if (BUG_TYPE.test(brief.type || '') && created && created >= start) bugsFound.push(brief);
      if (addedAfterStart(issue, sprint, start)) added.push(brief);
      if (sprintMs > 0) {
        const stint = longestActiveStint(issue, start, end);
        const share = stint ? stint.ms / sprintMs : 0;
        // Half the sprint or more in one working status is worth talking about.
        if (share >= 0.5) {
          stuck.push({
            ...brief,
            stuckIn: stint.status,
            shareOfSprint: `${Math.round(share * 100)}%`,
            days: Math.round((stint.ms / DAY_MS) * 10) / 10,
            finished: finished,
          });
        }
      }
    }
  }
  stuck.sort((a, b) => parseInt(b.shareOfSprint, 10) - parseInt(a.shareOfSprint, 10));

  const total = issues.length;
  return {
    sprint: {
      id: sprint.id,
      name: sprint.name,
      state: sprint.state,
      goal: sprint.goal || '',
      startDate: sprint.startDate,
      endDate: sprint.endDate,
      completeDate: sprint.completeDate,
    },
    totals: {
      issues: total,
      done: done.length,
      notDone: notDone.length,
      completionRate: total ? Math.round((done.length / total) * 100) : 0,
    },
    completed: capped(done),
    carriedOver: capped(notDone),
    reopened: capped(reopened),
    bugsFoundDuringSprint: capped(bugsFound),
    addedAfterSprintStart: capped(added),
    stuckInProgress: capped(stuck),
    workloadByAssignee: byAssignee,
  };
}

/** Issue keys worth reading comments for: unfinished, reopened, added mid-sprint, stuck. */
export function keysNeedingContext(summary, limit = 12) {
  const keys = [
    ...summary.stuckInProgress.items,
    ...summary.reopened.items,
    ...summary.carriedOver.items,
    ...summary.addedAfterSprintStart.items,
  ].map((i) => i.key);
  return [...new Set(keys)].slice(0, limit);
}

/**
 * Parses the Try list the agent sends.
 * One Try per line. Optional owner after a pipe: "Split tickets over 3 days | Jane Kim".
 * Leading bullets / numbers are stripped. At most 5 Tries are kept.
 */
export function parseTries(text) {
  return str(text)
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 5)
    .map((line) => {
      const [what, owner] = line.split('|').map((p) => p.trim());
      return { text: what, owner: NO_OWNER.test(owner || '') ? '' : owner || '' };
    })
    .filter((t) => t.text);
}

export function parseLines(text) {
  return str(text)
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

/**
 * Picks which saved retro the "previous Tries" check should look at.
 * If the newest saved retro is for the sprint being discussed now, use the one before it.
 */
export function pickPreviousRetro(history, currentSprintName) {
  const list = Array.isArray(history) ? history : [];
  if (!list.length) return null;
  const current = str(currentSprintName).trim().toLowerCase();
  const newest = list[list.length - 1];
  if (current && str(newest.sprintName).trim().toLowerCase() === current) {
    return list.length > 1 ? list[list.length - 2] : null;
  }
  return newest;
}

/** Joins saved Tries with the live status of their Jira tasks. */
export function evaluateTries(tries, issuesByKey) {
  const rows = (tries || []).map((t) => {
    const issue = t.issueKey ? issuesByKey[t.issueKey] : null;
    let state = 'no-task';
    if (t.issueKey && !issue) state = 'task-missing';
    else if (issue) state = isDone(issue) ? 'done' : 'open';
    return {
      text: t.text,
      owner: t.owner || '',
      issueKey: t.issueKey || null,
      status: issue?.fields?.status?.name || null,
      assignee: issue?.fields?.assignee?.displayName || null,
      state,
    };
  });
  const tracked = rows.filter((r) => r.state === 'done' || r.state === 'open');
  const kept = rows.filter((r) => r.state === 'done').length;
  return {
    tries: rows,
    kept,
    tracked: tracked.length,
    keptRate: tracked.length ? Math.round((kept / tracked.length) * 100) : null,
  };
}

/**
 * Data for the "Try follow-through" project page: each saved retro with how many of its Tries
 * are done now, every Try still open, and the latest Problems. "Kept" uses each task's current status.
 */
export function buildFollowThrough(history, issuesByKey) {
  const retros = [];
  const openTries = [];
  let tries = 0;
  let kept = 0;

  for (const retro of history || []) {
    const result = evaluateTries(retro.tries || [], issuesByKey);
    const open = result.tries.filter((t) => t.state === 'open');
    retros.push({
      sprintName: retro.sprintName,
      savedAt: retro.savedAt,
      kept: result.kept,
      notKept: open.length,
      keptRate: result.keptRate,
    });
    tries += result.tracked;
    kept += result.kept;
    for (const t of open) {
      openTries.push({
        key: t.issueKey,
        text: t.text,
        owner: t.assignee || t.owner || '',
        status: t.status,
        fromRetro: retro.sprintName,
      });
    }
  }

  const latest = (history || [])[(history || []).length - 1];
  return {
    hasRetros: retros.length > 0,
    totals: {
      retros: retros.length,
      tries,
      kept,
      keptRate: tries ? Math.round((kept / tries) * 100) : null,
      open: openTries.length,
      unowned: openTries.filter((t) => !t.owner).length,
    },
    retros,
    openTries: openTries.reverse(), // newest retro first
    latestProblems: latest ? { sprintName: latest.sprintName, problems: latest.problems || [] } : null,
  };
}

/** Atlassian Document Format body for a Try task. */
export function tryDescription({ sprintName, tryText, problems }) {
  const paragraph = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const content = [
    paragraph(`This Try came out of the retro for ${sprintName || 'the last sprint'}.`),
    paragraph(`Try: ${tryText}`),
  ];
  if (problems?.length) {
    content.push(paragraph('Problems it responds to:'));
    content.push({
      type: 'bulletList',
      content: problems.slice(0, 5).map((p) => ({ type: 'listItem', content: [paragraph(p)] })),
    });
  }
  content.push(paragraph('Retro Keeper will check this task at the next retro.'));
  return { type: 'doc', version: 1, content };
}

export function normalizeProjectKey(value) {
  const key = str(value).trim().toUpperCase();
  return /^[A-Z][A-Z0-9_]{0,19}$/.test(key) ? key : '';
}
