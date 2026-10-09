<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->


## QueueFlow Implementation Workflow

To ensure systematic and safe progress, all agents must strictly follow these rules:

1. Read `AGENTS.md` and `docs/IMPLEMENTATION_ROADMAP.md` before implementation work.
2. Check the current Git state and inspect relevant files before editing.
3. Select the next eligible task based on dependencies, blockers, and the roadmap.
4. Implement only the agreed scope of that task.
5. Never silently change approved architecture, product policy, or unrelated files.
6. Run appropriate checks and record their actual results.
7. Update roadmap status, acceptance criteria, and evidence after work.
8. Leave unverified work incomplete.
9. Record new blockers and decisions rather than inventing answers.
10. Never commit unless the user explicitly asks.
11. At the end of each task, report the task ID, files changed, tests run and results, roadmap changes, blockers, and exact next recommended task.
