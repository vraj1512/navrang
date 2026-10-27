## graphify

Open work is consolidated in `MASTER.md`. Read it before starting a new task, and do not create another status report.

## What's New

After any user-visible change, add the commit to `frontend/src/git_updates.js` and, for a release or a group of changes, append a version to `frontend/src/CHANGELOG_FRONTEND.js`. Keep the What's New page current; do not leave it behind git.

This project has a knowledge graph at `graphify-out/` covering the FastAPI backend (the "navrang server"), the React frontend, and the Android handheld code.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:

- When `graphify-out/graph.json` exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than `GRAPH_REPORT.md` or raw grep output.
- The graph is built `--code-only` (tree-sitter AST, no LLM, no API key). Docs, PDFs and plans are not in it; use `graphify add <file>` or the Graphify MCP server for those.
- Dirty `graphify-out/` files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If `graphify-out/wiki/index.md` exists, use it for broad navigation instead of raw source browsing.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed `graphify-out/graph.json` is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.