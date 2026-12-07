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
- Round 1 ideas (10, no proof) were rejected by Zjef.
- Round 2: 3 evidence-based ideas in `docs/brainstorm/ideas.md`, with sources in `docs/brainstorm/research-2026-12.md`.
- Next step: Zjef picks ideas, check competitors (idea A first), then score in `docs/brainstorm/scoring.md`.

## Research rules
- Every idea needs proof of a real problem (law, survey, official numbers, study) with a source link.
- Reddit and X are not readable by the AI tools (search and built-in browser both blocked). Do not claim Reddit evidence. Zjef can paste threads himself.
- Do not use "validated ideas" blog lists as proof: their scores cannot be checked.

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
