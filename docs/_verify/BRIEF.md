# Documentation verification brief

Repository: `/Users/vrajanandpara/downloads/navrang`
Current HEAD: run `git rev-parse --short HEAD`.
Task: read the markdown files assigned to you and verify every concrete claim against current code and git history.

## What counts as a claim

- A bug, defect, or "known issue".
- A TODO, open decision, or "pending owner" item.
- A security finding or leaked secret.
- A statement that a feature is missing, broken, or unimplemented.
- A "fixed" or "verified" statement that may now be stale.

Ignore pure background, marketing, personal reflection, and generic advice unless it names a concrete unresolved action.

## Verification rules

1. Use `graphify query "<question>"` before grep or source reads for code questions. The graph is at `graphify-out/`.
2. Read raw files only for lines the graph or an earlier read already located.
3. A commit message is not proof. Verify the current code at HEAD and the relevant test.
4. Use `git log --oneline --all`, `git log -S "<string>"`, and `git blame` to find the fix commit.
5. If a claim is about live data, deployment, credentials, or the VPS, you cannot verify it from the repo. Mark it `OPEN` with `verification: external` and say what is missing.
6. Do not edit code, do not delete files, do not commit, and do not run destructive commands.
7. Only write your own output file.

## Output file

Write exactly one file: `docs/_verify/<group>.md`.

Use this format:

```md
# <group> verification

## OPEN
- [ID] Short title
  - Claim: one sentence
  - Source: `path:line`
  - Evidence: current code `path:line`, test `path:line`, or commit `sha`
  - Why still open: one sentence
  - Next action: concrete next step
  - Verification: repo | external

## FIXED
- [ID] Short title
  - Claim: one sentence
  - Source: `path:line`
  - Verified by: commit `sha` and/or current code `path:line`
  - Test: `path:line` or "no test"

## STALE
- [ID] Short title
  - Claim: one sentence
  - Source: `path:line`
  - What is true now: one sentence with `path:line` or commit

## DUPLICATE
- [ID] Short title
  - Duplicate of: [other ID]
  - Source: `path:line`

## NON-ACTIONABLE
- [ID] Short title
  - Source: `path:line`
  - Reason: background | personal | README | changelog | skill
```

Use stable IDs such as `CORE-01`, `BUG-03`, `DOC-12`, `PLAN-04`, `PERSONAL-02`, `README-01`.

## Report back

Reply with at most 6 lines:
`group | files read | OPEN n | FIXED n | STALE n | DUPLICATE n | NON-ACTIONABLE n`
plus the single most important open item.