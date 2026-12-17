# Retro Keeper — demo video script (target 4:30, hard limit 5:00)

Rules this script is built around (codegeist2026.devpost.com/rules):
- Under 5 minutes, public on YouTube, shows the app working end to end.
- Judged equally on Technological Implementation, Design, Potential Impact, Innovation,
  and Presentation ("what problem is solved, who it's for, and why it matters").
- MCP bonus = the app exposes tools via the Atlassian MCP server with `rovo:mcp`.

Before recording
- New Scrum space for the take (e.g. "Shop App", key `SHOP`), production app installed,
  Retro Keeper tab added (`+` → Apps → Retro Keeper → Add to navigation).
- Run `seed:sprint1` off camera. Run `seed:sprint2` off camera between Scene 3 and Scene 4.
- Browser zoom ~110%, close other tabs, hide bookmarks bar, notifications off.
- Rovo answers take 20–40 s: keep recording, cut the wait in editing (or speed it up 4x).
- Narration is ~480 words: about 3:30 at 140 words/min, leaving ~1 min for screen pauses.
- Rovo's wording changes from run to run. Before recording the voice-over, check the numbers
  in the take (e.g. "ninety percent", "one of three") and adjust the lines to match.

---

## Scene 1 — The problem (0:00–0:25)
**Screen:** Jira backlog of the new space; slowly scroll the closed sprint's work.

> Every two weeks, a team holds a retro. They agree on what to try next time.
> Then the sprint starts, the Tries are forgotten, and two weeks later the same problems
> come back. Nobody checks. The retro becomes a ritual instead of a feedback loop.

## Scene 2 — What it is (0:25–0:40)
**Screen:** Open Rovo chat, pick **Retro Keeper** from the agent list.

> Retro Keeper is a Rovo agent for Jira, built on Forge. It drafts the retro from real
> sprint data, turns the Tries into Jira tasks with owners, and at the next retro it checks
> whether they actually got done.

## Scene 3 — Draft from real data (0:40–1:40)
**Screen:** Type *"Draft a retro for our last sprint"*. Cut the wait. Scroll the draft slowly;
pause on the goal line, each Problem, and the "done when" part of a Try.

> I just ask for a retro of our last sprint.
>
> It starts with the sprint goal, "Ship sign-up and login": partly met. Login shipped,
> signup didn't.
>
> The Problems aren't generic. An urgent request was added mid-sprint, without PO review,
> and it pushed another task out: that task sat in progress for most of the sprint.
> Another task was blocked for ninety percent of the sprint, and it quotes the issue
> comment to say why: waiting for the final design. A reopened task and a new bug share
> one cause, so they're merged into one Problem.
>
> Every Try is a concrete action with a "done when", so it can be checked later.
> And it asks the team the questions the data can't answer. Nothing is saved yet.

## Scene 4 — Save, with owners (1:40–2:20)
**Screen:** Type *"Looks good. Save this retro and create tasks for our Tries"*. Show the owner
question, answer *"Yes, go ahead with those owners"*, click **Confirm** on the review card,
then show the new `[Try]` tasks in the backlog with their assignees.

> When we save, it doesn't just dump tasks. Tries without an owner rarely get done, so it
> asks who owns each one, and shows exactly what it will create before it creates anything.
>
> Three Try tasks, each assigned, each labelled "retro-try".

## Scene 5 — The next retro (2:20–3:25)
**Screen:** Cut to the next sprint closed (run `seed:sprint2` off camera). Start a new Rovo chat
with Retro Keeper, ask *"Draft a retro for our last sprint"*. Pause on "Last retro's Tries",
then on the "is Done, but the problem it targeted came back" Problem.

> Two weeks later. Same question, different sprint.
>
> This time the retro opens with last retro's Tries, read live from Jira: one of three was
> kept. Two were never started, and it asks whether to carry them over or drop them.
>
> And here's the part I care about most. One Try is marked Done: route urgent requests
> through the PO. But the data says the problem came back. Another urgent request skipped
> planning, and planned work stalled again. A checkbox would call that a success.
> Retro Keeper calls it out, and suggests a stronger Try.

## Scene 6 — Follow-through page (3:25–3:45)
**Screen:** Open the **Retro Keeper** tab in the space. Show the numbers, the chart, the Open Tries table.

> For the team lead, there's a project page: Try follow-through across retros. How many
> Tries were kept, which are still open and who owns them, and the latest Problems.

## Scene 7 — How it's built (3:45–4:20)
**Screen:** `manifest.yml` in an editor (rovo:agent, the three actions, rovo:mcp, jira:projectPage),
then PRIVACY.md.

> Under the hood: one Rovo agent and three Forge actions: sprint review, previous Tries,
> and save. The same three actions are exposed as MCP tools through the Atlassian MCP
> server with rovo:mcp, so other agents can use them too.
> Every action first checks that the person asking can browse the project, and can create
> issues before saving. It runs entirely on Forge, and stores only retro text and Try keys:
> no names, no account IDs.

## Scene 8 — Close (4:20–4:35)
**Screen:** Back to the follow-through page.

> Retros only matter if something changes. Retro Keeper makes sure the team does what it
> decided, and notices when "done" didn't fix the problem.
> Install link and code are in the description.

---

Notes
- If the MCP tools can be shown in a real MCP client before recording, add a 15 s clip to
  Scene 7 (and trim Scene 6). Otherwise the manifest shot covers it.
- The seed comments mention Slack, a third-party name. The narration avoids saying it; it
  only appears on screen inside the draft.
