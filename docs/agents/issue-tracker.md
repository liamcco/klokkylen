# GitHub issue tracker

Track issues and specs in GitHub Issues for `liamcco/klokkylen`. Use `gh` from the repository. GitHub CLI derives the repository from the Git remote.

## Issue operations

- Publish a ticket or spec with `gh issue create --title "<title>" --body-file <file>`.
- Fetch a ticket with `gh issue view <number> --json number,title,body,author,createdAt,updatedAt,labels,comments,state`.
- List tickets with `gh issue list --state open --json number,title,body,labels,comments`. Use `--label` and `--state` to narrow the list.
- Comment with `gh issue comment <number> --body-file <file>`.
- Apply or remove labels with `gh issue edit <number> --add-label "<label>"` or `--remove-label "<label>"`.
- Close a ticket with `gh issue close <number>`.

## Pull requests as a triage surface

**PRs as a request surface: no.**

When enabled, list open external PRs with `gh api 'repos/{owner}/{repo}/pulls?state=open' --paginate` and keep author associations `CONTRIBUTOR`, `FIRST_TIME_CONTRIBUTOR`, and `NONE`. Use `gh pr view <number> --comments` and `gh pr diff <number>` to read a PR. Use `gh pr comment`, `gh pr edit`, and `gh pr close` for triage actions. To resolve a bare number when PRs are in scope, try `gh pr view <number>`, then `gh issue view <number>` if the number belongs to an issue.

## Wayfinder

- Create the map as one issue with the `wayfinder:map` label. Create its tickets as GitHub sub-issues with one of the labels `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`, or `wayfinder:task`. If sub-issues are unavailable, list the tickets in the map's task list and add `Part of #<map>` to each child.
- Use GitHub issue dependencies for blockers. If unavailable, record `Blocked by: #<number>` in the child issue body.
- Take the first open, unassigned child in map order whose blockers are all closed. Assign it to the driving developer before starting work.
- To resolve the ticket, comment with the result, close the issue, and add a short summary and link to the map's Decisions-so-far section.
