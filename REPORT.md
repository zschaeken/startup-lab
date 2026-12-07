# Project report

Running log of every change, newest first. One entry per commit or work session.

Format:
```
## YYYY-MM-DD: title
- What: ...
- Why: ...
- Files: ...
- Next: ...
```

---

## 2026-12-07: First idea list
- What: Added 10 first ideas to `docs/brainstorm/ideas.md`, with an extra "Why me" column.
- Why: Start the brainstorm from things I already build or live through, so the unfair advantage is clear early.
- Fix: `scripts/sync.ps1` failed because `git pull --rebase` refuses to run with uncommitted changes. Added `--autostash`.
- Files: docs/brainstorm/ideas.md, scripts/sync.ps1, CLAUDE.md, REPORT.md
- Next: Remove, change or add ideas myself, then score them in `docs/brainstorm/scoring.md`.

## 2026-12-07: Project set up
- What: Created folder structure, README, CLAUDE.md, REPORT.md, CHANGELOG, brainstorm and business templates, sync script, pre-commit hook. Public GitHub repo created.
- Why: Start the start-up with a clean structure so every change and decision is traceable.
- Files: everything in the repo.
- Next: Brainstorm ideas in `docs/brainstorm/ideas.md` and score them.
