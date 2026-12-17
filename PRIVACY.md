# Retro Keeper – Privacy Policy

_Last updated: December 17, 2026_

Retro Keeper is a Forge app for Jira by Seongwon Seo.
It runs entirely on Atlassian's Forge platform ("Runs on Atlassian"). It does not send data to any
server outside Atlassian.

## What the app reads
When a user asks Retro Keeper (in Rovo chat or on the Retro Keeper project page), the app reads, from
the Jira site where it is installed:
- sprints and their issues (summary, status, type, assignee, dates, change history),
- recent comments on issues that were unfinished, reopened, added mid-sprint or stuck,
- the status and assignee of Try tasks created by Retro Keeper.

Before every action the app checks that the person asking has permission to browse the project
(and to create issues, when saving). Data is used only to answer that request.

## What the app stores
In Forge storage on the same Atlassian site, per project, Retro Keeper keeps a short history
(up to 12) of saved retros:
- sprint name, date saved,
- the Keep, Problem and Try text the team confirmed,
- the Jira keys of the Try tasks it created.

It does **not** store names, email addresses, account IDs or other personal data. Try owners are
read live from each task's assignee in Jira.

## What the app creates
With the user's confirmation, Retro Keeper creates Jira tasks labelled `retro-try`. They are normal
Jira issues and follow the site's own permissions and retention.

## Sharing
Retro Keeper does not sell or share data with anyone. It uses no third-party services, analytics or
tracking. The Rovo agent runs on Atlassian Rovo; see Atlassian's privacy policy for how Rovo
processes prompts.

## Removing data
Uninstalling the app removes its Forge storage. Try tasks remain in Jira and can be deleted like any issue.

## Contact
Questions: open an issue at https://github.com/seongwon030/retro-keeper or email the address listed
on the app's installation page.
