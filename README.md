# Retro Keeper

**A Rovo agent for Jira that makes sure your team actually does what it decided in the retro.**

Most retro tools help you write the retro. Then the sprint starts, the Tries are forgotten, and the
same Problems come back two weeks later. Retro Keeper closes that loop:

1. **Drafts the retro from real Jira data.** Sprint goal (met / partly met / not met), work that was
   carried over, reopened, added mid-sprint or stuck for most of the sprint, and the *why* behind it,
   read from issue comments. Problems are grouped by cause, and every Try ends with
   "done when …" so it can be checked later.
2. **Turns Tries into tracked Jira tasks.** It shows exactly what it will create, asks who owns each
   Try, and creates nothing until the team confirms.
3. **Opens the next retro with follow-through.** "2 of 3 Tries were kept", and it calls out a Try that
   is Done while the problem it targeted came back.

A **Retro Keeper project page** shows Try follow-through across sprints: kept vs. not kept per retro,
open Tries and their owners, and the latest Problems.

## How it works

| Part | What it does |
| --- | --- |
| `rovo:agent` Retro Keeper | Facilitates the retro in Rovo chat (prompt in `manifest.yml`) |
| `get-sprint-review` action | Sprint evidence: goal, completion, carry-over, reopened, mid-sprint additions, stuck work, comments |
| `check-previous-tries` action | Live status of the last retro's Try tasks, plus recent Problems to spot repeats |
| `save-retro` action | Creates `[Try]` tasks (label `retro-try`) and saves the retro |
| `rovo:mcp` | Exposes the same actions as MCP tools for custom agents |
| `jira:projectPage` | "Try follow-through" page (UI Kit) |

Before every action, Retro Keeper checks that the person asking can browse the project (and create
issues, when saving). It stores only retro text and Try issue keys in Forge storage, with no names or
account IDs. See [PRIVACY.md](PRIVACY.md).

```
manifest.yml           agent prompt, actions, MCP module, project page, scopes
src/index.js           action handlers
src/analysis.js        pure logic: sprint analysis, Try parsing and follow-through (unit-tested)
src/jira.js            Jira REST / Agile API calls
src/store.js           retro history in Forge KVS (last 12 per project)
src/page.js            project page resolver
src/frontend/          project page UI (UI Kit)
scripts/seed-demo.mjs  creates two demo sprints for trying it out
test/                  unit tests and an end-to-end test against a fake Jira
```

## Run it

Requirements: Node.js 22+ (`.nvmrc` pins 24), the Forge CLI (`npm install -g @forge/cli@latest`),
and a Jira site with **Rovo** enabled. Free developer sites don't include Rovo; a Forge demo site does.

```bash
npm install
forge login
forge register
forge deploy
forge site provision        # Forge demo site with Jira and Rovo
forge install --demo-site   # choose Jira
```

Then open a **Scrum** project in Jira, open Rovo chat, pick **Retro Keeper** and ask
*"Draft a retro for our last sprint"*.

### Demo data

```bash
export JIRA_BASE_URL=https://<your-site>.atlassian.net
export JIRA_EMAIL=<your Atlassian email>
export JIRA_API_TOKEN=<API token>   # https://id.atlassian.com/manage-profile/security/api-tokens
export PROJECT_KEY=<scrum project key>

npm run seed:sprint1   # a closed sprint: work blocked on design, an urgent Slack request, a reopened bug
# draft and save the retro with Retro Keeper
npm run seed:sprint2   # the next sprint: one Try kept, and the urgent-request problem comes back
# ask "Did we keep the Tries from our last retro?" or draft the next retro
```

### Tests

```bash
npm test
```

## Limitations

- Needs a Scrum board with sprints (company-managed or team-managed). Kanban isn't supported.
- "Reopened" is detected from status names (Done, Closed, Resolved, 완료 …).
- "Kept" means the Try's task is Done now.

## License

MIT
