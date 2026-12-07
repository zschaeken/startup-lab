# CLAUDE.md

Guide for any AI assistant working in this repo. Read this file fully before you do anything.

## Project
- Name: startup-lab (working name, can change)
- Owner: Zjef Schaeken
- Phase: 0, brainstorm. No idea chosen yet.
- Repo: https://github.com/zschaeken/startup-lab (public, so never commit secrets)

## Current state
<!-- AI: keep this section short and current. Rewrite it, don't append. -->
- Folder structure and core docs are set up.
- `docs/brainstorm/ideas.md` has a first draft of 10 ideas (round 1, AI-assisted). Zjef still reviews it.
- Next step: Zjef reviews the idea list, then score the ideas in `docs/brainstorm/scoring.md`.

## Rules after EVERY change
1. Add an entry at the top of the log in `REPORT.md` (date, what, why, files).
2. Update "Current state" above if the state changed. Add new rules or decisions below if any were made.
3. Big decision (tech stack, target customer, pricing)? Add a record in `docs/decisions/` (copy `0000-template.md`).
4. Commit and push: `.\scripts\sync.ps1 "message"`. The pre-commit hook blocks commits without a staged `REPORT.md`.

## Conventions
- Commit messages: `type: short description` with type = feat, fix, docs, chore, refactor, test.
- Code: simple and readable, small functions, comments explain WHY.
- No em dashes in texts. Plain words.
- Secrets go in `.env` (ignored by git). Only `.env.example` with fake values is committed.

## Tech stack
Not chosen yet. Record the choice in `docs/decisions/` when it is made.

## Decisions so far
- 0001: Use a REPORT.md log and decision records to keep context for humans and AI.
